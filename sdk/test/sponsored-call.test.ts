/**
 * sponsored-call.test.ts — full sponsored UserOp round-trip on local anvil.
 *
 * Builds + signs with the SDK (`GasPass.buildUserOp`), submits via a
 * direct EntryPoint `handleOps` call (no bundler runs locally — the
 * bundler transport is explicitly NOT proven here), then waits for
 * inclusion via EntryPoint logs and checks the `SpendSettled`
 * settlement. Also covers the rejection path end-to-end: a UserOp
 * whose selector is not allowlisted reverts in the real EntryPoint,
 * and the SDK decodes that failure to TARGET_NOT_ALLOWED.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { encodeFunctionData, parseAbi, size, type Hex } from 'viem';
import {
  BundlerError,
  GasPass,
  GasPassErrorCode,
  GasPassInspector,
  decodePaymasterData,
  decodeSponsorshipError,
  getSpendSettlement,
  packUserOperation,
  waitForUserOperation,
} from '../src/index.js';
import {
  LOCAL_RPC_URL,
  deployLocalSystem,
  deployerAccount,
  submitUserOpDirect,
  type LocalDeployment,
} from '../examples/local-deploy.js';

const targetAbi = parseAbi([
  'function foo() returns (uint256)',
  'function bar(uint256 x) returns (uint256)',
  'function payMe() payable returns (uint256)',
  'function value() view returns (uint256)',
]);
const handleOpsAbi = parseAbi([
  'function handleOps((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)[] ops, address payable beneficiary)',
]);

let d: LocalDeployment;
let sponsor: GasPass;
let user: GasPass;
let inspector: GasPassInspector;

const provider = () =>
  ({
    bundlerUrl: 'http://127.0.0.1:3000', // nothing contacts it on the direct path
    registryAddress: d.registryAddress,
    paymasterAddress: d.paymasterAddress,
    entryPointAddress: d.entryPointAddress,
    rpcUrl: d.rpcUrl,
    chainId: d.chainId,
  }) as const;

beforeAll(async () => {
  d = await deployLocalSystem(LOCAL_RPC_URL);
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
  const common = {
    policyId: d.policyId,
    accountAddress: d.accountAddress,
    sponsorshipProvider: provider(),
    publicClient: d.publicClient,
    initCode: d.initCode,
    gasLimits: d.gasLimits,
    paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
    paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
  };
  sponsor = await GasPass.init({ walletClient: d.deployerClient, ...common });
  user = await GasPass.init({ walletClient: d.userClient, ...common });
}, 180_000);

async function targetValue(): Promise<bigint> {
  return d.publicClient.readContract({
    address: d.targetAddress,
    abi: targetAbi,
    functionName: 'value',
  });
}

describe('activate + buildUserOp', () => {
  it('activate() authorizes the account (receipt success)', async () => {
    const result = await sponsor.activate({ user: d.accountAddress });
    expect(result.receipt.status).toBe('success');
    expect(result.user.toLowerCase()).toBe(d.accountAddress.toLowerCase());
    expect(result.policyId).toBe(d.policyId);
    expect(await inspector.isAuthorized(d.policyId, d.accountAddress)).toBe(true);
  });

  it('buildUserOp returns a signed op for the GasPass paymaster (no submission)', async () => {
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const { userOp, userOpHash } = await user.buildUserOp({
      to: d.targetAddress,
      data: fooCalldata,
    });
    expect(userOpHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(userOp.sender.toLowerCase()).toBe(d.accountAddress.toLowerCase());
    expect(userOp.paymaster.toLowerCase()).toBe(d.paymasterAddress.toLowerCase());
    // 116-byte format (Phase 8.3, R1): paymasterData is 64 bytes,
    // abi.encode(policyId, validUntil), with validUntil = chainNow +
    // 900 s (default window). The anchor must still be in the future
    // at build time and no more than one window ahead.
    expect(size(userOp.paymasterData)).toBe(64);
    const decoded = decodePaymasterData(userOp.paymasterData);
    expect(decoded.policyId).toBe(d.policyId);
    const now = (await d.publicClient.getBlock({ blockTag: 'latest' })).timestamp;
    expect(decoded.validUntil).toBeGreaterThan(now);
    expect(decoded.validUntil).toBeLessThanOrEqual(now + 900n);
    expect(size(packUserOperation(userOp).paymasterAndData)).toBe(116);
    expect(userOp.signature.length).toBe(2 + 65 * 2);
    expect(userOp.callGasLimit).toBe(`0x${(200_000).toString(16)}`);
    expect(userOp.verificationGasLimit).toBe(`0x${(500_000).toString(16)}`);
    expect(userOp.factory?.toLowerCase()).toBe(d.factoryAddress.toLowerCase());
    expect(userOp.nonce).toBe('0x0');
  });
});

describe('full sponsored round-trip (direct handleOps, no bundler)', () => {
  it('foo() executes, settles, and debits exactly the charged cost', async () => {
    const fromBlock = await d.publicClient.getBlockNumber();
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const { userOp, userOpHash } = await user.buildUserOp({
      to: d.targetAddress,
      data: fooCalldata,
    });
    const bundleTx = await submitUserOpDirect(d, packUserOperation(userOp));
    expect(bundleTx).toMatch(/^0x[0-9a-f]{64}$/);

    const status = await waitForUserOperation(inspector, userOpHash, {
      fromBlock,
      timeoutMs: 60_000,
      pollIntervalMs: 500,
    });
    expect(status.status).toBe('included');
    expect(status.success).toBe(true);
    expect(status.transactionHash?.toLowerCase()).toBe(bundleTx.toLowerCase());
    expect(status.actualGasCost).not.toBeNull();
    expect(status.actualGasCost as bigint).toBeGreaterThan(0n);
    expect(status.settlementFound).toBe(true);
    expect(status.settlementMode).toBe('opSucceeded');
    expect(status.streamPortion).toBe(0n); // no stream linked: base only
    expect(await targetValue()).toBe(1n);

    // The split sums to the SETTLED cost — the settlement's own
    // `actualGasCost` PLUS `postOpGasReserveCost` (Finding 1, Phase 7:
    // the postOp gas reserve the EntryPoint charges the paymaster
    // deposit for, priced at `actualUserOpFeePerGas` and recorded in
    // the quota ledgers) — not to `actualGasCost` alone. The contract
    // invariant (GasPassPaymaster.sol:396, Foundry
    // `test_f1_settledSpendIncludesPostOpReserve`) is
    // streamPortion + basePortion == actualGasCost +
    // postOpGasReserveCost. The `UserOperationEvent`'s cost is larger
    // still: it is measured after postOp runs (see the
    // SponsoredTransactionStatus docs in types.ts). The reserve is
    // nonzero on anvil (500,000 gas units × the live fee per gas),
    // so these assertions also prove the 8th event field is decoded.
    const settlement = await getSpendSettlement(inspector, userOpHash, fromBlock);
    expect(settlement).not.toBeNull();
    expect(settlement?.postOpGasReserveCost).toBeGreaterThan(0n);
    expect((settlement?.streamPortion ?? -1n) + (settlement?.basePortion ?? -1n)).toBe(
      (settlement?.actualGasCost as bigint) + (settlement?.postOpGasReserveCost as bigint),
    );
    expect(status.basePortion).toBe(settlement?.basePortion);
    expect(status.postOpGasReserveCost).toBe(settlement?.postOpGasReserveCost);
    expect((status.actualGasCost as bigint) >= (settlement?.actualGasCost as bigint)).toBe(true);

    const quota = await inspector.getQuota(d.policyId, d.accountAddress);
    expect(quota.userSpent).toBe(
      (settlement?.actualGasCost as bigint) + (settlement?.postOpGasReserveCost as bigint),
    );
    expect(quota.baseRemaining).toBe(
      10n * 10n ** 18n -
        ((settlement?.actualGasCost as bigint) + (settlement?.postOpGasReserveCost as bigint)),
    );
  });

  it('a second UserOp (nonce 1) executes as well', async () => {
    const fromBlock = await d.publicClient.getBlockNumber();
    const barCalldata = encodeFunctionData({
      abi: targetAbi,
      functionName: 'bar',
      args: [41n],
    });
    const { userOp, userOpHash } = await user.buildUserOp({
      to: d.targetAddress,
      data: barCalldata,
    });
    expect(userOp.nonce).toBe('0x1');
    await submitUserOpDirect(d, packUserOperation(userOp));
    const status = await waitForUserOperation(inspector, userOpHash, {
      fromBlock,
      timeoutMs: 60_000,
      pollIntervalMs: 500,
    });
    expect(status.status).toBe('included');
    expect(status.success).toBe(true);
    expect(await targetValue()).toBe(42n); // 1 (foo) + 41 (bar)
  });
});

describe('rejection path, end-to-end', () => {
  it('a non-allowlisted selector on an allowlisted target reverts and decodes to SELECTOR_NOT_ALLOWED', async () => {
    const payMeCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'payMe' });
    const { userOp } = await user.buildUserOp({
      to: d.targetAddress,
      data: payMeCalldata,
    });
    const decoded = await decodedHandleOpsRevert(packUserOperation(userOp));
    expect(decoded.code).toBe(GasPassErrorCode.SELECTOR_NOT_ALLOWED);
  });

  it('a non-allowlisted target reverts and decodes to TARGET_NOT_ALLOWED', async () => {
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const { userOp } = await user.buildUserOp({
      to: d.registryAddress,
      data: fooCalldata,
    });
    const decoded = await decodedHandleOpsRevert(packUserOperation(userOp));
    expect(decoded.code).toBe(GasPassErrorCode.TARGET_NOT_ALLOWED);
  });

  /** Simulate handleOps so the revert (with its data) surfaces, then decode it with the SDK. */
  async function decodedHandleOpsRevert(
    packed: ReturnType<typeof packUserOperation>,
  ): Promise<ReturnType<typeof decodeSponsorshipError>> {
    let caught: unknown;
    try {
      await d.publicClient.simulateContract({
        address: d.entryPointAddress,
        abi: handleOpsAbi,
        functionName: 'handleOps',
        args: [[packed], d.sponsorAddress],
        account: deployerAccount,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
    return decodeSponsorshipError(caught);
  }
});

describe('bundler path failure mode', () => {
  it('execute() with an unreachable bundler throws BundlerError (nothing is submitted)', async () => {
    const unreachable = await GasPass.init({
      walletClient: d.userClient,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: { ...provider(), bundlerUrl: 'http://127.0.0.1:1' },
      publicClient: d.publicClient,
      initCode: d.initCode,
      gasLimits: d.gasLimits,
      paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
      paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
    });
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const valueBefore = await targetValue();
    await expect(
      unreachable.execute({ to: d.targetAddress, data: fooCalldata }),
    ).rejects.toThrow(BundlerError);
    expect(await targetValue()).toBe(valueBefore);
  });
});
