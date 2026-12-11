#!/usr/bin/env node
/**
 * gasless-dapp/demo.ts — the complete example DApp (Feature 2, Phase 8.5.78).
 *
 * Run from `sdk/`: `npm run example:gasless-dapp`
 * (or `npx tsx examples/gasless-dapp/demo.ts [--keep-anvil]`).
 *
 * The full workflow on a local anvil chain, against the REAL contracts:
 *
 *   Sponsor activates ONCE   →  Developer integrates ONCE  →  Eligible user
 *   performs REPEATED gasless transactions (3 × foo() here).
 *
 * 1. Deploy the base GasPass system locally (registry, EntryPoint,
 *    factory, target) + one BARE per-policy unit for this DApp.
 * 2. Sponsor activation (`activateSponsorshipOnce`, 'conservative'
 *    template): create policy → fee ceiling → defender derivation →
 *    allowlist → authorize → gated funding (2 ETH) → activate. The
 *    report prints the cost split: one-time activation gas fees vs
 *    the funded deposit (NOT a cost — the sponsor's funds) vs the
 *    per-transaction sponsored costs that follow.
 * 3. Developer integration (`GasPass.init` + `registerApplication`):
 *    validates the sponsorship is live and writes the binding to
 *    `web/config.json` for the browser UI (`web/index.html`).
 * 4. Eligibility discovery (`discoverEligiblePolicies`): the user is
 *    eligible under exactly the DApp's policy for foo().
 * 5. Three repeated sponsored calls through `requestSponsorship`
 *    (quota-aware: eligibility evaluated before anything is
 *    submitted). The local submit function pre-reserves the
 *    worst-case cost (the policy is mandatory-reservation), submits
 *    via a direct `handleOps` call (the documented local stopgap —
 *    no bundler runs locally; production uses `GasPass.execute()` and
 *    a self-hosted bundler), and marks the reservation validated.
 *    After each call the demo prints the settlement: what the sponsor
 *    was charged, what the user paid (zero), and the quota debited.
 *
 * WHAT THIS PROVES (on a local chain, against the real contracts):
 * - the one-time activation + reusable template + application
 *   registration flow works end to end;
 * - an eligible user can perform REPEATED gasless transactions under
 *   one activation, with the sponsor charged per transaction and the
 *   user charged nothing;
 * - the cost split is real: activation fees once, deposit as funding,
 *   per-tx settlement costs afterwards.
 *
 * WHAT IT DOES *NOT* PROVE: the bundler transport
 * (`eth_sendUserOperation`, mempool simulation) — no bundler runs
 * locally — and anything about Pharos Atlantic itself (anvil is chain
 * 31337; Pharos's charge-by-`gas_limit` economics do not apply here).
 *
 * Local development only: anvil's public test keys, no testnet, no
 * private keys, no deployment outside the local chain. Pass
 * `--keep-anvil` to leave anvil running afterwards for the browser UI
 * (`web/index.html` reads the `web/config.json` this demo writes).
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
} from '../../src/index.js';
import {
  deployBarePaymasterUnit,
  deployLocalSystem,
  LOCAL_RPC_URL,
  localChain,
  startAnvil,
  stopAnvil,
  submitUserOpDirect,
} from '../local-deploy.js';

const targetAbi = parseAbi([
  'function foo() returns (uint256)',
  'function value() view returns (uint256)',
]);
const FOO = toFunctionSelector('foo()');
const FEE_CEILING = 5_000_000_000n; // 5 gwei — the live deployment value.
const FUNDING = parseEther('2');

const here = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const keepAnvil = process.argv.includes('--keep-anvil');
  console.log('GasPass example DApp — one activation, repeated gasless calls (local anvil)');
  const anvil = await startAnvil();
  try {
    // 1. Base system + one bare per-policy unit for this DApp.
    const d = await deployLocalSystem(LOCAL_RPC_URL);
    const unit = await deployBarePaymasterUnit(d);
    console.log(`  registry    ${d.registryAddress}`);
    console.log(`  paymaster   ${unit.paymasterAddress} (this DApp's unit)`);
    console.log(`  target      ${d.targetAddress} (MockTarget.foo)`);
    console.log(`  account     ${d.accountAddress} (user smart account)`);

    // 2. SPONSOR ACTIVATES ONCE.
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
      feeCeiling: FEE_CEILING,
      fundingAmount: FUNDING,
      users: [d.accountAddress],
    });
    console.log(`\n[1] Sponsor activated once — policy ${activation.policyId}`);
    for (const step of activation.steps) {
      console.log(`      [${step.status}] ${step.name}: ${step.note}`);
    }
    console.log('    Cost split (wei):');
    console.log(`      one-time activation gas fees: ${activation.activationGasFeesWei}`);
    console.log(`      funded deposit (NOT a cost):  ${activation.fundedDepositWei}`);
    console.log(`      EntryPoint deposit after:     ${activation.depositAfterWei}`);

    // 3. DEVELOPER INTEGRATES ONCE.
    const provider = {
      bundlerUrl: 'http://127.0.0.1:3000',
      registryAddress: d.registryAddress,
      paymasterAddress: unit.paymasterAddress,
      entryPointAddress: d.entryPointAddress,
      rpcUrl: d.rpcUrl,
      chainId: d.chainId,
    };
    const user = await GasPass.init({
      walletClient: d.userClient,
      policyId: activation.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: provider,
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
      description: 'Example DApp: one activation, repeated gasless calls.',
      policyId: activation.policyId,
      accountAddress: d.accountAddress,
    });
    console.log(`\n[2] Developer integrated once — registered '${registration.appName}'`);
    const configPath = join(here, 'web', 'config.json');
    writeFileSync(
      configPath,
      JSON.stringify(
        {
          rpcUrl: d.rpcUrl,
          chainId: d.chainId,
          registryAddress: d.registryAddress,
          paymasterAddress: unit.paymasterAddress,
          entryPointAddress: d.entryPointAddress,
          policyId: activation.policyId,
          accountAddress: d.accountAddress,
          targetAddress: d.targetAddress,
          appName: registration.appName,
        },
        null,
        2,
      ),
    );
    console.log(`      binding written to web/config.json (for web/index.html)`);

    // 4. ELIGIBILITY DISCOVERY: exactly this policy sponsors foo() for this user.
    const eligible = await discoverEligiblePolicies(inspector, {
      user: d.accountAddress,
      target: d.targetAddress,
      selector: FOO,
      maxGasLimit: 800_000n,
    });
    console.log(`\n[3] Eligibility discovery: ${eligible.length} eligible polic(ies) for foo()`);
    if (eligible.length !== 1 || eligible[0]?.policyId !== activation.policyId) {
      throw new Error('Expected exactly the DApp policy to be eligible for foo().');
    }
    console.log(
      `      worst-case cost ${eligible[0].evaluation.worstCaseCost} wei ` +
        `(policy maxSpendPerTx ${(await inspector.getPolicy(activation.policyId)).maxSpendPerTx} wei)`,
    );

    // 5. REPEATED GASLESS TRANSACTIONS (3 × foo()).
    //    Local submit: pre-reserve (mandatory-reservation policy) →
    //    direct handleOps (no bundler runs locally) → verify the
    //    reservation settled in postOp. Production uses
    //    `GasPass.execute()` + a self-hosted bundler instead.
    //    HONEST COST NOTE: the sponsored UserOps cost the user's SMART
    //    ACCOUNT zero gas — but the three reserve() transactions are
    //    regular EOA transactions paid by the RESERVER (here the user
    //    EOA, because the local fixture grants it the reserver role;
    //    in production the sponsor/operator holds that role, so the
    //    user pays nothing at all).
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const quotaBefore = await inspector.getQuota(activation.policyId, d.accountAddress);
    console.log(`\n[4] Repeated gasless calls (user's smart account pays 0 gas each time)`);
    console.log(`      userSpent before: ${quotaBefore.userSpent} wei`);
    for (let i = 1; i <= 3; i++) {
      const fromBlock = await d.publicClient.getBlockNumber();
      const quotaBeforeCall = await inspector.getQuota(activation.policyId, d.accountAddress);
      const { evaluation, result } = await requestSponsorship({
        inspector,
        gasPass: user,
        call: { to: d.targetAddress, data: fooCalldata },
        target: d.targetAddress,
        selector: FOO,
        maxGasLimit: 800_000n,
        submit: async (call) => {
          const { userOp, userOpHash } = await user.buildUserOp(call);
          // BundlerUserOperation carries hex gas values; the
          // worst-case cost needs bigints.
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
          // NO markValidated here: that call belongs to the bundler
          // path, where it runs after the bundler ACCEPTS the op
          // (mempool) and BEFORE inclusion. Direct handleOps has no
          // acceptance stage — submission IS inclusion, so the
          // paymaster's postOp already settles the reservation while
          // the bundle tx mines, and markValidated would refuse it
          // (needs Pending). Instead, verify below that postOp did
          // settle the reservation (status Settled).
          const status = await waitForUserOperation(inspector, userOpHash, {
            fromBlock,
            timeoutMs: 60_000,
            pollIntervalMs: 500,
          });
          if (status.status !== 'included' || status.success !== true || !status.settlementFound) {
            throw new Error(
              `Sponsored call ${i} did not settle cleanly: status=${status.status} success=${status.success} settlementFound=${status.settlementFound}.`,
            );
          }
          const settled = await reservationClient.getReservation(userOpHash);
          if (settled === null || settled.status !== ReservationStatus.Settled) {
            throw new Error(
              `Sponsored call ${i} settled on-chain but its reservation is not Settled (status=${settled?.status ?? 'missing'}).`,
            );
          }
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
      void evaluation;
      const quotaAfterCall = await inspector.getQuota(activation.policyId, d.accountAddress);
      console.log(
        `      call ${i}: userOp ${result.userOpHash.slice(0, 18)}… ` +
          `sponsor charged (actualGasCost) ${result.receipt.actualGasCost} wei ` +
          `| quota debited ${quotaAfterCall.userSpent - quotaBeforeCall.userSpent} wei ` +
          `| smart account paid 0 gas`,
      );
    }
    const quotaAfter = await inspector.getQuota(activation.policyId, d.accountAddress);
    const targetValue = await d.publicClient.readContract({
      address: d.targetAddress,
      abi: targetAbi,
      functionName: 'value',
    });
    console.log(`\n[5] Result`);
    console.log(`      target value()=${targetValue} (foo() executed exactly 3 times)`);
    console.log(`      total sponsored cost (quota debited): ${quotaAfter.userSpent - quotaBefore.userSpent} wei`);
    console.log(`      activation gas fees (once): ${activation.activationGasFeesWei} wei`);
    console.log(`      deposit still backing sponsorship: ${(await inspector.getPaymasterInfo()).deposit} wei`);
    console.log(
      `      note: the quota debited is the SETTLED cost (actualGasCost + postOp reserve, Finding 1); ` +
        `postOp gas itself is charged to the paymaster deposit but never recorded in the quota ledgers (see sdk/README.md).`,
    );
    if (targetValue !== 3n) throw new Error(`Expected target value 3, got ${targetValue}.`);
    if (quotaAfter.userSpent === 0n) throw new Error('Expected quota to be debited.');

    console.log('\nOK — one activation, three repeated gasless calls, the user\'s smart account paid zero gas.');
    console.log('Note: the three reserve() transactions were paid by the reserver (the user EOA in this fixture);');
    console.log('in production the sponsor/operator holds the reserver role, so the user pays nothing at all.');
    if (keepAnvil) {
      console.log('Anvil left running (--keep-anvil). Open sdk/examples/gasless-dapp/web/index.html to try the browser UI.');
      console.log(`Anvil RPC: ${LOCAL_RPC_URL} (chain ${d.chainId}). Press Ctrl-C to stop it.`);
      await new Promise(() => undefined);
    }
  } finally {
    if (!keepAnvil) stopAnvil(anvil);
  }
}

main().catch((error: unknown) => {
  console.error('Example DApp failed:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
