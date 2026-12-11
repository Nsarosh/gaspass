/**
 * activation.test.ts — Feature 2 (Phase 8.5.78): one-time sponsor
 * activation, policy templates, eligibility discovery, quota-aware
 * requests, application registration.
 *
 * Runs against the REAL contracts on a local anvil chain (same
 * fixture as the rest of the suite: `deployLocalSystem` +
 * `deployBarePaymasterUnit`). No mocks stand in for any GasPass
 * contract. The activation test uses a BARE per-policy unit (no
 * policy, no funding) so `activateSponsorshipOnce` performs every
 * step itself — create → fee ceiling → defender derivation →
 * allowlist → authorize → fund → activate — exactly as the
 * production deployment procedure does.
 */
import { describe, expect, it } from 'vitest';
import { encodeFunctionData, parseAbi, parseEther, toFunctionSelector } from 'viem';
import {
  GasPass,
  GasPassInspector,
  POLICY_TEMPLATES,
  activateSponsorshipOnce,
  applicationRegistrationToJson,
  buildPolicyFromTemplate,
  discoverEligiblePolicies,
  listPolicyIds,
  parseApplicationRegistration,
  registerApplication,
  requestSponsorship,
} from '../src/index.js';
import { gasPassRegistryAbi } from '../src/abis.generated.js';
import {
  deployBarePaymasterUnit,
  deployLocalSystem,
  deployerAccount,
  LOCAL_CHAIN_ID,
  LOCAL_RPC_URL,
  localChain,
} from '../examples/local-deploy.js';

const targetAbi = parseAbi([
  'function foo() returns (uint256)',
  'function bar(uint256 x) returns (uint256)',
]);
const FOO = toFunctionSelector('foo()');
const BAR = toFunctionSelector('bar(uint256)');
const FEE_CEILING = 5_000_000_000n; // 5 gwei — the live deployment value.

function providerFor(d: Awaited<ReturnType<typeof deployLocalSystem>>, paymaster: `0x${string}`) {
  return {
    bundlerUrl: 'http://127.0.0.1:3000',
    registryAddress: d.registryAddress,
    paymasterAddress: paymaster,
    entryPointAddress: d.entryPointAddress,
    rpcUrl: d.rpcUrl,
    chainId: d.chainId,
  };
}

describe('policy templates', () => {
  it('all three built-in templates build a valid createPolicy input', () => {
    for (const name of Object.keys(POLICY_TEMPLATES) as Array<keyof typeof POLICY_TEMPLATES>) {
      const input = buildPolicyFromTemplate(name, {
        sponsor: '0x1111111111111111111111111111111111111111',
        paymaster: '0x2222222222222222222222222222222222222222',
        allowedTargets: ['0x3333333333333333333333333333333333333333'],
        allowedSelectors: [FOO],
      });
      expect(input.policyId).toBe(`0x${'00'.repeat(32)}`);
      expect(input.status).toBe(0);
      expect(input.maxGasPerTx).toBeGreaterThan(0n);
      expect(input.sponsor).toBe('0x1111111111111111111111111111111111111111');
    }
  });

  it('template overrides apply and a component cap above maxGasPerTx is rejected', () => {
    const input = buildPolicyFromTemplate('conservative', {
      sponsor: '0x1111111111111111111111111111111111111111',
      paymaster: '0x2222222222222222222222222222222222222222',
      allowedTargets: [],
      allowedSelectors: [],
      overrides: { sponsorBudget: parseEther('5') },
    });
    expect(input.sponsorBudget).toBe(parseEther('5'));
    expect(input.requiresReservation).toBe(true);
    expect(() =>
      buildPolicyFromTemplate('demo', {
        sponsor: '0x1111111111111111111111111111111111111111',
        paymaster: '0x2222222222222222222222222222222222222222',
        allowedTargets: [],
        allowedSelectors: [],
        overrides: { maxCallGasLimit: 2_000_000n },
      }),
    ).toThrow(/exceeds maxGasPerTx/);
  });

  it('unknown template name and malformed selector are rejected', () => {
    expect(() =>
      buildPolicyFromTemplate('nope' as never, {
        sponsor: '0x1111111111111111111111111111111111111111',
        paymaster: '0x2222222222222222222222222222222222222222',
        allowedTargets: [],
        allowedSelectors: [],
      }),
    ).toThrow(/Unknown policy template/);
    expect(() =>
      buildPolicyFromTemplate('demo', {
        sponsor: '0x1111111111111111111111111111111111111111',
        paymaster: '0x2222222222222222222222222222222222222222',
        allowedTargets: [],
        allowedSelectors: ['0x1234' as never],
      }),
    ).toThrow(/not a 4-byte selector/);
  });
});

