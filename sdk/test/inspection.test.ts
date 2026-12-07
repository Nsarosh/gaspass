/**
 * inspection.test.ts — GasPassInspector against a local anvil fork with
 * the REAL contracts (registry, paymaster, stream controller, NFT,
 * defender, canonical EntryPoint v0.7.0). No mocks as compatibility
 * evidence: every read below hits deployed bytecode.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { parseEther, toFunctionSelector, type Hex } from 'viem';
import {
  GasPassErrorCode,
  GasPassInspector,
  PolicyInactiveError,
  UNLIMITED,
  getSpendSettlement,
  isUnlimitedValue,
  waitForUserOperation,
} from '../src/index.js';
import {
  LOCAL_RPC_URL,
  deployLocalSystem,
  type LocalDeployment,
} from '../examples/local-deploy.js';

const UNKNOWN_POLICY = `0x${'99'.repeat(32)}` as Hex;
const UNKNOWN_USER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' as const; // anvil account #2, never authorized

let d: LocalDeployment;
let inspector: GasPassInspector;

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
}, 180_000);

describe('deployment verification', () => {
  it('verifyDeployment finds code at every configured address on the local chain', async () => {
    const v = await inspector.verifyDeployment();
    expect(v.chainId).toBe(31337);
    expect(v.chainMatches).toBe(true);
    expect(v.registry).toBe(true);
    expect(v.paymaster).toBe(true);
    expect(v.streamController).toBe(true);
    expect(v.defender).toBe(true);
    expect(v.entryPoint).toBe(true);
  });

  it('rejects a config without a registry address', () => {
    expect(
      () =>
        new GasPassInspector(
          { registryAddress: undefined as never, rpcUrl: d.rpcUrl, chainId: d.chainId },
          d.publicClient,
        ),
    ).toThrow();
  });
});

describe('policy reads', () => {
  it('getPolicy returns the deployed policy verbatim', async () => {
    const policy = await inspector.getPolicy(d.policyId);
    expect(policy.policyId).toBe(d.policyId);
    expect(policy.sponsor.toLowerCase()).toBe(d.sponsorAddress.toLowerCase());
    expect(policy.paymaster.toLowerCase()).toBe(d.paymasterAddress.toLowerCase());
    expect(policy.entitlementTokenId).toBe(0n);
    expect(policy.maxGasPerTx).toBe(1_000_000n);
    expect(policy.maxCallGasLimit).toBe(300_000n);
    expect(policy.maxVerificationGasLimit).toBe(500_000n);
    expect(policy.maxPreVerificationGas).toBe(100_000n);
    expect(policy.maxSpendPerTx).toBe(parseEther('1'));
    expect(policy.perUserCap).toBe(parseEther('10'));
    expect(policy.sponsorBudget).toBe(parseEther('100'));
    expect(policy.allowedTargets).toHaveLength(1);
    expect(policy.allowedTargets[0]?.toLowerCase()).toBe(d.targetAddress.toLowerCase());
    expect(policy.status).toBe('ACTIVE');
  });

  it('inspectPolicy derives active/expired/effective caps', async () => {
    const inspected = await inspector.inspectPolicy(d.policyId);
    expect(inspected.exists).toBe(true);
    expect(inspected.active).toBe(true);
    expect(inspected.expired).toBe(false);
    expect(inspected.effectiveMaxCallGasLimit).toBe(300_000n);
    expect(inspected.effectiveMaxVerificationGasLimit).toBe(500_000n);
    expect(inspected.effectiveMaxPreVerificationGas).toBe(100_000n);
  });

  it('policyExists / isPolicyActive agree; unknown policy throws POLICY_NOT_FOUND', async () => {
    expect(await inspector.policyExists(d.policyId)).toBe(true);
    expect(await inspector.policyExists(UNKNOWN_POLICY)).toBe(false);
    expect(await inspector.isPolicyActive(d.policyId)).toBe(true);
    await expect(inspector.getPolicy(UNKNOWN_POLICY)).rejects.toThrow(PolicyInactiveError);
    try {
      await inspector.getPolicy(UNKNOWN_POLICY);
      expect.unreachable();
    } catch (error) {
      expect((error as PolicyInactiveError).code).toBe(GasPassErrorCode.POLICY_NOT_FOUND);
    }
  });
});

describe('authorization / quota / entitlement', () => {
  it('getAuthorization + isAuthorized report the deploy-time authorization', async () => {
    const auth = await inspector.getAuthorization(d.policyId, d.accountAddress);
    expect(auth.granted).toBe(true);
    expect(auth.expiry).toBe(0n);
    expect(auth.expired).toBe(false);
    expect(await inspector.isAuthorized(d.policyId, d.accountAddress)).toBe(true);
    expect(await inspector.isAuthorized(d.policyId, UNKNOWN_USER)).toBe(false);
  });

  it('getQuota reports base quota, unlimited daily/window, no linked stream', async () => {
    const quota = await inspector.getQuota(d.policyId, d.accountAddress);
    expect(quota.baseRemaining).toBe(parseEther('10'));
    expect(quota.baseUnlimited).toBe(false);
    expect(quota.combinedRemaining).toBe(parseEther('10'));
    expect(quota.streamId).toBeNull();
    expect(quota.streamAccrued).toBe(0n);
    expect(quota.streamCancelled).toBe(false);
    // Phase 8.5 (8.5-LOW-2): no stream to read means no read
    // failure — the flag is false, not unknown.
    expect(quota.streamReadFailed).toBe(false);
    expect(quota.sponsorBudgetRemaining).toBe(parseEther('100'));
    expect(quota.sponsorBudgetUnlimited).toBe(false);
    expect(isUnlimitedValue(quota.dailySpendRemaining)).toBe(true);
    expect(quota.dailySpendRemaining).toBe(UNLIMITED);
    expect(isUnlimitedValue(quota.dailyTxRemaining)).toBe(true);
    expect(isUnlimitedValue(quota.windowTxRemaining)).toBe(true);
    expect(quota.userSpent).toBe(0n);
    expect(quota.policySpent).toBe(0n);
    expect(await inspector.getLinkedStream(d.policyId, d.accountAddress)).toBeNull();
    expect(await inspector.getStreamWiringStatus(d.policyId, d.accountAddress)).toBe('ok');
  });

  it('getEntitlement: no token required → valid', async () => {
    const ent = await inspector.getEntitlement(d.policyId, d.accountAddress);
    expect(ent.required).toBe(false);
    expect(ent.tokenId).toBe(0n);
    expect(ent.valid).toBe(true);
    expect(ent.authorized).toBe(true);
  });
});

describe('paymaster / defender / EntryPoint', () => {
  it('getPaymasterInfo reports a live paymaster with a 10 ETH deposit', async () => {
    const info = await inspector.getPaymasterInfo();
    expect(info.address.toLowerCase()).toBe(d.paymasterAddress.toLowerCase());
    expect(info.mechanismId).toBe('erc4337-paymaster-v0.7');
    expect(info.live).toBe(true);
    expect(info.paused).toBe(false);
    expect(info.deposit).toBe(parseEther('10'));
    expect(info.validityWindow).toBe(900n);
    expect(info.entryPoint.toLowerCase()).toBe(d.entryPointAddress.toLowerCase());
    expect(await inspector.isSponsorshipLive()).toBe(true);
    expect(await inspector.getPaymasterDeposit()).toBe(parseEther('10'));
    expect(await inspector.getEntryPointBalance(d.paymasterAddress)).toBe(parseEther('10'));
  });

  it('getDefenderStatus reports a halted=false defender; total spent is 0', async () => {
    const status = await inspector.getDefenderStatus();
    expect(status).not.toBeNull();
    expect(status?.halted).toBe(false);
    expect(status?.paused).toBe(false);
    expect(status?.circuitBreakerTripped).toBe(false);
    expect(status?.totalSpent).toBe(0n);
    expect(await inspector.getTotalSpent()).toBe(0n);
  });
});

describe('evaluateSponsorship', () => {
  const fooSelector = toFunctionSelector('foo()');

  it('eligible for the allowlisted foo() call within the gas bound', async () => {
    const ev = await inspector.evaluateSponsorship({
      policyId: d.policyId,
      user: d.accountAddress,
      target: d.targetAddress,
      selector: fooSelector,
      maxGasLimit: 800_000n,
    });
    expect(ev.eligible).toBe(true);
    expect(ev.rejection).toBeNull();
    expect(ev.rejectionMessage).toBeNull();
    expect(ev.maxGasLimitAllowed).toBe(1_000_000n);
    // Advisory-only legacy output (Phase 8.3, step d): evaluateSponsorship
    // returns 32-byte abi.encode(policyId) with NO validUntil anchor.
    // That is by design — it is never fed into a UserOp build path
    // (the build path uses encodePaymasterData, 64 bytes). Do NOT
    // "fix" this assertion to 64 bytes.
    expect(ev.paymasterData).toBe(d.policyId);
    expect(ev.worstCaseCost).toBeGreaterThan(0n);
    expect(ev.checks).toMatchObject({
      paymasterLive: true,
      policyActive: true,
      authorized: true,
      entitlementValid: true,
      allowlisted: true,
      withinGasBound: true,
      withinSpendBound: true,
      quotaSufficient: true,
      budgetSufficient: true,
      rateLimitOk: true,
      defenderOk: true,
      streamWiringOk: true,
    });
  });

  it('a protected target (the paymaster itself) is TARGET_NOT_ALLOWED', async () => {
    const ev = await inspector.evaluateSponsorship({
      policyId: d.policyId,
      user: d.accountAddress,
      target: d.paymasterAddress,
      selector: fooSelector,
      maxGasLimit: 800_000n,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.rejection).toBe(GasPassErrorCode.TARGET_NOT_ALLOWED);
  });

  it('a non-allowlisted target is TARGET_NOT_ALLOWED', async () => {
    const ev = await inspector.evaluateSponsorship({
      policyId: d.policyId,
      user: d.accountAddress,
      target: d.registryAddress,
      selector: fooSelector,
      maxGasLimit: 800_000n,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.rejection).toBe(GasPassErrorCode.TARGET_NOT_ALLOWED);
  });

  it('a gas limit above maxGasPerTx is GAS_BOUND_EXCEEDED', async () => {
    const ev = await inspector.evaluateSponsorship({
      policyId: d.policyId,
      user: d.accountAddress,
      target: d.targetAddress,
      selector: fooSelector,
      maxGasLimit: 2_000_000n,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.rejection).toBe(GasPassErrorCode.GAS_BOUND_EXCEEDED);
  });

  it('an unknown policy is POLICY_NOT_FOUND, not a throw', async () => {
    const ev = await inspector.evaluateSponsorship({
      policyId: UNKNOWN_POLICY,
      user: d.accountAddress,
      target: d.targetAddress,
      selector: fooSelector,
      maxGasLimit: 800_000n,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.rejection).toBe(GasPassErrorCode.POLICY_NOT_FOUND);
  });

  it('an unauthorized user is USER_NOT_AUTHORIZED', async () => {
    const ev = await inspector.evaluateSponsorship({
      policyId: d.policyId,
      user: UNKNOWN_USER,
      target: d.targetAddress,
      selector: fooSelector,
      maxGasLimit: 800_000n,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.rejection).toBe(GasPassErrorCode.USER_NOT_AUTHORIZED);
  });
});

describe('status helpers', () => {
  it('getSpendSettlement returns null before any UserOp is submitted', async () => {
    const randomHash = `0x${'77'.repeat(32)}` as Hex;
    await expect(getSpendSettlement(inspector, randomHash)).resolves.toBeNull();
  });

  it('waitForUserOperation times out (status "timeout") for an unknown hash', async () => {
    const randomHash = `0x${'77'.repeat(32)}` as Hex;
    const status = await waitForUserOperation(inspector, randomHash, {
      timeoutMs: 1500,
      pollIntervalMs: 100,
    });
    expect(status.status).toBe('timeout');
    expect(status.success).toBeNull();
  });
});
