/**
 * bundler-execute-proof.test.ts — `GasPass.execute()` end to end over
 * real HTTP against a LOCAL self-hosted bundler shim
 * (test/fixtures/local-bundler.ts) on anvil.
 *
 * Why this file exists: before it, the execute() success path was
 * only exercised against inline fake bundlers (reservation /
 * mandatory-reservation / stream-checkpoint tests) whose receipts
 * were synthesized — `actualGasCost = gasUsed * 1 gwei`, empty logs,
 * `success` copied from the bundle transaction status — and always
 * with explicit gas limits, so the bundler-estimation branch of
 * execute() never ran. Here the client is configured WITHOUT gas
 * limits, so execute() must run the full bundler sequence
 * (identity → estimate → reserve → sign → send → receipt poll), and
 * the receipt it reports is built by the shim from the mined
 * bundle's real `UserOperationEvent`, then cross-checked against
 * independent on-chain reads (EntryPoint event via
 * waitForUserOperation, SpendSettled via getSpendSettlement,
 * reservation ledger state, target state).
 *
 * Honest scope: this is LOCAL evidence only. The shim is not
 * Rundler/Alto (no mempool, no ERC-7562 simulation, fixed-limit
 * estimation, one op per bundle), the chain is anvil (31337), and
 * no live or public bundler was contacted — none exists for Pharos
 * Atlantic. Live bundler transport remains unproven
 * (docs/BUNDLER.md §7/§10, docs/LIMITATIONS.md item 6).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeFunctionData, parseAbi, toHex, type Hex } from 'viem';
import {
  BundlerClient,
  GasPass,
  GasPassErrorCode,
  GasPassInspector,
  GasPassReservationClient,
  ReservationStatus,
  getSpendSettlement,
  waitForUserOperation,
} from '../src/index.js';
import {
  LOCAL_RPC_URL,
  deployLocalSystem,
  localChain,
  type LocalDeployment,
} from '../examples/local-deploy.js';
import {
  LOCAL_BUNDLER_DEFAULT_ESTIMATE,
  startLocalBundler,
  type LocalBundler,
} from './fixtures/local-bundler.js';

const targetAbi = parseAbi([
  'function foo() returns (uint256)',
  'function bar(uint256 x) returns (uint256)',
  'function payMe() payable returns (uint256)',
  'function value() view returns (uint256)',
]);

let d: LocalDeployment;
let bundler: LocalBundler;
let user: GasPass;
let builder: GasPass;
let inspector: GasPassInspector;
let reservations: GasPassReservationClient;
let firstHash: Hex;
let firstTx: Hex;

async function targetValue(): Promise<bigint> {
  return d.publicClient.readContract({
    address: d.targetAddress,
    abi: targetAbi,
    functionName: 'value',
  });
}

beforeAll(async () => {
  d = await deployLocalSystem(LOCAL_RPC_URL);
  bundler = await startLocalBundler({
    publicClient: d.publicClient,
    walletClient: d.deployerClient,
    beneficiary: d.sponsorAddress,
    entryPointAddress: d.entryPointAddress,
    chain: localChain,
    chainId: d.chainId,
  });
  inspector = new GasPassInspector(
    {
      registryAddress: d.registryAddress,
      paymasterAddress: d.paymasterAddress,
      streamControllerAddress: d.streamControllerAddress,
      defenderAddress: d.defenderAddress,
      entryPointAddress: d.entryPointAddress,
      rpcUrl: d.rpcUrl,
      chainId: d.chainId,
    },
    d.publicClient,
  );
  reservations = new GasPassReservationClient({
    publicClient: d.publicClient,
    walletClient: d.userClient,
    reservationAddress: d.reservationAddress,
    policyId: d.policyId,
    accountAddress: d.accountAddress,
    paymasterAddress: d.paymasterAddress,
    chain: localChain,
    expectedChainId: 31337,
  });
  // Deliberately NO gasLimits / paymaster gas limits: execute() must
  // obtain them from the bundler's eth_estimateUserOperationGas.
  user = await GasPass.init({
    walletClient: d.userClient,
    policyId: d.policyId,
    accountAddress: d.accountAddress,
    sponsorshipProvider: {
      bundlerUrl: bundler.url,
      registryAddress: d.registryAddress,
      paymasterAddress: d.paymasterAddress,
      entryPointAddress: d.entryPointAddress,
      rpcUrl: d.rpcUrl,
      chainId: d.chainId,
    },
    publicClient: d.publicClient,
    initCode: d.initCode,
    userOpReceiptPollMs: 100,
    userOpReceiptTimeoutMs: 60_000,
  });
  // buildUserOp does not consult the bundler, so building an op
  // standalone needs explicit limits (same values as the estimate).
  builder = await GasPass.init({
    walletClient: d.userClient,
    policyId: d.policyId,
    accountAddress: d.accountAddress,
    sponsorshipProvider: {
      bundlerUrl: bundler.url,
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
}, 180_000);

afterAll(async () => {
  await bundler.close();
});

describe('execute() through the local bundler shim (estimate path)', () => {
  it('runs identity → estimate → send → receipt and lands foo() with a real receipt', async () => {
    const fromBlock = await d.publicClient.getBlockNumber();
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const result = await user.execute({ to: d.targetAddress, data: fooCalldata });
    firstHash = result.userOpHash;
    firstTx = result.transactionHash;

    // The full bundler sequence ran, in order, over HTTP.
    const methods = bundler.requests.map((r) => r.method);
    expect(methods.slice(0, 4)).toEqual([
      'eth_chainId',
      'eth_supportedEntryPoints',
      'eth_estimateUserOperationGas',
      'eth_sendUserOperation',
    ]);
    expect(methods[4]).toBe('eth_getUserOperationReceipt');

    // Gas limits came from the bundler estimate, verbatim (no padding).
    expect(result.userOp.callGasLimit).toBe(toHex(LOCAL_BUNDLER_DEFAULT_ESTIMATE.callGasLimit));
    expect(result.userOp.verificationGasLimit).toBe(
      toHex(LOCAL_BUNDLER_DEFAULT_ESTIMATE.verificationGasLimit),
    );
    expect(result.userOp.preVerificationGas).toBe(
      toHex(LOCAL_BUNDLER_DEFAULT_ESTIMATE.preVerificationGas),
    );
    expect(result.userOp.paymasterVerificationGasLimit).toBe(
      toHex(LOCAL_BUNDLER_DEFAULT_ESTIMATE.paymasterVerificationGasLimit),
    );
    expect(result.userOp.paymasterPostOpGasLimit).toBe(
      toHex(LOCAL_BUNDLER_DEFAULT_ESTIMATE.paymasterPostOpGasLimit),
    );

    // Receipt identity + real (non-synthesized) fields.
    expect(result.receipt.success).toBe(true);
    expect(result.receipt.sender.toLowerCase()).toBe(d.accountAddress.toLowerCase());
    expect(result.receipt.entryPoint.toLowerCase()).toBe(d.entryPointAddress.toLowerCase());
    expect(result.receipt.nonce).toBe(0n);
    expect(result.receipt.actualGasCost).toBeGreaterThan(0n);
    expect(result.receipt.actualGasUsed).toBeGreaterThan(0n);
    // Real EntryPoint accounting: actualGasUsed includes the
    // 100,000 preVerificationGas (charged, never executed), so it
    // exceeds the bundle tx gasUsed here — the exact shape an
    // earlier SDK check wrongly refused as contradictory.
    expect(result.receipt.actualGasUsed).toBeGreaterThan(result.receipt.receipt.gasUsed);
    expect(result.receipt.logs.length).toBeGreaterThan(0);
    expect(await targetValue()).toBe(1n);

    // Independent on-chain cross-checks: the bundler-reported cost
    // must equal the EntryPoint event's, and settlement must exist.
    const status = await waitForUserOperation(inspector, result.userOpHash, {
      fromBlock,
      timeoutMs: 60_000,
      pollIntervalMs: 500,
    });
    expect(status.status).toBe('included');
    expect(status.success).toBe(true);
    expect(status.transactionHash?.toLowerCase()).toBe(result.transactionHash.toLowerCase());
    expect(status.actualGasCost).toBe(result.receipt.actualGasCost);
    const settlement = await getSpendSettlement(inspector, result.userOpHash, fromBlock);
    expect(settlement).not.toBeNull();
    expect((settlement?.streamPortion ?? -1n) + (settlement?.basePortion ?? -1n)).toBe(
      (settlement?.actualGasCost as bigint) + (settlement?.postOpGasReserveCost as bigint),
    );

    // The default pre-reservation settled in postOp; quota is free.
    const reservation = await reservations.getReservation(result.userOpHash);
    expect(reservation?.status).toBe(ReservationStatus.Settled);
    expect(await reservations.reservedFor()).toBe(0n);
  });

  it('a second execute() (nonce 1) lands through the same bundler', async () => {
    const barCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'bar', args: [41n] });
    const result = await user.execute({ to: d.targetAddress, data: barCalldata });
    expect(result.receipt.success).toBe(true);
    expect(result.receipt.nonce).toBe(1n);
    expect(result.userOpHash).not.toBe(firstHash);
    expect(await targetValue()).toBe(42n);
  });

  it('eth_getUserOperationByHash / receipt round-trip; unknown hash is null, not fabricated', async () => {
    const client = new BundlerClient(bundler.url);
    const byHash = await client.getUserOperationByHash(firstHash);
    expect(byHash).not.toBeNull();
    expect(byHash?.entryPoint.toLowerCase()).toBe(d.entryPointAddress.toLowerCase());
    expect(byHash?.transactionHash?.toLowerCase()).toBe(firstTx.toLowerCase());
    expect(byHash?.userOperation.sender.toLowerCase()).toBe(d.accountAddress.toLowerCase());
    expect(byHash?.userOperation.nonce).toBe(0n);

    const receipt = await client.getUserOperationReceipt(firstHash);
    expect(receipt?.receipt.transactionHash.toLowerCase()).toBe(firstTx.toLowerCase());

    const unknown = `0x${'00'.repeat(31)}01` as Hex;
    expect(await client.getUserOperationReceipt(unknown)).toBeNull();
    expect(await client.getUserOperationByHash(unknown)).toBeNull();
  });
});

describe('execute() rejection through the local bundler shim', () => {
  it('a non-allowlisted selector is refused at send time, decodes typed, and frees the reservation', async () => {
    const payMeCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'payMe' });
    // Same nonce/limits/anchor window: build first to learn the hash
    // execute() will reserve against. (The anchor is chain-time
    // based; if a block boundary rolls it, the hash differs and the
    // reservation assertion below is skipped rather than flaky.)
    const { userOpHash } = await builder.buildUserOp({ to: d.targetAddress, data: payMeCalldata });
    const valueBefore = await targetValue();
    const sendsBefore = bundler.requests.filter((r) => r.method === 'eth_sendUserOperation').length;

    let caught: unknown;
    try {
      await user.execute({ to: d.targetAddress, data: payMeCalldata });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeDefined();
    expect((caught as { code?: string }).code).toBe(GasPassErrorCode.SELECTOR_NOT_ALLOWED);
    // Refused at send: exactly one more send attempt, nothing landed.
    expect(bundler.requests.filter((r) => r.method === 'eth_sendUserOperation').length).toBe(
      sendsBefore + 1,
    );
    expect(await targetValue()).toBe(valueBefore);
    expect(await reservations.reservedFor()).toBe(0n);
    const reservation = await reservations.getReservation(userOpHash);
    if (reservation !== null) {
      expect(reservation.status).toBe(ReservationStatus.Failed);
    }
  });

  it('the shim refuses a wrong EntryPoint and a non-anvil chain', async () => {
    const client = new BundlerClient(bundler.url);
    const { userOp } = await builder.buildUserOp({
      to: d.targetAddress,
      data: encodeFunctionData({ abi: targetAbi, functionName: 'foo' }),
    });
    await expect(
      client.sendUserOperation(userOp, '0x000000000000000000000000000000000000dEaD'),
    ).rejects.toThrow(/unsupported EntryPoint/);
    await expect(
      startLocalBundler({
        publicClient: d.publicClient,
        walletClient: d.deployerClient,
        beneficiary: d.sponsorAddress,
        entryPointAddress: d.entryPointAddress,
        chain: localChain,
        chainId: 688689,
      }),
    ).rejects.toThrow(/anvil.*only/);
  });
});
