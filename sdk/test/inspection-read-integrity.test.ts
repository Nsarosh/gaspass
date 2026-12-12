/**
 * inspection-read-integrity.test.ts — Round 24.
 *
 * GasPassInspector against a scripted (buggy/hostile) RPC client.
 * The real-contract behaviour is covered by inspection.test.ts;
 * this file pins the read-integrity rules: scalar shape checks,
 * struct creation invariants, identity matches, contradictory-read
 * refusal, and the paused-stream quota fix (R-23 D1 mirror: a
 * paused stream contributes 0 spendable quota, exactly like the
 * paymaster's `_availableQuota` — `accruedQuota` still returns the
 * checkpointed amount while paused, and counting it overstated
 * combined quota).
 */
import { describe, expect, it } from 'vitest';
import { toFunctionSelector, type Address, type Hex, type PublicClient } from 'viem';
import { GasPassInspector, UNLIMITED } from '../src/index.js';

const REGISTRY = '0x1111111111111111111111111111111111111111' as Address;
const PAYMASTER = '0x2222222222222222222222222222222222222222' as Address;
const STREAM_CONTROLLER = '0x3333333333333333333333333333333333333333' as Address;
const DEFENDER = '0x4444444444444444444444444444444444444444' as Address;
const ENTRY_POINT = '0x5555555555555555555555555555555555555555' as Address;
const SPONSOR = '0x6666666666666666666666666666666666666666' as Address;
const USER = '0x7777777777777777777777777777777777777777' as Address;
const TARGET = '0x8888888888888888888888888888888888888888' as Address;
const TOKEN = '0x9999999999999999999999999999999999999999' as Address;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const FOREIGN_POLICY_ID = `0x${'cd'.repeat(32)}` as Hex;
const STREAM_ID = `0x${'ef'.repeat(32)}` as Hex;
const ZERO_BYTES32 = `0x${'00'.repeat(32)}` as Hex;
const SELECTOR = toFunctionSelector('foo()');

function policyStruct(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    policyId: POLICY_ID,
    sponsor: SPONSOR,
    paymaster: PAYMASTER,
    entitlementTokenId: 0n,
    maxGasPerTx: 1_000_000n,
    maxCallGasLimit: 300_000n,
    maxVerificationGasLimit: 500_000n,
    maxPreVerificationGas: 100_000n,
    maxSpendPerTx: 10n ** 18n,
    perUserCap: 10n * 10n ** 18n,
    sponsorBudget: 100n * 10n ** 18n,
    txCountCap: 0n,
    dailyTxLimit: 0n,
    dailySpendLimit: 0n,
    windowSeconds: 0n,
    maxTxPerWindow: 0n,
    allowedTargets: [TARGET],
    allowedSelectors: [SELECTOR],
    expiry: 0n,
    status: 1, // ACTIVE
    requiresReservation: false,
    ...overrides,
  };
}

function streamStruct(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    policyId: POLICY_ID,
    user: USER,
    accrualRatePerSecond: 1000n,
    cap: 10n * 10n ** 18n,
    startTime: 1_700_000_000n,
    endTime: 1_800_000_000n,
    spent: 0n,
    paused: false,
    cancelled: false,
    pausedAt: 0n,
    totalPaused: 0n,
    ...overrides,
  };
}

type ReadMap = Record<string, unknown>;

function defaultReads(): ReadMap {
  return {
    policyExists: true,
    getPolicy: policyStruct(),
    isPolicyActive: true,
    getAuthorization: [true, 0n],
    getAuthorizationForCalls: [true, 0n],
    isAuthorized: true,
    getRemainingQuota: 5n * 10n ** 18n,
    getRemainingBudget: 100n * 10n ** 18n,
    getRemainingDailySpend: UNLIMITED,
    getRemainingDailyTx: UNLIMITED,
    getRemainingWindowTx: UNLIMITED,
    getUserSpent: 0n,
    getPolicySpent: 0n,
    getUserTxCount: 0n,
    getDailySpent: 0n,
    getDailyTxCount: 0n,
    getWindowTxCount: 0n,
    getTotalSpent: 0n,
    streamOf: ZERO_BYTES32,
    getStream: streamStruct(),
    accruedQuota: 0n,
    isStreamCancelled: false,
    authorizedSpenders: true,
    entitlementToken: TOKEN,
    checkEntitlement: true,
    balanceOf: 1n,
    tokenExpiry: 0n,
    mechanismId: 'erc4337-paymaster-v0.7',
    isLive: true,
    paused: false,
    getDeposit: 10n * 10n ** 18n,
    validityWindow: 900n,
    registry: REGISTRY,
    defender: DEFENDER,
    streamController: STREAM_CONTROLLER,
    entryPoint: ENTRY_POINT,
    isHalted: false,
    isPaused: false,
    isCircuitBreakerTripped: false,
    getCircuitBreakerReason: '',
    getCircuitBreakerTrippedAt: 0n,
    globalSpendCap: 0n,
    spendRateThreshold: 0n,
    spendRateWindow: 0n,
    maxAttemptsPerWindow: 0n,
    checkRateLimit: true,
    checkQuota: true,
    checkGlobalCaps: true,
    evaluateSponsorship: [true, 1_000_000n, POLICY_ID],
  };
}

