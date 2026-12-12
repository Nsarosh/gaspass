/**
 * mandatory-reservation.test.ts — Phase 8.4 (P0) SDK tests, on local anvil.
 *
 * Proves the mandatory-reservation enforcement end to end at the SDK
 * layer, against the REAL contracts deployed by `deployLocalSystem`
 * plus a second policy with `requiresReservation == true`:
 *  - `execute({ reserve: false })` under a mandatory policy throws
 *    `ReservationRequiredError` BEFORE any bundler call (no op is
 *    built, submitted, or charged);
 *  - `reservation.enabled: false` under a mandatory policy throws the
 *    same error;
 *  - a mandatory policy with NO reservation layer wired refuses the
 *    default path too (bypasses 1 + 4);
 *  - the default path under a mandatory policy still works end to end
 *    (pre-reserve -> submit via the fake bundler -> settle);
 *  - duplicate reserve / replay / unauthorized-relayer behaviour under
 *    a mandatory policy (contract-level twins live in
 *    tests/regression/MandatoryReservation.t.sol; these prove the SDK
 *    surfaces the same typed errors).
 *
 * No testnet, no real bundler, no private keys beyond anvil's public
 * well-known test keys. The fake bundler is the same minimal
 * in-process server as in reservation.test.ts (its sendUserOperation
 * submits through the real EntryPoint handleOps).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import {
  encodeFunctionData,
  keccak256,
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
  BundlerClient,
  ReservationAlreadyExistsError,
  ReservationCallerNotAuthorizedError,
  ReservationRequiredError,
  ReservationStatus,
  computeWorstCaseCost,
  packUserOperation,
} from '../src/index.js';
import type { BundlerUserOperation } from '../src/bundler.js';
import {
  LOCAL_RPC_URL,
  deployBarePaymasterUnit,
  deployLocalSystem,
  deploySecondPaymasterUnit,
  submitUserOpDirect,
  type LocalDeployment,
  type SecondPaymasterUnit,
} from '../examples/local-deploy.js';
import { gasPassRegistryAbi } from '../src/abis.generated.js';
import { gasPassPaymasterAbi } from '../src/inspection-abis.generated.js';

const targetAbi = parseAbi([
  'function foo() returns (uint256)',
  'function bar(uint256 x) returns (uint256)',
  'function value() view returns (uint256)',
]);

let d: LocalDeployment;
let u2: SecondPaymasterUnit;
let mandatoryPolicyId: Hex;
let mandatoryUser: GasPass;
let mandatoryClient: GasPassReservationClient;

const freshHash = (): Hex => keccak256(toHex(randomBytes(32)));

async function targetValue(): Promise<bigint> {
  return (await d.publicClient.readContract({
    address: d.targetAddress,
    abi: targetAbi,
    functionName: 'value',
  })) as bigint;
}

function baseInitConfig(
  bundlerUrl: string,
  extra: Record<string, unknown> = {},
  policyId: Hex = mandatoryPolicyId,
  paymasterAddress: Address = u2.paymasterAddress,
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
    ...extra,
  };
}

/**
 * Create a mandatory policy on a given paymaster unit (same shape as
 * the beforeAll policy), authorize + activate it, and allowlist it on
 * that unit. Aborts unless the created ID equals the unit's previewed
 * ID (the defender is bound to the previewed ID).
 */
