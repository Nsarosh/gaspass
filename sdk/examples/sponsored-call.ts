#!/usr/bin/env node
/**
 * sponsored-call.ts — minimal GasPass end-to-end example on a local anvil chain.
 *
 * Run from `sdk/`: `npm run example`
 *
 * Flow: start anvil → deploy the real contracts (registry, paymaster,
 * stream controller, NFT, defender, canonical EntryPoint v0.7.0,
 * SimpleAccountFactory) → `GasPass.init` → `activate` (authorize the
 * smart account) → inspect policy/quota/entitlement/paymaster →
 * advisory `evaluateSponsorship` → `buildUserOp` (sign, no submit) →
 * submit via a direct EntryPoint `handleOps` call → wait for inclusion
 * via EntryPoint logs → print the settlement (stream/base split).
 *
 * WHAT THIS PROVES (on a local chain, against the real contracts):
 * - the SDK's init / activate / inspection / evaluation calls work
 *   against the real registry + paymaster;
 * - a UserOp built + signed by the SDK passes the paymaster's
 *   `validatePaymasterUserOp`, executes the allowlisted call, and
 *   settles in `postOp` (quota debited, `SpendSettled` emitted).
 *
 * WHAT IT DOES *NOT* PROVE:
 * - the bundler transport (`eth_sendUserOperation`,
 *   `eth_estimateUserOperationGas`, mempool simulation). There is no
 *   public bundler for Pharos Atlantic and none runs locally, so the
 *   example submits with a direct `handleOps` call — the documented
 *   stopgap (docs/BUNDLER.md §5.5), never the delivery path.
 *   Production submissions go through `GasPass.execute()` and a
 *   self-hosted Rundler/Alto bundler.
 * - anything about Pharos Atlantic itself: anvil is chain 31337, not
 *   688689, and Pharos's charge-by-`gas_limit` economics do not apply
 *   here. Live-network behaviour still needs the Phase 2 live test.
 *
 * Local development only: anvil's public test keys, no testnet, no
 * private keys, no deployment outside the local chain.
 */
import { encodeFunctionData, parseAbi, toFunctionSelector } from 'viem';
import {
  GasPass,
  GasPassInspector,
  packUserOperation,
  waitForUserOperation,
} from '../src/index.js';
import {
  deployLocalSystem,
  LOCAL_RPC_URL,
  startAnvil,
  stopAnvil,
  submitUserOpDirect,
} from './local-deploy.js';

const targetAbi = parseAbi([
  'function foo() returns (uint256)',
  'function value() view returns (uint256)',
]);

