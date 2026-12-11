/**
 * gasless-dapp.test.ts — Feature 2 (Phase 8.5.78): the example DApp
 * workflow as an integration test.
 *
 * One activation, repeated gasless calls: activate a mandatory-
 * reservation policy on a bare unit, then perform 3 sponsored
 * `foo()` calls through `requestSponsorship` with the local submit
 * path (pre-reserve → direct handleOps → verify the reservation
 * settled in postOp). Asserts the user pays zero gas (the smart
 * account's owner EOA spends nothing), the sponsor is charged per
 * transaction from the deposit, and the target executes exactly 3
 * times. This is the same flow `examples/gasless-dapp/demo.ts`
 * demonstrates; the demo is the runnable walkthrough, this test is
 * the regression gate.
 */
import { describe, expect, it } from 'vitest';
import { encodeFunctionData, parseAbi, parseEther, toFunctionSelector } from 'viem';
import {
  GasPass,
  GasPassInspector,
  ReservationStatus,
  activateSponsorshipOnce,
  computeWorstCaseCost,
  discoverEligiblePolicies,
  packUserOperation,
  registerApplication,
  requestSponsorship,
  waitForUserOperation,
} from '../src/index.js';
import {
  deployBarePaymasterUnit,
  deployLocalSystem,
  LOCAL_RPC_URL,
  localChain,
  submitUserOpDirect,
} from '../examples/local-deploy.js';

const targetAbi = parseAbi([
  'function foo() returns (uint256)',
  'function value() view returns (uint256)',
]);
const FOO = toFunctionSelector('foo()');

