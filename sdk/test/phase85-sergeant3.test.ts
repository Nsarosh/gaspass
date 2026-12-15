/**
 * phase85-sergeant3.test.ts — Phase 8.5 (Sergeant 3) SDK regressions:
 * 8.5-LOW-1 (receipt timeout must be USEROP_RECEIPT_TIMEOUT, not
 * BUNDLER_ERROR), 8.5-LOW-2 (getQuota surfaces a stream-read failure
 * via `streamReadFailed` instead of silently reporting 0), 8.5-LOW-3
 * (reservation client re-validates the paymaster wiring on every
 * call — no stale client after a re-wire), 8.5-INFO-5 (the
 * mandatory-policy opt-out guard runs BEFORE the stream checkpoint,
 * so a doomed op pays for no checkpoint transaction).
 *
 * Each `describe` block deploys its own local system (anvil is
 * started by the global setup); no live network, no bundler, no
 * private keys beyond the anvil test accounts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  encodeFunctionData,
  parseAbi,
  parseEther,
  parseEventLogs,
  toFunctionSelector,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import {
  BundlerClient,
  decodeSponsorshipError,
  GasPass,
  GasPassInspector,
  ReservationRequiredError,
  UserOpTimeoutError,
} from '../src/index.js';
import {
  LOCAL_RPC_URL,
  deployBarePaymasterUnit,
  deployLocalSystem,
  deploySecondPaymasterUnit,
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
let mandatoryPolicyId: Hex;
let mandatoryUser: GasPass;
let defaultStreamId: Hex;
let mandatoryStreamId: Hex;

function baseInitConfig(bundlerUrl: string, policyId: Hex, paymasterAddress: Address) {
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

async function linkStream(policyId: Hex, paymasterAddress: Address): Promise<Hex> {
  const now = (await d.publicClient.getBlock({ blockTag: 'latest' })).timestamp;
  const createHash = await d.deployerClient.writeContract({
    address: d.streamControllerAddress,
    abi: gasStreamControllerAbi,
    functionName: 'createStream',
    args: [policyId, d.accountAddress, parseEther('1'), parseEther('10'), now, now + 86_400n],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  const createReceipt = await d.publicClient.waitForTransactionReceipt({ hash: createHash });
  const created = parseEventLogs({
    abi: gasStreamControllerAbi,
    eventName: 'StreamCreated',
    logs: createReceipt.logs,
  });
  const streamId = created[0]?.args.streamId as Hex;
  if (streamId === undefined) throw new Error('StreamCreated event not found');
  const linkHash = await d.deployerClient.writeContract({
    address: paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'setStream',
    args: [policyId, d.accountAddress, streamId],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  await d.publicClient.waitForTransactionReceipt({ hash: linkHash });
  const spenderHash = await d.deployerClient.writeContract({
    address: d.streamControllerAddress,
    abi: gasStreamControllerAbi,
    functionName: 'setSpender',
    args: [paymasterAddress, true],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  await d.publicClient.waitForTransactionReceipt({ hash: spenderHash });
  return streamId;
}

async function setReservationOnPaymaster(
  paymasterAddress: Address,
  address: Address,
): Promise<void> {
  const hash = await d.deployerClient.writeContract({
    address: paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'setReservation',
    args: [address],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  await d.publicClient.waitForTransactionReceipt({ hash });
}

beforeAll(async () => {
  // Phase 8.5.10 (CH-44): the default policy's stream must be pre-linked
  // (cancelled) before binding, so `linkStream` below can re-link a live
  // stream over the cancelled link while the unit is bound+funded.
  d = await deployLocalSystem(LOCAL_RPC_URL, { prelinkCancelledStream: true });

  // Phase 8.5.9 (1:1 binding): the mandatory policy needs its own
  // paymaster unit — the first paymaster is already bound to the
  // default policy.
  u2 = await deploySecondPaymasterUnit(d);

  // Mandatory policy (same shape as mandatory-reservation.test.ts).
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

  // Streams linked to both policies (LOW-2 needs a stream to read on
  // the default policy; INFO-5 needs one on the mandatory policy so
  // a checkpoint transaction would actually be sent pre-fix).
  defaultStreamId = await linkStream(d.policyId, d.paymasterAddress);
  mandatoryStreamId = await linkStream(mandatoryPolicyId, u2.paymasterAddress);
  expect(defaultStreamId).not.toBe(mandatoryStreamId);

  mandatoryUser = await GasPass.init(
    baseInitConfig('http://127.0.0.1:1', mandatoryPolicyId, u2.paymasterAddress) as never,
  );
}, 180_000);

describe('8.5-LOW-1: receipt timeout is USEROP_RECEIPT_TIMEOUT', () => {
  let nullBundler: Server;
  let nullBundlerUrl = '';

  beforeAll(async () => {
    nullBundler = createServer((_req: IncomingMessage, res: ServerResponse) => {
      // Every RPC call answers "no receipt yet" (null result) — the
      // bundler is reachable but the UserOp never lands.
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: null }));
    });
    await new Promise<void>((resolve) => {
      nullBundler.listen(0, '127.0.0.1', () => resolve());
    });
    const address = nullBundler.address();
    if (typeof address !== 'object' || address === null) throw new Error('null bundler did not listen');
    nullBundlerUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    nullBundler?.close();
  });

  it('waitForUserOperationReceipt rejects with UserOpTimeoutError (code USEROP_RECEIPT_TIMEOUT), not BundlerError', async () => {
    const bundler = new BundlerClient(nullBundlerUrl);
    const hash = `0x${'11'.repeat(32)}` as Hex;
    let caught: unknown;
    try {
      await bundler.waitForUserOperationReceipt(hash, 60, 10);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(UserOpTimeoutError);
    expect((caught as UserOpTimeoutError).code).toBe('USEROP_RECEIPT_TIMEOUT');
    expect((caught as UserOpTimeoutError).message).toContain('may still be');
  });

  it('waitForUserOperationReceipt rejects non-positive timeout/poll instead of spinning on a NaN deadline', async () => {
    const bundler = new BundlerClient(nullBundlerUrl);
    const hash = `0x${'33'.repeat(32)}` as Hex;
    await expect(bundler.waitForUserOperationReceipt(hash, 0, 10)).rejects.toThrow(
      /timeoutMs must be a positive integer/,
    );
    await expect(bundler.waitForUserOperationReceipt(hash, 60, 0)).rejects.toThrow(
      /pollMs must be a positive integer/,
    );
    await expect(
      bundler.waitForUserOperationReceipt(hash, Number.NaN, 10),
    ).rejects.toThrow(/timeoutMs must be a positive integer/);
    // Over-cap values are refused too (same 2^31-1 bound as
    // requestTimeoutMs): uncapped, the deadline is effectively
    // infinite and the outcome-UNKNOWN error never surfaces.
    await expect(
      bundler.waitForUserOperationReceipt(hash, 2_147_483_648, 10),
    ).rejects.toThrow(/timeoutMs must be a positive integer \(ms\) no greater than 2147483647/);
    await expect(
      bundler.waitForUserOperationReceipt(hash, 60, 2_147_483_648),
    ).rejects.toThrow(/pollMs must be a positive integer \(ms\) no greater than 2147483647/);
  });

  it('decodeSponsorshipError passes a UserOpTimeoutError through unchanged', async () => {
    const bundler = new BundlerClient(nullBundlerUrl);
    const hash = `0x${'22'.repeat(32)}` as Hex;
    let caught: unknown;
    try {
      await bundler.waitForUserOperationReceipt(hash, 60, 10);
    } catch (err) {
      caught = err;
    }
    expect(decodeSponsorshipError(caught)).toBe(caught);
    expect((decodeSponsorshipError(caught) as UserOpTimeoutError).code).toBe(
      'USEROP_RECEIPT_TIMEOUT',
    );
  });
});

describe('8.5-LOW-2: getQuota surfaces a stream-read failure', () => {
  it('healthy stream: streamReadFailed is false and streamAccrued is positive after a checkpoint', async () => {
    // accruedQuota is the CHECKPOINTED amount: 0 until a checkpoint
    // lands, even with live accrual. Checkpoint first so there is
    // something to read.
    const cpHash = await d.deployerClient.writeContract({
      address: d.streamControllerAddress,
      abi: gasStreamControllerAbi,
      functionName: 'checkpointStream',
      args: [defaultStreamId],
      account: d.deployerClient.account!,
      chain: d.publicClient.chain,
    });
    await d.publicClient.waitForTransactionReceipt({ hash: cpHash });
    const inspector = new GasPassInspector(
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
    const quota = await inspector.getQuota(d.policyId, d.accountAddress);
    expect(quota.streamReadFailed).toBe(false);
    expect(quota.streamAccrued).toBeGreaterThan(0n);
    expect(quota.streamCancelled).toBe(false);
  });

  it('codeless stream controller: streamReadFailed is true, amounts are fail-closed 0, flags stay unknown (false)', async () => {
    const inspector = new GasPassInspector(
      {
        registryAddress: d.registryAddress,
        paymasterAddress: d.paymasterAddress,
        // An EOA with no code — every stream read reverts/fails to decode.
        streamControllerAddress: '0x1111111111111111111111111111111111111111',
        defenderAddress: d.defenderAddress,
        entryPointAddress: d.entryPointAddress,
        rpcUrl: d.rpcUrl,
        chainId: d.chainId,
      },
      d.publicClient,
    );
    const quota = await inspector.getQuota(d.policyId, d.accountAddress);
    expect(quota.streamReadFailed).toBe(true);
    expect(quota.streamAccrued).toBe(0n);
    // Fail-closed: a failed read must not be reported as "not
    // cancelled" — false here means UNKNOWN, not false (see Quota
    // doc in types.ts).
    expect(quota.streamCancelled).toBe(false);
  });
});

describe('8.5-LOW-3: reservation client re-validates the paymaster wiring', () => {
  it('unwire -> getReservationClient() returns null (no stale client); re-wire -> fresh client', async () => {
    // Phase 8.5.9 (Change 8 freeze): the pointer setters are frozen
    // once a policy is bound and the unit is funded, so the
    // unwire / re-wire under test runs on a BARE unit (reservation
    // wired, NO policy bound yet) — the live paymaster can no
    // longer be re-pointed. The client logic under test is
    // identical: it re-reads the live wiring on every call.
    const bare = await deployBarePaymasterUnit(d, { wireReservation: true });
    const user = await GasPass.init(
      baseInitConfig('http://127.0.0.1:1', d.policyId, bare.paymasterAddress) as never,
    );
    const first = await user.getReservationClient();
    expect(first).not.toBeNull();
    // Same wiring: the cached client is returned.
    expect(await user.getReservationClient()).toBe(first);

    // Owner unwires the layer: the next call must return null, not
    // the stale cached client (pre-fix it returned the dead client,
    // so a mandatory op reserved against a dead ledger).
    await setReservationOnPaymaster(bare.paymasterAddress, zeroAddress);
    expect(await user.getReservationClient()).toBeNull();

    // Owner re-wires: a FRESH client for the live address, never the
    // old instance.
    await setReservationOnPaymaster(bare.paymasterAddress, bare.reservationAddress);
    const second = await user.getReservationClient();
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);

    // Explicit invalidation forces a re-resolve as well.
    user.invalidateReservationClient();
    const third = await user.getReservationClient();
    expect(third).not.toBeNull();
    expect(third).not.toBe(second);
  });
});

describe('8.5-INFO-5: opt-out guard runs before the stream checkpoint', () => {
  it('execute({ reserve: false }) under a mandatory policy throws without sending a checkpoint transaction', async () => {
    const nonceBefore = await d.publicClient.getTransactionCount({
      address: d.userOwnerAddress,
    });
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    await expect(
      mandatoryUser.execute({ to: d.targetAddress, data: fooCalldata }, { reserve: false }),
    ).rejects.toThrow(ReservationRequiredError);
    // No checkpoint transaction was sent: the user EOA nonce is
    // unchanged (pre-fix, execute() checkpointed first and the
    // nonce advanced by 1 before the same throw).
    const nonceAfter = await d.publicClient.getTransactionCount({
      address: d.userOwnerAddress,
    });
    expect(nonceAfter).toBe(nonceBefore);
  });
});