async function main(): Promise<void> {
  console.log('GasPass SDK example — sponsored call on local anvil');
  const anvil = await startAnvil();
  try {
    // 1. Deploy the real system locally.
    const d = await deployLocalSystem(LOCAL_RPC_URL);
    console.log(`  registry    ${d.registryAddress}`);
    console.log(`  paymaster   ${d.paymasterAddress}`);
    console.log(`  entryPoint  ${d.entryPointAddress} (local deploy of canonical v0.7.0)`);
    console.log(`  account     ${d.accountAddress} (counterfactual SimpleAccount)`);
    console.log(`  policy      ${d.policyId}`);

    const provider = {
      // No bundler runs locally; nothing on the direct-handleOps path
      // below contacts this URL. `GasPass.execute()` (the bundler path)
      // would use it — see the note at the end of this file.
      bundlerUrl: 'http://127.0.0.1:3000',
      registryAddress: d.registryAddress,
      paymasterAddress: d.paymasterAddress,
      entryPointAddress: d.entryPointAddress,
      rpcUrl: d.rpcUrl,
      chainId: d.chainId,
    };

    // 2. Sponsor side: authorize the smart account under the policy.
    const sponsor = await GasPass.init({
      walletClient: d.deployerClient,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: provider,
      publicClient: d.publicClient,
      initCode: d.initCode,
      gasLimits: d.gasLimits,
      paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
      paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
    });
    const activation = await sponsor.activate({ user: d.accountAddress });
    console.log(`  activate    tx ${activation.hash} (authorized ${activation.user})`);

    // 3. Inspection: policy, paymaster, quota, advisory evaluation.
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
    const inspected = await inspector.inspectPolicy(d.policyId);
    console.log(
      `  policy      active=${inspected.active} maxGasPerTx=${inspected.policy.maxGasPerTx} ` +
        `maxSpendPerTx=${inspected.policy.maxSpendPerTx} wei`,
    );
    const paymasterInfo = await inspector.getPaymasterInfo();
    console.log(
      `  paymaster   live=${paymasterInfo.live} mechanism=${paymasterInfo.mechanismId} ` +
        `deposit=${paymasterInfo.deposit} wei`,
    );
    const quota = await inspector.getQuota(d.policyId, d.accountAddress);
    console.log(`  quota       baseRemaining=${quota.baseRemaining} wei (userSpent=${quota.userSpent})`);
    const fooSelector = toFunctionSelector('foo()');
    const evaluation = await inspector.evaluateSponsorship({
      policyId: d.policyId,
      user: d.accountAddress,
      target: d.targetAddress,
      selector: fooSelector,
      maxGasLimit: 800_000n,
    });
    console.log(
      `  evaluate    eligible=${evaluation.eligible} ` +
        `worstCaseCost=${evaluation.worstCaseCost} wei ` +
        `(rejection=${evaluation.rejection ?? 'none'})`,
    );
    if (!evaluation.eligible) {
      throw new Error(`Example setup is not eligible: ${evaluation.rejectionMessage}`);
    }

    // 4. User side: build + sign the sponsored UserOp (no submission yet).
    const user = await GasPass.init({
      walletClient: d.userClient,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: provider,
      publicClient: d.publicClient,
      initCode: d.initCode,
      gasLimits: d.gasLimits,
      paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
      paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
    });
    const fromBlock = await d.publicClient.getBlockNumber();
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const { userOp, userOpHash } = await user.buildUserOp({
      to: d.targetAddress,
      data: fooCalldata,
    });
    console.log(`  userOp      ${userOpHash}`);
    console.log(
      `              callGasLimit=${userOp.callGasLimit} verificationGasLimit=${userOp.verificationGasLimit} ` +
        `preVerificationGas=${userOp.preVerificationGas}`,
    );

    // 5. Submit via direct handleOps (local stopgap — no bundler runs here).
    const bundleTx = await submitUserOpDirect(d, packUserOperation(userOp));
    console.log(`  bundle tx   ${bundleTx} (direct handleOps, NOT a bundler)`);

    // 6. Wait for inclusion via EntryPoint logs + SpendSettled settlement.
    const status = await waitForUserOperation(inspector, userOpHash, {
      fromBlock,
      timeoutMs: 60_000,
      pollIntervalMs: 500,
    });
    console.log(`  included    status=${status.status} success=${status.success}`);
    console.log(`              actualGasCost=${status.actualGasCost} wei (tx ${status.transactionHash})`);
    console.log(
      `              settlement=${status.settlementMode} streamPortion=${status.streamPortion} ` +
        `basePortion=${status.basePortion}`,
    );
    if (status.status !== 'included' || status.success !== true || !status.settlementFound) {
      throw new Error(
        `Sponsored call did not settle cleanly: status=${status.status} success=${status.success} ` +
          `settlementFound=${status.settlementFound} actualGasCost=${status.actualGasCost?.toString() ?? 'null'}.`,
      );
    }

    // 7. Prove the inner call executed + quota was debited.
    const targetValue = await d.publicClient.readContract({
      address: d.targetAddress,
      abi: targetAbi,
      functionName: 'value',
    });
    const quotaAfter = await inspector.getQuota(d.policyId, d.accountAddress);
    console.log(`  target      value()=${targetValue} (foo() executed exactly once)`);
    console.log(`  quota after userSpent=${quotaAfter.userSpent} wei`);
    console.log(
      `  note        settled ${quotaAfter.userSpent} wei < event ${status.actualGasCost} wei: ` +
        `postOp gas is charged to the paymaster but never recorded in the quota ledgers (see README).`,
    );
    if (targetValue !== 1n) throw new Error(`Expected target value 1, got ${targetValue}.`);
    if (quotaAfter.userSpent === 0n) throw new Error('Expected quota to be debited after settlement.');

    console.log('\nOK — sponsored call executed and settled locally.');
    console.log('NOT proven by this example: the bundler transport (eth_sendUserOperation) and');
    console.log('any Pharos Atlantic behaviour — both need a self-hosted bundler + the Phase 2 live test.');
  } finally {
    stopAnvil(anvil);
  }
}

main().catch((error: unknown) => {
  console.error('Example failed:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