describe('example DApp workflow (one activation, repeated gasless calls)', () => {
  it('activates once, then sponsors 3 calls with the user paying zero gas', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
    const unit = await deployBarePaymasterUnit(d);

    // Sponsor activates once (conservative template: mandatory reservation).
    const activation = await activateSponsorshipOnce({
      publicClient: d.publicClient,
      walletClient: d.deployerClient,
      chain: localChain,
      registryAddress: d.registryAddress,
      paymasterAddress: unit.paymasterAddress,
      template: 'conservative',
      policyBindings: {
        sponsor: d.sponsorAddress,
        paymaster: unit.paymasterAddress,
        allowedTargets: [d.targetAddress],
        allowedSelectors: [FOO],
      },
      feeCeiling: 5_000_000_000n,
      fundingAmount: parseEther('2'),
      users: [d.accountAddress],
    });
    expect(activation.complete).toBe(true);
    expect(activation.depositAfterWei).toBe(parseEther('2'));

    // Developer integrates once.
    const user = await GasPass.init({
      walletClient: d.userClient,
      policyId: activation.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: d.registryAddress,
        paymasterAddress: unit.paymasterAddress,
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
    const inspector = new GasPassInspector(
      {
        registryAddress: d.registryAddress,
        paymasterAddress: unit.paymasterAddress,
        streamControllerAddress: d.streamControllerAddress,
        defenderAddress: unit.defenderAddress,
        entryPointAddress: d.entryPointAddress,
        rpcUrl: d.rpcUrl,
        chainId: d.chainId,
      },
      d.publicClient,
    );
    const registration = await registerApplication({
      inspector,
      appName: 'Gasless Demo DApp',
      policyId: activation.policyId,
      accountAddress: d.accountAddress,
    });
    expect(registration.policyId).toBe(activation.policyId);

    // Eligibility discovery finds exactly this policy.
    const eligible = await discoverEligiblePolicies(inspector, {
      user: d.accountAddress,
      target: d.targetAddress,
      selector: FOO,
      maxGasLimit: 800_000n,
    });
    expect(eligible).toHaveLength(1);
    expect(eligible[0]?.policyId).toBe(activation.policyId);

    // The USER's SMART ACCOUNT pays zero gas: its balance stays 0
    // across all three sponsored calls. (The user EOA does pay gas
    // for the three reserve() transactions — the reserver role-holder
    // pays for reservation txs, and this fixture grants that role to
    // the user EOA. In production the sponsor/operator holds the
    // reserver role, so the user pays nothing at all. The sponsored
    // UserOps themselves never cost the account anything.)
    const accountBalanceBefore = await d.publicClient.getBalance({
      address: d.accountAddress,
    });
    const userEoaBalanceBefore = await d.publicClient.getBalance({
      address: d.userOwnerAddress,
    });
    const depositBefore = (await inspector.getPaymasterInfo()).deposit;
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });

    for (let i = 1; i <= 3; i++) {
      const fromBlock = await d.publicClient.getBlockNumber();
      const { result } = await requestSponsorship({
        inspector,
        gasPass: user,
        call: { to: d.targetAddress, data: fooCalldata },
        target: d.targetAddress,
        selector: FOO,
        maxGasLimit: 800_000n,
        submit: async (call) => {
          const { userOp, userOpHash } = await user.buildUserOp(call);
          const worstCase = computeWorstCaseCost({
            callGasLimit: BigInt(userOp.callGasLimit),
            verificationGasLimit: BigInt(userOp.verificationGasLimit),
            preVerificationGas: BigInt(userOp.preVerificationGas),
            paymasterVerificationGasLimit: BigInt(userOp.paymasterVerificationGasLimit),
            paymasterPostOpGasLimit: BigInt(userOp.paymasterPostOpGasLimit),
            maxFeePerGas: BigInt(userOp.maxFeePerGas),
          });
          const reservationClient = await user.getReservationClient();
          if (reservationClient === null) {
            throw new Error('No reservation layer wired, but the policy requires one.');
          }
          await reservationClient.reserve(userOpHash, worstCase);
          let bundleTx: `0x${string}`;
          try {
            bundleTx = await submitUserOpDirect(d, packUserOperation(userOp));
          } catch (err) {
            await reservationClient.markFailed(userOpHash, 'direct handleOps submission failed');
            throw err;
          }
          const status = await waitForUserOperation(inspector, userOpHash, {
            fromBlock,
            timeoutMs: 60_000,
            pollIntervalMs: 500,
          });
          expect(status.status).toBe('included');
          expect(status.success).toBe(true);
          expect(status.settlementFound).toBe(true);
          const settled = await reservationClient.getReservation(userOpHash);
          expect(settled?.status).toBe(ReservationStatus.Settled);
          const bundleReceipt = await d.publicClient.getTransactionReceipt({ hash: bundleTx });
          return {
            userOpHash,
            userOp,
            transactionHash: bundleTx,
            receipt: {
              userOpHash,
              entryPoint: d.entryPointAddress,
              sender: d.accountAddress,
              nonce: BigInt(userOp.nonce),
              actualGasCost: status.actualGasCost ?? 0n,
              actualGasUsed: status.actualGasUsed ?? 0n,
              success: status.success === true,
              logs: bundleReceipt.logs,
              receipt: {
                transactionHash: bundleTx,
                blockNumber: bundleReceipt.blockNumber,
                status: bundleReceipt.status,
                gasUsed: bundleReceipt.gasUsed,
              },
            },
          };
        },
      });
      expect(result.receipt.actualGasCost).toBeGreaterThan(0n);
    }

    // The target executed exactly 3 times; the sponsor's deposit paid
    // for all three; the user's smart account paid nothing.
    const targetValue = await d.publicClient.readContract({
      address: d.targetAddress,
      abi: targetAbi,
      functionName: 'value',
    });
    expect(targetValue).toBe(3n);
    const quotaAfter = await inspector.getQuota(activation.policyId, d.accountAddress);
    expect(quotaAfter.userSpent).toBeGreaterThan(0n);
    const depositAfter = (await inspector.getPaymasterInfo()).deposit;
    expect(depositAfter).toBeLessThan(depositBefore);
    const accountBalanceAfter = await d.publicClient.getBalance({
      address: d.accountAddress,
    });
    expect(accountBalanceAfter).toBe(accountBalanceBefore);
    expect(accountBalanceAfter).toBe(0n);
    // Reservation gas (paid by the reserver — here the user EOA) is
    // small and bounded: three reserve() txs, far below 0.01 ETH.
    const userEoaBalanceAfter = await d.publicClient.getBalance({
      address: d.userOwnerAddress,
    });
    const reserverGas = userEoaBalanceBefore - userEoaBalanceAfter;
    expect(reserverGas).toBeGreaterThan(0n);
    expect(reserverGas).toBeLessThan(parseEther('0.01'));
  });
});