describe('policy enumeration + eligibility discovery', () => {
  it('listPolicyIds enumerates exactly the created policies, in nonce order', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
    const ids = await listPolicyIds(d.publicClient, d.registryAddress);
    expect(ids).toHaveLength(1);
    expect(ids[0]).toBe(d.policyId);
    // A second policy on a second unit enumerates second. Funded
    // activation needs the 'conservative' template: the funding gate
    // (FG-8) requires a mandatory-reservation policy, which the
    // 'demo' template deliberately does not set.
    const unit = await deployBarePaymasterUnit(d);
    const report = await activateSponsorshipOnce({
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
        allowedSelectors: [FOO, BAR],
      },
      feeCeiling: FEE_CEILING,
      fundingAmount: parseEther('2'),
      users: [d.accountAddress],
    });
    expect(report.policyId).toBe(unit.previewPolicyId);
    const ids2 = await listPolicyIds(d.publicClient, d.registryAddress);
    expect(ids2).toHaveLength(2);
    expect(ids2[0]).toBe(d.policyId);
    expect(ids2[1]).toBe(unit.previewPolicyId);
  });

  it('discoverEligiblePolicies finds the local policy for an allowlisted call and none for a foreign target', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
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
    const found = await discoverEligiblePolicies(inspector, {
      user: d.accountAddress,
      target: d.targetAddress,
      selector: FOO,
      maxGasLimit: 800_000n,
    });
    expect(found).toHaveLength(1);
    expect(found[0]?.policyId).toBe(d.policyId);
    expect(found[0]?.evaluation.eligible).toBe(true);
    const none = await discoverEligiblePolicies(inspector, {
      user: d.accountAddress,
      target: '0x4444444444444444444444444444444444444444',
      selector: FOO,
      maxGasLimit: 800_000n,
    });
    expect(none).toHaveLength(0);
  });
});