function makeInspector(
  overrides: ReadMap = {},
  configOverrides: Record<string, unknown> = {},
  clientOverrides: Record<string, unknown> = {},
): GasPassInspector {
  const reads = { ...defaultReads(), ...overrides };
  const client = {
    readContract: async ({ functionName }: { functionName: string }) => {
      if (!(functionName in reads)) throw new Error(`unscripted read ${functionName}`);
      const value = reads[functionName];
      if (value instanceof Error) throw value;
      return value;
    },
    getBlock: async () => ({ timestamp: 1_750_000_000n }),
    getGasPrice: async () => 1_000_000_000n,
    getChainId: async () => 688689,
    request: async () => '0x6000',
    ...clientOverrides,
  };
  return new GasPassInspector(
    {
      registryAddress: REGISTRY,
      paymasterAddress: PAYMASTER,
      streamControllerAddress: STREAM_CONTROLLER,
      defenderAddress: DEFENDER,
      entryPointAddress: ENTRY_POINT,
      chainId: 688689,
      ...configOverrides,
    } as never,
    client as unknown as PublicClient,
  );
}

describe('paused-stream quota (R-23 D1 mirror)', () => {
  it('a paused stream contributes 0 to combined quota', async () => {
    const inspector = makeInspector({
      streamOf: STREAM_ID,
      getStream: streamStruct({ paused: true, pausedAt: 1_740_000_000n }),
      accruedQuota: 3n * 10n ** 18n,
    });
    const quota = await inspector.getQuota(POLICY_ID, USER);
    expect(quota.streamPaused).toBe(true);
    expect(quota.streamAccrued).toBe(0n);
    expect(quota.combinedRemaining).toBe(quota.baseRemaining);
  });

  it('a live stream still contributes its accrued quota', async () => {
    const inspector = makeInspector({
      streamOf: STREAM_ID,
      accruedQuota: 3n * 10n ** 18n,
    });
    const quota = await inspector.getQuota(POLICY_ID, USER);
    expect(quota.streamAccrued).toBe(3n * 10n ** 18n);
    expect(quota.combinedRemaining).toBe(quota.baseRemaining + 3n * 10n ** 18n);
  });

  it('a foreign linked stream is unknown (streamReadFailed), never counted', async () => {
    const inspector = makeInspector({
      streamOf: STREAM_ID,
      getStream: streamStruct({ policyId: FOREIGN_POLICY_ID }),
      accruedQuota: 3n * 10n ** 18n,
    });
    const quota = await inspector.getQuota(POLICY_ID, USER);
    expect(quota.streamReadFailed).toBe(true);
    expect(quota.streamAccrued).toBe(0n);
    expect(quota.combinedRemaining).toBe(quota.baseRemaining);
  });

  it('wiring status reports paused as its own state, not ok', async () => {
    const inspector = makeInspector({
      streamOf: STREAM_ID,
      getStream: streamStruct({ paused: true, pausedAt: 1_740_000_000n }),
    });
    expect(await inspector.getStreamWiringStatus(POLICY_ID, USER)).toBe('paused');
  });
});