async function createMandatoryPolicyOn(
  paymasterAddress: Address,
  previewPolicyId: Hex,
): Promise<Hex> {
  const fooSelector = toFunctionSelector('foo()');
  const barSelector = toFunctionSelector('bar(uint256)');
  const policy = {
    policyId: `0x${'00'.repeat(32)}` as Hex,
    sponsor: d.sponsorAddress,
    paymaster: paymasterAddress,
    entitlementTokenId: 0n,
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
    requiresReservation: true,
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
  const policyId = created[0]?.args.policyId as Hex;
  if (policyId === undefined) throw new Error('mandatory PolicyCreated event not found');
  if (policyId !== previewPolicyId) {
    throw new Error(
      `mandatory policy ${policyId} != previewed ${previewPolicyId}; the unit defender is bound to the previewed ID, abort.`,
    );
  }
  for (const [fn, args] of [
    ['authorizeUser', [policyId, d.accountAddress, 0n]],
    ['activatePolicy', [policyId]],
  ] as const) {
    const hash = await d.deployerClient.writeContract({
      address: d.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: fn,
      args: args as never,
      account: d.deployerClient.account!,
      chain: d.publicClient.chain,
    });
    await d.publicClient.waitForTransactionReceipt({ hash });
  }
  const allowlistHash = await d.deployerClient.writeContract({
    address: paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'setPolicyAllowed',
    args: [policyId, true],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  await d.publicClient.waitForTransactionReceipt({ hash: allowlistHash });
  return policyId;
}

// ---------------------------------------------------------------------------
// Minimal fake bundler (same shape as reservation.test.ts).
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
        // Canonical hash, computed the same way the SDK does.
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
  d = await deployLocalSystem(LOCAL_RPC_URL);
  fakeBundlerUrl = await startFakeBundler();

  // Phase 8.5.9 (1:1 binding): the mandatory policy needs its own
  // paymaster unit — deployLocalSystem already bound the first
  // paymaster to the default policy, and a second createPolicy for
  // the same paymaster reverts PaymasterAlreadyBound.
  u2 = await deploySecondPaymasterUnit(d);

  // Second policy, identical to the default one except mandatory.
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
    requiresReservation: true,
  };
  const { parseEventLogs } = await import('viem');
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
  mandatoryPolicyId = created[0]?.args.policyId as Hex;
  if (mandatoryPolicyId === undefined) throw new Error('mandatory PolicyCreated event not found');
  if (mandatoryPolicyId !== u2.previewPolicyId) {
    throw new Error(
      `mandatory policy ${mandatoryPolicyId} != previewed ${u2.previewPolicyId}; the second unit defender is bound to the previewed ID, abort.`,
    );
  }

  for (const [fn, args] of [
    ['authorizeUser', [mandatoryPolicyId, d.accountAddress, 0n]],
    ['activatePolicy', [mandatoryPolicyId]],
  ] as const) {
    const hash = await d.deployerClient.writeContract({
      address: d.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: fn,
      args: args as never,
      account: d.deployerClient.account!,
      chain: d.publicClient.chain,
    });
    await d.publicClient.waitForTransactionReceipt({ hash });
  }

  // Phase 8.5 (8.5-CRIT-2): the paymaster's policy allowlist defaults
  // to DENY — allowlist the mandatory policy or every sponsored op
  // under it reverts PolicyNotAllowlisted at validation.
  const allowlistHash = await d.deployerClient.writeContract({
    address: u2.paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'setPolicyAllowed',
    args: [mandatoryPolicyId, true],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  await d.publicClient.waitForTransactionReceipt({ hash: allowlistHash });

  mandatoryUser = await GasPass.init(baseInitConfig(fakeBundlerUrl) as never);
  mandatoryClient = new GasPassReservationClient({
    publicClient: d.publicClient,
    walletClient: d.userClient,
    reservationAddress: u2.reservationAddress,
    policyId: mandatoryPolicyId,
    accountAddress: d.accountAddress,
    paymasterAddress: u2.paymasterAddress,
    chain: d.publicClient.chain,
    // Standalone writes default to Atlantic; anvil opts in explicitly (improve2 S1).
    expectedChainId: 31337,
  });
}, 180_000);

afterAll(async () => {
  fakeBundler?.close();
});

describe('mandatory reservation: SDK opt-out guard', () => {
  it('execute({ reserve: false }) under a mandatory policy throws ReservationRequiredError (no submission)', async () => {
    const valueBefore = await targetValue();
    const reservedBefore = await mandatoryClient.reservedFor();
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    await expect(
      mandatoryUser.execute({ to: d.targetAddress, data: fooCalldata }, { reserve: false }),
    ).rejects.toThrow(ReservationRequiredError);
    // Nothing was reserved, nothing executed, no quota moved.
    expect(await mandatoryClient.reservedFor()).toBe(reservedBefore);
    expect(await targetValue()).toBe(valueBefore);
  });

  it('reservation.enabled: false under a mandatory policy throws ReservationRequiredError', async () => {
    const disabled = await GasPass.init(
      baseInitConfig(fakeBundlerUrl, { reservation: { enabled: false } }) as never,
    );
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    await expect(disabled.execute({ to: d.targetAddress, data: fooCalldata })).rejects.toThrow(
      ReservationRequiredError,
    );
  });

  it('no reservation layer wired under a mandatory policy throws ReservationRequiredError', async () => {
    // Phase 8.5.9 (Change 8 freeze): the reservation pointer can no
    // longer be unwired on a live unit (setReservation reverts
    // PointersFrozenWhileFunded once bound+funded), so the
    // unwired-under-mandatory case is built on a BARE unit that was
    // never wired at all — a mandatory policy is bound on it, and
    // the SDK opt-out guard must still refuse the default path
    // before any bundler call.
    const bare = await deployBarePaymasterUnit(d, { wireReservation: false });
    const policyId = await createMandatoryPolicyOn(bare.paymasterAddress, bare.previewPolicyId);
    const unwiredUser = await GasPass.init(
      baseInitConfig(fakeBundlerUrl, {}, policyId, bare.paymasterAddress) as never,
    );
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    await expect(
      unwiredUser.execute({ to: d.targetAddress, data: fooCalldata }),
    ).rejects.toThrow(ReservationRequiredError);
  });
});

describe('mandatory reservation: default path + replay protection', () => {
  it('default execute() under a mandatory policy succeeds and the reservation settles', async () => {
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    // Build first so the op hash is known: execute() rebuilds the
    // identical unsigned op (same nonce, same explicit gas limits).
    const { userOpHash } = await mandatoryUser.buildUserOp({ to: d.targetAddress, data: fooCalldata });
    const valueBefore = await targetValue();
    const result = await mandatoryUser.execute({ to: d.targetAddress, data: fooCalldata });
    expect(result.receipt.success).toBe(true);
    expect(await targetValue()).toBe(valueBefore + 1n);
    const settled = await mandatoryClient.getReservation(userOpHash);
    expect(settled?.status).toBe(ReservationStatus.Settled);
    expect(await mandatoryClient.reservedFor()).toBe(0n);
  });

  it('duplicate reserve for the same hash throws ReservationAlreadyExistsError', async () => {
    const hash = freshHash();
    try {
      await mandatoryClient.reserve(hash, 1_000_000n);
      const committed = await mandatoryClient.reservedFor();
      await expect(mandatoryClient.reserve(hash, 1_000_000n)).rejects.toThrow(
        ReservationAlreadyExistsError,
      );
      expect(await mandatoryClient.reservedFor()).toBe(committed);
    } finally {
      try {
        await mandatoryClient.release(hash);
      } catch {
        // Already terminal — nothing to free.
      }
    }
  });

  it('replaying the same signed UserOp fails: the EntryPoint nonce is spent (no double execution)', async () => {
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const signed = await mandatoryUser.buildUserOp({ to: d.targetAddress, data: fooCalldata });
    const worst = computeWorstCaseCost({
      callGasLimit: BigInt(signed.userOp.callGasLimit),
      verificationGasLimit: BigInt(signed.userOp.verificationGasLimit),
      preVerificationGas: BigInt(signed.userOp.preVerificationGas),
      paymasterVerificationGasLimit: BigInt(signed.userOp.paymasterVerificationGasLimit),
      paymasterPostOpGasLimit: BigInt(signed.userOp.paymasterPostOpGasLimit),
      maxFeePerGas: BigInt(signed.userOp.maxFeePerGas),
    });
    await mandatoryClient.reserve(signed.userOpHash, worst);
    const bundler = new BundlerClient(fakeBundlerUrl);
    const valueBefore = await targetValue();
    const hash = await bundler.sendUserOperation(signed.userOp, d.entryPointAddress);
    expect(hash.toLowerCase()).toBe(signed.userOpHash.toLowerCase());
    const receipt = await bundler.waitForUserOperationReceipt(hash);
    expect(receipt?.success).toBe(true);
    expect(await targetValue()).toBe(valueBefore + 1n);
    // NOTE on "duplicate signature": GasPass paymasterData is
    // registry-only by design (no paymaster signature exists to
    // duplicate — ARCHITECTURE.md §7 Q2). Replay protection is the
    // EntryPoint account nonce + the hash-once reservation rule.
    // Re-submitting the identical signed op must fail.
    await expect(bundler.sendUserOperation(signed.userOp, d.entryPointAddress)).rejects.toThrow();
    expect(await targetValue()).toBe(valueBefore + 1n);
  });

  it('unauthorized relayer: reserve from a non-reserver account throws ReservationCallerNotAuthorizedError', async () => {
    const setReserverAbi = parseAbi(['function setReserver(address reserver, bool allowed)']);
    const revoke = await d.deployerClient.writeContract({
      address: u2.reservationAddress,
      abi: setReserverAbi,
      functionName: 'setReserver',
      args: [d.userOwnerAddress, false],
      account: d.deployerClient.account!,
      chain: d.publicClient.chain,
    });
    await d.publicClient.waitForTransactionReceipt({ hash: revoke });
    try {
      await expect(mandatoryClient.reserve(freshHash(), 1_000_000n)).rejects.toThrow(
        ReservationCallerNotAuthorizedError,
      );
    } finally {
      const restore = await d.deployerClient.writeContract({
        address: u2.reservationAddress,
        abi: setReserverAbi,
        functionName: 'setReserver',
        args: [d.userOwnerAddress, true],
        account: d.deployerClient.account!,
        chain: d.publicClient.chain,
      });
      await d.publicClient.waitForTransactionReceipt({ hash: restore });
    }
  });
});