describe('activateSponsorshipOnce on a bare unit', () => {
  it('performs every step once, funds the deposit, and is idempotent on re-run', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
    const unit = await deployBarePaymasterUnit(d);
    const activation = {
      publicClient: d.publicClient,
      walletClient: d.deployerClient,
      chain: localChain,
      registryAddress: d.registryAddress,
      paymasterAddress: unit.paymasterAddress,
      // Funded activation needs the 'conservative' template: the
      // funding gate (FG-8) requires a mandatory-reservation policy.
      template: 'conservative' as const,
      policyBindings: {
        sponsor: d.sponsorAddress,
        paymaster: unit.paymasterAddress,
        allowedTargets: [d.targetAddress],
        allowedSelectors: [FOO, BAR],
      },
      feeCeiling: FEE_CEILING,
      fundingAmount: parseEther('2'),
      users: [d.accountAddress],
    };
    const report = await activateSponsorshipOnce(activation);

    // The created policy is the unit's previewed next ID (defender binding).
    expect(report.policyId).toBe(unit.previewPolicyId);
    expect(report.complete).toBe(true);
    expect(report.depositAfterWei).toBe(parseEther('2'));
    expect(report.fundedDepositWei).toBe(parseEther('2'));
    // One-time activation gas fees are real but small on anvil; the
    // deposit is NOT a cost — it is the sponsor's funds in the EntryPoint.
    expect(report.activationGasFeesWei).toBeGreaterThan(0n);
    expect(report.activationGasFeesWei).toBeLessThan(parseEther('0.01'));
    const executed = report.steps.filter((s) => s.status === 'executed');
    expect(executed.map((s) => s.name)).toContain('create-policy');
    expect(executed.map((s) => s.name)).toContain('set-fee-ceiling');
    expect(executed.map((s) => s.name)).toContain('allowlist-policy');
    expect(executed.map((s) => s.name)).toContain('authorize-users');
    expect(executed.map((s) => s.name)).toContain('fund-deposit');
    expect(executed.map((s) => s.name)).toContain('activate-policy');
    expect(executed.filter((s) => s.name === 'configure-defender').length).toBeGreaterThanOrEqual(1);

    // On-chain state after activation: ACTIVE, allowlisted, authorized, funded.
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
    const inspected = await inspector.inspectPolicy(report.policyId);
    expect(inspected.active).toBe(true);
    expect(inspected.policy.maxGasPerTx).toBe(
      POLICY_TEMPLATES.conservative.caps.maxGasPerTx,
    );
    expect(inspected.policy.requiresReservation).toBe(true);
    expect(await inspector.isAuthorized(report.policyId, d.accountAddress)).toBe(true);
    const paymasterInfo = await inspector.getPaymasterInfo();
    expect(paymasterInfo.live).toBe(true);
    expect(paymasterInfo.deposit).toBe(parseEther('2'));

    // Re-run: every step is skipped, nothing is spent, nothing moves.
    const rerun = await activateSponsorshipOnce({
      ...activation,
      policyId: report.policyId,
    });
    expect(rerun.complete).toBe(true);
    expect(rerun.policyId).toBe(report.policyId);
    expect(rerun.activationGasFeesWei).toBe(0n);
    expect(rerun.fundedDepositWei).toBe(0n);
    expect(rerun.depositAfterWei).toBe(parseEther('2'));
    expect(rerun.steps.every((s) => s.status !== 'executed')).toBe(true);
  });

  it('refuses to fund when no fee ceiling is given and the current ceiling is 0', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
    const unit = await deployBarePaymasterUnit(d);
    await expect(
      activateSponsorshipOnce({
        publicClient: d.publicClient,
        walletClient: d.deployerClient,
        chain: localChain,
        registryAddress: d.registryAddress,
        paymasterAddress: unit.paymasterAddress,
        template: 'demo',
        policyBindings: {
          sponsor: d.sponsorAddress,
          paymaster: unit.paymasterAddress,
          allowedTargets: [d.targetAddress],
          allowedSelectors: [FOO],
        },
        fundingAmount: parseEther('2'),
        users: [d.accountAddress],
      }),
    ).rejects.toThrow(/fee ceiling is 0/);
  });

  it('refuses to fund a non-mandatory-reservation policy (FG-8) with a clear error', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
    const unit = await deployBarePaymasterUnit(d);
    await expect(
      activateSponsorshipOnce({
        publicClient: d.publicClient,
        walletClient: d.deployerClient,
        chain: localChain,
        registryAddress: d.registryAddress,
        paymasterAddress: unit.paymasterAddress,
        template: 'demo',
        policyBindings: {
          sponsor: d.sponsorAddress,
          paymaster: unit.paymasterAddress,
          allowedTargets: [d.targetAddress],
          allowedSelectors: [FOO],
        },
        feeCeiling: FEE_CEILING,
        fundingAmount: parseEther('2'),
        users: [d.accountAddress],
      }),
    ).rejects.toThrow(/FG-8.*requiresReservation/);
  });

  it('activates without funding when no fundingAmount is given (unfunded policy)', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
    const unit = await deployBarePaymasterUnit(d);
    const report = await activateSponsorshipOnce({
      publicClient: d.publicClient,
      walletClient: d.deployerClient,
      chain: localChain,
      registryAddress: d.registryAddress,
      paymasterAddress: unit.paymasterAddress,
      template: 'demo',
      policyBindings: {
        sponsor: d.sponsorAddress,
        paymaster: unit.paymasterAddress,
        allowedTargets: [d.targetAddress],
        allowedSelectors: [FOO],
      },
      users: [d.accountAddress],
    });
    expect(report.complete).toBe(true);
    expect(report.depositAfterWei).toBe(0n);
    expect(report.fundedDepositWei).toBe(0n);
    expect(report.steps.find((s) => s.name === 'fund-deposit')?.status).toBe(
      'skipped-not-requested',
    );
  });
});