describe('struct identity and creation invariants', () => {
  it('getPolicy refuses a foreign policy struct', async () => {
    const inspector = makeInspector({ getPolicy: policyStruct({ policyId: FOREIGN_POLICY_ID }) });
    await expect(inspector.getPolicy(POLICY_ID)).rejects.toThrow(/identity/);
  });

  it('getPolicy refuses negative / incoherent caps', async () => {
    await expect(
      makeInspector({ getPolicy: policyStruct({ maxGasPerTx: -1n }) }).getPolicy(POLICY_ID),
    ).rejects.toThrow(/uint256/);
    await expect(
      makeInspector({ getPolicy: policyStruct({ maxCallGasLimit: 2_000_000n }) }).getPolicy(POLICY_ID),
    ).rejects.toThrow(/component gas cap/);
    await expect(
      makeInspector({ getPolicy: policyStruct({ maxGasPerTx: 0n }) }).getPolicy(POLICY_ID),
    ).rejects.toThrow(/zero gas bound/);
  });

  it('getPolicy refuses allowlists the registry could never store', async () => {
    await expect(
      makeInspector({ getPolicy: policyStruct({ allowedTargets: [TARGET, TARGET] }) }).getPolicy(POLICY_ID),
    ).rejects.toThrow(/duplicate/);
    await expect(
      makeInspector({ getPolicy: policyStruct({ allowedSelectors: ['0x00000000'] }) }).getPolicy(POLICY_ID),
    ).rejects.toThrow(/selector/);
    await expect(
      makeInspector({
        getPolicy: policyStruct({
          allowedTargets: Array.from({ length: 65 }, (_, i) =>
            `0x${(i + 1).toString(16).padStart(40, '0')}`),
        }),
      }).getPolicy(POLICY_ID),
    ).rejects.toThrow(/at most 64/);
    await expect(
      makeInspector({ getPolicy: policyStruct({ sponsor: '0x0000000000000000000000000000000000000000' }) })
        .getPolicy(POLICY_ID),
    ).rejects.toThrow(/zero address/);
  });

  it('getStream refuses incoherent stream structs', async () => {
    await expect(
      makeInspector({ getStream: streamStruct({ spent: 20n * 10n ** 18n }) }).getStream(STREAM_ID),
    ).rejects.toThrow(/spent above cap/);
    await expect(
      makeInspector({ getStream: streamStruct({ paused: true }) }).getStream(STREAM_ID),
    ).rejects.toThrow(/pausedAt/);
    await expect(
      makeInspector({ getStream: streamStruct({ endTime: 1_700_000_000n }) }).getStream(STREAM_ID),
    ).rejects.toThrow(/time window/);
  });

  it('inspectStream refuses cancelled contradictions', async () => {
    await expect(
      makeInspector({
        getStream: streamStruct({ cancelled: true }),
        isStreamCancelled: true,
        accruedQuota: 5n,
      }).inspectStream(STREAM_ID),
    ).rejects.toThrow(/cancelled stream with non-zero/);
    await expect(
      makeInspector({ isStreamCancelled: true }).inspectStream(STREAM_ID),
    ).rejects.toThrow(/cancelled flag contradiction/);
    await expect(
      makeInspector({ accruedQuota: 20n * 10n ** 18n }).inspectStream(STREAM_ID),
    ).rejects.toThrow(/above stream cap/);
  });
});

describe('scalar read shape checks', () => {
  it('truthy non-booleans and negative uints are refused, never coerced', async () => {
    await expect(makeInspector({ policyExists: 'false' }).policyExists(POLICY_ID))
      .rejects.toThrow(/boolean/);
    await expect(makeInspector({ isAuthorized: 1 }).isAuthorized(POLICY_ID, USER))
      .rejects.toThrow(/boolean/);
    await expect(makeInspector({ getRemainingBudget: -5n }).getRemainingBudget(POLICY_ID))
      .rejects.toThrow(/uint256/);
    await expect(makeInspector({ getTotalSpent: '0' }).getTotalSpent())
      .rejects.toThrow(/uint256/);
    await expect(makeInspector({ getUserSpent: -1n }).getQuota(POLICY_ID, USER))
      .rejects.toThrow(/uint256/);
    await expect(makeInspector({ streamOf: '0x1234' }).getLinkedStream(POLICY_ID, USER))
      .rejects.toThrow(/bytes32/);
    await expect(
      makeInspector({ getAuthorization: [true, -1n] }).getAuthorization(POLICY_ID, USER),
    ).rejects.toThrow(/uint256/);
  });

  it('inspectPolicy refuses active-but-paused/expired contradictions', async () => {
    await expect(
      makeInspector({ getPolicy: policyStruct({ status: 2 }) }).inspectPolicy(POLICY_ID),
    ).rejects.toThrow(/isPolicyActive contradiction/);
    await expect(
      makeInspector({ getPolicy: policyStruct({ expiry: 1_700_000_000n }) }).inspectPolicy(POLICY_ID),
    ).rejects.toThrow(/isPolicyActive contradiction/);
  });
});

describe('paymaster / defender wiring identity', () => {
  it('getPaymasterInfo refuses foreign wiring and live contradictions', async () => {
    await expect(makeInspector({ registry: TARGET }).getPaymasterInfo())
      .rejects.toThrow(/registry identity/);
    await expect(makeInspector({ entryPoint: TARGET }).getPaymasterInfo())
      .rejects.toThrow(/entryPoint identity/);
    await expect(makeInspector({ defender: TARGET }).getPaymasterInfo())
      .rejects.toThrow(/defender identity/);
    await expect(makeInspector({ paused: true }).getPaymasterInfo())
      .rejects.toThrow(/isLive contradiction/);
    await expect(makeInspector({ getDeposit: 0n }).getPaymasterInfo())
      .rejects.toThrow(/isLive contradiction/);
  });

  it('getDefenderStatus refuses halted/trip contradictions', async () => {
    await expect(makeInspector({ isHalted: true }).getDefenderStatus())
      .rejects.toThrow(/halted contradiction/);
    await expect(
      makeInspector({ isHalted: true, isCircuitBreakerTripped: true }).getDefenderStatus(),
    ).rejects.toThrow(/no trippedAt/);
    await expect(
      makeInspector({ getCircuitBreakerReason: 'stale' }).getDefenderStatus(),
    ).rejects.toThrow(/not tripped but/);
  });

  it('getEntitlement refuses unwired-valid and configured-token mismatch', async () => {
    await expect(
      makeInspector({
        getPolicy: policyStruct({ entitlementTokenId: 7n }),
        entitlementToken: '0x0000000000000000000000000000000000000000',
      }).getEntitlement(POLICY_ID, USER),
    ).rejects.toThrow(/no entitlement token wired/);
    await expect(
      makeInspector({}, { entitlementTokenAddress: TARGET }).getEntitlement(POLICY_ID, USER),
    ).rejects.toThrow(/entitlementToken identity/);
  });
});

describe('evaluateSponsorship adapter integrity', () => {
  const args = { policyId: POLICY_ID, user: USER, target: TARGET, selector: SELECTOR, maxGasLimit: 800_000n };

  it('sane scripted evaluation is eligible (fixture control)', async () => {
    const ev = await makeInspector().evaluateSponsorship(args);
    expect(ev.eligible).toBe(true);
    expect(ev.paymasterData).toBe(POLICY_ID);
  });

  it('foreign adapter paymasterData is refused', async () => {
    await expect(
      makeInspector({ evaluateSponsorship: [true, 1_000_000n, FOREIGN_POLICY_ID] })
        .evaluateSponsorship(args),
    ).rejects.toThrow(/paymasterData identity/);
  });

  it('eligible verdict below the requested gas limit is refused', async () => {
    await expect(
      makeInspector({ evaluateSponsorship: [true, 500_000n, POLICY_ID] }).evaluateSponsorship(args),
    ).rejects.toThrow(/below the requested/);
  });

  it('a negative live gas price is refused, never priced', async () => {
    await expect(
      makeInspector({}, {}, { getGasPrice: async () => -1n }).evaluateSponsorship(args),
    ).rejects.toThrow(/uint256/);
  });
});

describe('constructor guards', () => {
  it('unknown config keys, polling typos and zero addresses are refused', () => {
    expect(() => makeInspector({}, { paymasterAdress: PAYMASTER })).toThrow(/unknown option/);
    expect(() => makeInspector({}, { polling: { interval: 1000 } })).toThrow(/unknown option/);
    expect(() =>
      makeInspector({}, { registryAddress: '0x0000000000000000000000000000000000000000' }),
    ).toThrow(/zero address/);
  });

  it('verifyDeployment refuses a garbage chain id', async () => {
    await expect(
      makeInspector({}, {}, { getChainId: async () => 0 }).verifyDeployment(),
    ).rejects.toThrow(/chainId/);
  });
});