describe('requestSponsorship (quota-aware)', () => {
  it('submits only when eligible, and refuses without submitting when ineligible', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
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
    const gasPass = await GasPass.init({
      walletClient: d.userClient,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: providerFor(d, d.paymasterAddress),
      publicClient: d.publicClient,
      initCode: d.initCode,
      gasLimits: d.gasLimits,
      paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
      paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
    });
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    let submitCalls = 0;
    const fakeSubmit = async () => {
      submitCalls += 1;
      return { marker: 'submitted' } as unknown as Awaited<
        ReturnType<typeof gasPass.execute>
      >;
    };
    const ok = await requestSponsorship({
      inspector,
      gasPass,
      call: { to: d.targetAddress, data: fooCalldata },
      target: d.targetAddress,
      selector: FOO,
      maxGasLimit: 800_000n,
      submit: fakeSubmit,
    });
    expect(ok.submitted).toBe(true);
    expect(ok.evaluation.eligible).toBe(true);
    expect(submitCalls).toBe(1);

    // Foreign target: ineligible, submit never called, typed rejection carried.
    await expect(
      requestSponsorship({
        inspector,
        gasPass,
        call: { to: '0x4444444444444444444444444444444444444444', data: fooCalldata },
        target: '0x4444444444444444444444444444444444444444',
        selector: FOO,
        maxGasLimit: 800_000n,
        submit: fakeSubmit,
      }),
    ).rejects.toMatchObject({ code: 'TARGET_NOT_ALLOWED' });
    expect(submitCalls).toBe(1);

    // Gas bound exceeded: ineligible, submit never called.
    await expect(
      requestSponsorship({
        inspector,
        gasPass,
        call: { to: d.targetAddress, data: fooCalldata },
        target: d.targetAddress,
        selector: FOO,
        maxGasLimit: 10_000_000n,
        submit: fakeSubmit,
      }),
    ).rejects.toMatchObject({ code: 'GAS_BOUND_EXCEEDED' });
    expect(submitCalls).toBe(1);
  });
});

describe('registerApplication', () => {
  it('registers against a live sponsorship and round-trips through JSON', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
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
    const registration = await registerApplication({
      inspector,
      appName: 'Gasless Demo DApp',
      description: 'Example DApp for the integration guide.',
      policyId: d.policyId,
      accountAddress: d.accountAddress,
    });
    expect(registration.appName).toBe('Gasless Demo DApp');
    expect(registration.chainId).toBe(LOCAL_CHAIN_ID);
    expect(registration.policyId).toBe(d.policyId);
    expect(registration.sponsor.toLowerCase()).toBe(d.sponsorAddress.toLowerCase());
    // NOTE: viem returns checksummed addresses from struct reads but
    // lowercase addresses from deploy receipts — compare case-insensitively.
    expect(
      registration.allowedTargets.map((t) => t.toLowerCase()),
    ).toContain(d.targetAddress.toLowerCase());
    expect(registration.allowedSelectors).toContain(FOO);
    const roundTripped = parseApplicationRegistration(
      applicationRegistrationToJson(registration),
    );
    expect(roundTripped).toEqual(registration);
  });

  it('refuses a tampered registration and a non-active policy', async () => {
    const d = await deployLocalSystem(LOCAL_RPC_URL);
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
    const registration = await registerApplication({
      inspector,
      appName: 'Gasless Demo DApp',
      policyId: d.policyId,
      accountAddress: d.accountAddress,
    });
    const tampered = {
      ...registration,
      paymasterAddress: '0x9999999999999999999999999999999999999999',
    };
    // A tampered paymaster is still well-formed JSON, so parsing
    // accepts it — the parse step validates SHAPE, not liveness.
    // (Liveness is checked at registration time, not at load time.)
    expect(parseApplicationRegistration(JSON.stringify(tampered)).paymasterAddress).toBe(
      '0x9999999999999999999999999999999999999999',
    );
    expect(() =>
      parseApplicationRegistration(JSON.stringify({ ...registration, chainId: 'x' })),
    ).toThrow(/chainId/);
    expect(() =>
      parseApplicationRegistration(JSON.stringify({ ...registration, policyId: '0x1234' })),
    ).toThrow(/policyId/);
    expect(() => parseApplicationRegistration('not json')).toThrow(/not valid JSON/);

    // DRAFT policy: create one directly (no activation) and refuse it.
    const unit = await deployBarePaymasterUnit(d);
    const input = buildPolicyFromTemplate('demo', {
      sponsor: d.sponsorAddress,
      paymaster: unit.paymasterAddress,
      allowedTargets: [d.targetAddress],
      allowedSelectors: [FOO],
    });
    const hash = await d.deployerClient.writeContract({
      address: d.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'createPolicy',
      args: [input],
      account: deployerAccount,
      chain: localChain,
    });
    await d.publicClient.waitForTransactionReceipt({ hash });
    await expect(
      registerApplication({
        inspector,
        appName: 'Too Early',
        policyId: unit.previewPolicyId,
        accountAddress: d.accountAddress,
      }),
    ).rejects.toThrow(/not ACTIVE/);
  });
});
