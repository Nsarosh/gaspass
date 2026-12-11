/**
 * demoAdapter.ts — the DEMO implementation of GasPassAdapter.
 *
 * Fixed, plausible-looking sample data for local UI development. It NEVER
 * touches the network: getConnection() reports "disconnected (demo)" and
 * getVerification() always reports unverified, so no screen can mistake
 * this data for live chain data.
 *
 * Every value below is invented for demonstration and is labeled DEMO by
 * the UI (badge + banner). Nothing here is a claim about any real
 * deployment. (A verified deployment DOES exist on Atlantic — commit
 * 91998ce, singleton + unit funded and live since 2026-12-10/11; see
 * Proof & Verification. These demo values are still invented sample
 * data, never chain reads.) Transaction rows, security
 * events, and the utilization series are likewise invented sample rows
 * for exercising the UI; they are not chain history.
 */
import {
  AdapterError,
  type Budget,
  type ConnectionState,
  type DefenderStatus,
  type Entitlement,
  type GasPassAdapter,
  type PagedList,
  type PaymasterInfo,
  type PolicyHistoryEvent,
  type PolicyInspection,
  type Quota,
  type ReservationRecord,
  type SecurityEvent,
  type SponsorIntelligence,
  type StreamInspection,
  type TransactionRecord,
  type TrustAlert,
  type TrustOverview,
  type TrustTarget,
  type UtilizationPoint,
  type VerificationState,
} from '../adapter';
import {
  computeBudgetUtilization,
  computeI1Status,
  isQuotaViolationCode,
  isRejectedAttempt,
  summarizeStreamStatus,
} from '../sponsorIntelligence';
import {
  DEMO_POLICY_ID,
  DEMO_STREAM_ID,
  DEMO_USER,
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_ATLANTIC_RPC_URL,
} from '../config';
import type { Address, Hex } from 'viem';

const PHRS = (n: string): bigint => {
  const [whole, frac = ''] = n.split('.');
  const fracPadded = (frac + '0'.repeat(18)).slice(0, 18);
  return BigInt(whole) * 10n ** 18n + BigInt(fracPadded || '0');
};
const NOW = () => BigInt(Math.floor(Date.now() / 1000));
const DAY = 86400n;

function assertDemoId(policyId: Hex, label: string): void {
  if (policyId.toLowerCase() !== DEMO_POLICY_ID.toLowerCase()) {
    throw new AdapterError(
      'NOT_FOUND',
      `${label} ${policyId} is not part of the DEMO dataset. The demo adapter ` +
        `only serves the demo policy ${DEMO_POLICY_ID}. Switch to live mode ` +
        `with configured contract addresses to inspect a real policy.`,
    );
  }
}

function assertDemoUser(user: Address): void {
  if (user.toLowerCase() !== DEMO_USER.toLowerCase()) {
    throw new AdapterError(
      'NOT_FOUND',
      `User ${user} has no record in the DEMO dataset. The demo adapter ` +
        `only serves the demo user ${DEMO_USER}.`,
    );
  }
}

const DEMO_PAYMASTER = '0x3333333333333333333333333333333333333333' as Address;
const DEMO_SPONSOR = '0x2222222222222222222222222222222222222222' as Address;

export class DemoAdapter implements GasPassAdapter {
  readonly source = 'demo' as const;
  readonly rpcUrl = null;

  async getConnection(): Promise<ConnectionState> {
    return {
      status: 'disconnected',
      rpcUrl: PHAROS_ATLANTIC_RPC_URL,
      lastError: 'Demo mode — no RPC connection is attempted.',
      checkedAt: new Date(),
    };
  }

  async getVerification(): Promise<VerificationState> {
    return {
      verified: false,
      checks: [
        'DEMO data — not verified against any chain.',
        `No deployment is configured (chain ${PHAROS_ATLANTIC_CHAIN_ID} would be checked in live mode).`,
        'Switch to live mode in Settings (your saved choice wins over VITE_DATA_SOURCE for returning users) and configure VITE_*_ADDRESS to verify against Atlantic.',
      ],
    };
  }

  async getBudget(policyId: Hex, user: Address): Promise<Budget> {
    assertDemoId(policyId, 'Policy');
    assertDemoUser(user);
    const quota = await this.getQuota(policyId, user);
    const total = PHRS('1000');
    const spent = PHRS('237.5');
    const reserved = quota.combinedRemaining; // 43.75 PHRS
    return {
      policyId,
      total,
      spent,
      reservedForQueriedUser: reserved,
      // Conservative available (Phase 7.1 audit): total − spent − reserved
      // = 1000 − 237.5 − 43.75 = 718.75 PHRS.
      available: total - spent - reserved,
      unlimited: false,
      totalSpentAllPolicies: PHRS('412.25'),
    };
  }

  async getPolicy(policyId: Hex): Promise<PolicyInspection> {
    assertDemoId(policyId, 'Policy');
    const now = NOW();
    return {
      policy: {
        policyId,
        sponsor: DEMO_SPONSOR,
        paymaster: DEMO_PAYMASTER,
        entitlementTokenId: 1n,
        maxGasPerTx: 2_000_000n,
        maxCallGasLimit: 1_500_000n,
        maxVerificationGasLimit: 400_000n,
        maxPreVerificationGas: 100_000n,
        maxSpendPerTx: PHRS('0.5'),
        perUserCap: PHRS('50'),
        sponsorBudget: PHRS('1000'),
        txCountCap: 500n,
        dailyTxLimit: 20n,
        dailySpendLimit: PHRS('5'),
        windowSeconds: 3600n,
        maxTxPerWindow: 5n,
        allowedTargets: [
          '0x4444444444444444444444444444444444444444' as Address,
          '0x5555555555555555555555555555555555555555' as Address,
        ],
        allowedSelectors: ['0xa9059cbb', '0x23b872dd'],
        expiry: now + 30n * DAY,
        status: 'ACTIVE',
      },
      exists: true,
      active: true,
      expired: false,
      effectiveMaxCallGasLimit: 1_500_000n,
      effectiveMaxVerificationGasLimit: 400_000n,
      effectiveMaxPreVerificationGas: 100_000n,
      evaluatedAt: now,
    };
  }

  async getQuota(policyId: Hex, user: Address): Promise<Quota> {
    assertDemoId(policyId, 'Policy');
    assertDemoUser(user);
    return {
      policyId,
      user,
      baseRemaining: PHRS('42.5'),
      baseUnlimited: false,
      streamId: DEMO_STREAM_ID,
      streamAccrued: PHRS('1.25'),
      streamCancelled: false,
      streamPaused: false,
      combinedRemaining: PHRS('43.75'),
      sponsorBudgetRemaining: PHRS('762.5'),
      sponsorBudgetUnlimited: false,
      dailySpendRemaining: PHRS('4.1'),
      dailyTxRemaining: 17n,
      windowTxRemaining: 4n,
      userSpent: PHRS('7.5'),
      policySpent: PHRS('237.5'),
      userTxCount: 31n,
      dailySpent: PHRS('0.9'),
      dailyTxCount: 3n,
      windowTxCount: 1n,
    };
  }

  async getStream(streamId: Hex): Promise<StreamInspection> {
    if (streamId.toLowerCase() !== DEMO_STREAM_ID.toLowerCase()) {
      throw new AdapterError(
        'NOT_FOUND',
        `Stream ${streamId} is not part of the DEMO dataset. The demo ` +
          `adapter only serves the demo stream ${DEMO_STREAM_ID}.`,
      );
    }
    const now = NOW();
    return {
      stream: {
        policyId: DEMO_POLICY_ID,
        user: DEMO_USER,
        accrualRatePerSecond: 1_000_000_000_000_000n, // 0.001 PHRS/s
        cap: PHRS('100'),
        startTime: now - 2n * DAY,
        endTime: now + 28n * DAY,
        spent: PHRS('12.75'),
        paused: false,
        cancelled: false,
        pausedAt: 0n,
        totalPaused: 3600n,
      },
      available: PHRS('1.25'),
      cancelled: false,
      paused: false,
      lifecycle: 'ACCRUING',
    };
  }

  async getEntitlement(policyId: Hex, user: Address): Promise<Entitlement> {
    assertDemoId(policyId, 'Policy');
    assertDemoUser(user);
    const now = NOW();
    return {
      policyId,
      user,
      required: true,
      tokenId: 1n,
      tokenAddress: '0x6666666666666666666666666666666666666666' as Address,
      balance: 1n,
      tokenExpiry: now + 90n * DAY,
      tokenExpired: false,
      authorized: true,
      authorizationExpiry: now + 30n * DAY,
      authorizationExpired: false,
      valid: true,
    };
  }

  async getPaymasterInfo(): Promise<PaymasterInfo> {
    return {
      mechanismId: 'erc4337-paymaster-v0.7',
      // N7: no live paymaster exists in demo mode — reporting isLive:true
      // rendered a green "Paymaster live" badge next to UNKNOWN posture.
      isLive: false,
      paused: false,
      deposit: PHRS('25'),
      registryAddress: '0x7777777777777777777777777777777777777777' as Address,
      streamControllerAddress: '0x8888888888888888888888888888888888888888' as Address,
    };
  }

  async listTransactions(policyId: Hex): Promise<PagedList<TransactionRecord>> {
    assertDemoId(policyId, 'Policy');
    const now = NOW();
    const mkHash = (n: string) =>
      `0x${n.padStart(64, '0')}` as Hex;
    return {
      items: [
        {
          userOpHash: mkHash('a1'),
          sender: DEMO_USER,
          paymaster: DEMO_PAYMASTER,
          policyId,
          status: 'included',
          settlementFound: true,
          settlementMode: 'opSucceeded',
          validationGas: 84_210n,
          postOpGas: 41_330n,
          totalCostWei: PHRS('0.0125'),
          timestamp: now - 600n,
        },
        {
          userOpHash: mkHash('b2'),
          sender: DEMO_USER,
          paymaster: DEMO_PAYMASTER,
          policyId,
          status: 'included',
          settlementFound: true,
          settlementMode: 'opSucceeded',
          validationGas: 91_004n,
          postOpGas: 38_900n,
          totalCostWei: PHRS('0.0118'),
          timestamp: now - 3600n,
        },
        {
          userOpHash: mkHash('c3'),
          sender: '0x9999999999999999999999999999999999999999' as Address,
          paymaster: DEMO_PAYMASTER,
          policyId,
          status: 'rejected-preflight',
          settlementFound: false,
          validationGas: 0n,
          postOpGas: 0n,
          totalCostWei: 0n,
          rejectionCode: 'TARGET_NOT_ALLOWED',
          rejectionReason: 'Call target 0x9999… is not in the policy allowlist.',
          timestamp: now - 7200n,
        },
        {
          userOpHash: mkHash('d4'),
          sender: DEMO_USER,
          paymaster: DEMO_PAYMASTER,
          policyId,
          status: 'rejected-preflight',
          settlementFound: false,
          validationGas: 0n,
          postOpGas: 0n,
          totalCostWei: 0n,
          rejectionCode: 'GAS_BOUND_EXCEEDED',
          rejectionReason: 'Total gas limit 2,450,000 exceeds maxGasPerTx 2,000,000.',
          timestamp: now - 10800n,
        },
        {
          userOpHash: mkHash('e5'),
          sender: DEMO_USER,
          paymaster: DEMO_PAYMASTER,
          policyId,
          status: 'rejected-onchain',
          settlementFound: true,
          settlementMode: 'opReverted',
          validationGas: 88_400n,
          postOpGas: 39_200n,
          totalCostWei: PHRS('0.0096'),
          rejectionCode: 'USEROP_REVERTED',
          rejectionReason: 'Call reverted after validation; sponsor charged gas up to the revert.',
          timestamp: now - 14400n,
        },
        {
          userOpHash: mkHash('f6'),
          sender: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as Address,
          paymaster: DEMO_PAYMASTER,
          policyId,
          status: 'rejected-preflight',
          settlementFound: false,
          validationGas: 0n,
          postOpGas: 0n,
          totalCostWei: 0n,
          rejectionCode: 'USER_NOT_AUTHORIZED',
          rejectionReason: 'Sender has no authorization under this policy.',
          timestamp: now - 20000n,
        },
      ],
    };
  }

  async listSecurityEvents(policyId: Hex): Promise<PagedList<SecurityEvent>> {
    assertDemoId(policyId, 'Policy');
    const now = NOW();
    return {
      items: [
        {
          id: 'evt-1',
          timestamp: now - 7200n,
          kind: 'rejection',
          severity: 'warning',
          title: 'Sponsorship rejected — target not allowlisted',
          detail: 'Sender 0x9999… attempted a call to a non-allowlisted target. Refused at validation step 6; sponsor charged 0.',
          rejectionCode: 'TARGET_NOT_ALLOWED',
        },
        {
          id: 'evt-2',
          timestamp: now - 10800n,
          kind: 'rejection',
          severity: 'warning',
          title: 'Sponsorship rejected — gas bound exceeded',
          detail: 'UserOp declared 2,450,000 total gas against maxGasPerTx 2,000,000. Refused at validation step 7; sponsor charged 0.',
          rejectionCode: 'GAS_BOUND_EXCEEDED',
        },
        {
          id: 'evt-3',
          timestamp: now - 14400n,
          kind: 'rejection',
          severity: 'critical',
          title: 'UserOp reverted on-chain after sponsorship',
          detail: 'The sponsored call reverted during execution. The sponsor was charged 0.0096 PHRS for gas up to the revert.',
          rejectionCode: 'USEROP_REVERTED',
        },
        {
          id: 'evt-4',
          timestamp: now - 20000n,
          kind: 'authorization',
          severity: 'info',
          title: 'Unauthorized sender rejected',
          detail: 'Sender 0xaaaa… has no authorization under this policy. Refused at validation step 4.',
          rejectionCode: 'USER_NOT_AUTHORIZED',
        },
        {
          id: 'evt-5',
          timestamp: now - 2n * DAY,
          kind: 'activation',
          severity: 'info',
          title: 'Policy activated',
          detail: 'Policy moved DRAFT → ACTIVE by the sponsor.',
        },
        {
          id: 'evt-6',
          timestamp: now - 3n * DAY,
          kind: 'info',
          severity: 'info',
          title: 'Paymaster deposit topped up',
          detail: 'Sponsor deposited 25 PHRS into the EntryPoint for this paymaster.',
        },
      ],
    };
  }

  async listPolicyHistory(policyId: Hex): Promise<PagedList<PolicyHistoryEvent>> {
    assertDemoId(policyId, 'Policy');
    const now = NOW();
    return {
      items: [
        { id: 'h-1', timestamp: now - 2n * DAY, kind: 'activated', detail: 'Policy activated by sponsor 0x2222…. Status DRAFT → ACTIVE.' },
        { id: 'h-2', timestamp: now - 3n * DAY, kind: 'created', detail: 'Policy created with sponsor budget 1,000 PHRS and maxGasPerTx 2,000,000.' },
        { id: 'h-3', timestamp: now - 3n * DAY, kind: 'updated', detail: 'Daily spend limit tightened from 10 PHRS to 5 PHRS.' },
      ],
    };
  }

  async getUtilizationSeries(policyId: Hex): Promise<PagedList<UtilizationPoint>> {
    assertDemoId(policyId, 'Policy');
    const today = new Date();
    const items: UtilizationPoint[] = [];
    const spent = [4.2, 6.8, 3.1, 9.4, 12.6, 8.0, 15.2, 11.3, 7.7, 13.9, 10.4, 18.1, 14.6, 9.9];
    const txs = [22, 31, 18, 40, 52, 35, 61, 47, 33, 55, 44, 70, 58, 41];
    const rejected = [1, 0, 2, 1, 3, 0, 2, 1, 0, 2, 1, 4, 1, 0];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const idx = 13 - i;
      items.push({
        date: d.toISOString().slice(0, 10),
        spentWei: BigInt(Math.round(spent[idx] * 1e17)) * 10n, // ~0.1 PHRS precision, demo only
        txCount: txs[idx],
        rejectedCount: rejected[idx],
      });
    }
    return { items };
  }

  // Sergeant 2 additions — defender / security reads (demo values).
  async getDefenderStatus(): Promise<DefenderStatus | null> {
    return {
      address: '0x8888888888888888888888888888888888888888' as Address,
      halted: false,
      paused: false,
      circuitBreakerTripped: false,
      circuitBreakerReason: '',
      circuitBreakerTrippedAt: 0n,
      globalSpendCap: PHRS('10000'),
      spendRateThreshold: PHRS('1'),
      spendRateWindow: 3600n,
      maxAttemptsPerWindow: 10n,
      totalSpent: PHRS('412.25'),
    };
  }

  async getSpendRate(_windowSeconds: bigint): Promise<bigint> {
    // 0.00012 PHRS/s (demo). The contract returns integer-truncated
    // wei-per-second, so small real rates read 0 — see the UI note.
    return 120_000_000_000_000n;
  }

  async getFailureRate(_policyId: Hex, _windowSeconds: bigint): Promise<bigint> {
    // Integer-truncated failures-per-second over the window: the demo
    // dataset has only a handful of failures, so the per-second rate
    // truncates to 0 — exactly what the contract would return.
    return 0n;
  }

  async getTransactionByHash(userOpHash: Hex): Promise<TransactionRecord | null> {
    const list = await this.listTransactions(DEMO_POLICY_ID);
    return list.items.find((t) => t.userOpHash.toLowerCase() === userOpHash.toLowerCase()) ?? null;
  }

  // Feature 2 — reservation list (DEMO rows). Every status is shown
  // once, plus the three monitor indicators (race, duplicate,
  // failed settlement) and the cancelled-stream case. All values are
  // invented for exercising the UI; they are not chain history.
  async listReservations(policyId: Hex): Promise<PagedList<ReservationRecord>> {
    assertDemoId(policyId, 'Policy');
    const now = NOW();
    const mkHash = (n: string) => `0x${n.padStart(64, '0')}` as Hex;
    return {
      items: [
        {
          userOpHash: mkHash('a1'),
          policyId,
          user: DEMO_USER,
          status: 'Settled',
          reservedAmount: PHRS('0.00112'),
          settledAmount: PHRS('0.00092'),
          releasedAmount: PHRS('0.0002'),
          shortfall: 0n,
          streamId: DEMO_STREAM_ID,
          streamCancelled: false,
          createdAt: now - 900n,
          expiresAt: now - 300n,
          expiredUnswept: false,
          raceDetected: false,
          duplicateAttempt: false,
          settlementFailed: false,
        },
        {
          userOpHash: mkHash('b2'),
          policyId,
          user: DEMO_USER,
          status: 'Reserved',
          reservedAmount: PHRS('0.00112'),
          settledAmount: 0n,
          releasedAmount: 0n,
          shortfall: 0n,
          streamId: DEMO_STREAM_ID,
          streamCancelled: false,
          createdAt: now - 120n,
          expiresAt: now + 480n,
          expiredUnswept: false,
          raceDetected: false,
          duplicateAttempt: false,
          settlementFailed: false,
          failureExplanation:
            'Validated and awaiting inclusion. The reserved 0.00112 PHRS is committed quota until postOp settles or the reservation expires.',
        },
        {
          userOpHash: mkHash('c3'),
          policyId,
          user: DEMO_USER,
          status: 'Pending',
          reservedAmount: PHRS('0.0009'),
          settledAmount: 0n,
          releasedAmount: 0n,
          shortfall: 0n,
          streamId: null,
          streamCancelled: false,
          createdAt: now - 60n,
          expiresAt: now + 540n,
          expiredUnswept: false,
          raceDetected: false,
          duplicateAttempt: false,
          settlementFailed: false,
          failureExplanation:
            'Reserved before validation; the reserver has not yet confirmed a successful validation (markValidated).',
        },
        {
          userOpHash: mkHash('d4'),
          policyId,
          user: DEMO_USER,
          status: 'Settled',
          reservedAmount: PHRS('0.0005'),
          settledAmount: PHRS('0.00092'),
          releasedAmount: 0n,
          shortfall: PHRS('0.00032'),
          streamId: null,
          streamCancelled: false,
          createdAt: now - 3600n,
          expiresAt: now - 3000n,
          expiredUnswept: false,
          raceDetected: true,
          duplicateAttempt: false,
          settlementFailed: false,
          failureExplanation:
            'Under-reserved: the settled cost (0.00092 PHRS) exceeded the reservation (0.0005 PHRS). The paymaster still settled the full cost; the 0.00042 PHRS shortfall is a monitoring signal, not a second charge.',
        },
        {
          userOpHash: mkHash('e5'),
          policyId,
          user: DEMO_USER,
          status: 'Reserved',
          reservedAmount: PHRS('0.00112'),
          settledAmount: 0n,
          releasedAmount: 0n,
          shortfall: 0n,
          streamId: DEMO_STREAM_ID,
          streamCancelled: true,
          createdAt: now - 1800n,
          expiresAt: now - 1200n,
          expiredUnswept: true,
          raceDetected: false,
          duplicateAttempt: false,
          settlementFailed: true,
          failureExplanation:
            'Stream cancelled between validation and inclusion. postOp reverted (StreamDebitFailed) instead of falling back to base sponsorship — the R-1 fail-closed path. The reservation expired unswept and still counts against available quota until the permissionless releaseExpired sweep runs.',
        },
        {
          userOpHash: mkHash('f6'),
          policyId,
          user: DEMO_USER,
          status: 'Failed',
          reservedAmount: PHRS('0.00112'),
          settledAmount: 0n,
          releasedAmount: PHRS('0.00112'),
          shortfall: 0n,
          streamId: null,
          streamCancelled: false,
          createdAt: now - 7200n,
          expiresAt: now - 6600n,
          expiredUnswept: false,
          raceDetected: false,
          duplicateAttempt: false,
          settlementFailed: false,
          failureExplanation:
            'UserOp rejected at validation (target not allowlisted). The reserver marked the reservation failed and the full reserved amount was freed — the sponsor was never charged.',
        },
        {
          userOpHash: mkHash('a2'),
          policyId,
          user: DEMO_USER,
          status: 'Settled',
          reservedAmount: PHRS('0.00112'),
          settledAmount: PHRS('0.00092'),
          releasedAmount: PHRS('0.0002'),
          shortfall: 0n,
          streamId: DEMO_STREAM_ID,
          streamCancelled: false,
          createdAt: now - 900n,
          expiresAt: now - 300n,
          expiredUnswept: false,
          raceDetected: false,
          duplicateAttempt: true,
          settlementFailed: false,
          failureExplanation:
            'A second reserve() for this hash reverted (ReservationAlreadyExists). One userOpHash can hold a reservation at most once, ever — terminal states are permanent replay protection.',
        },
      ],
    };
  }

  // Feature 3 — trust & reputation (DEMO data, invented sample rows).
  // Decisions mirror the TrustRegistry rules exactly: no numeric score,
  // denylist always wins, unknown targets fail closed, thresholds are
  // named and their observed counters shown. Evidence is labelled;
  // the unknown target has no evidence at all (unverified).
  async getTrustOverview(policyId: Hex): Promise<TrustOverview> {
    assertDemoId(policyId, 'Policy');
    const now = NOW();
    const targets: TrustTarget[] = [
      {
        target: '0x4444444444444444444444444444444444444444' as Address,
        name: 'TokenVault',
        allowlisted: true,
        denylisted: false,
        decision: 'trusted',
        rulesCited: ['allowlist'],
        triggers: [],
        evidenceStatus: 'verified',
        evidenceDetail:
          '42 sponsored outcomes recorded; all 42 confirmed on-chain (SpendSettled events). No violations. Spend this hour 2.5 PHRS of a 10 PHRS cap; 0 failures this hour.',
        outcomesRecorded: 42n,
        verifiedOutcomes: 42n,
        violations: 0n,
        spendThisHour: PHRS('2.5'),
        failuresThisHour: 0n,
        quotaExhaustionsToday: 0n,
      },
      {
        target: '0x5555555555555555555555555555555555555555' as Address,
        name: 'SwapRouter',
        allowlisted: true,
        denylisted: false,
        decision: 'not-trusted',
        rulesCited: ['allowlist', 'velocity', 'quota-exhaustion'],
        triggers: ['velocity', 'quota-exhaustion'],
        evidenceStatus: 'incomplete',
        evidenceDetail:
          'Evaluated for a 0.5 PHRS candidate op: 9.6 PHRS already spent this hour + 0.5 PHRS = 10.1 PHRS, over the 10 PHRS/hour velocity cap. 3 quota-exhaustion violations today (cap 3). Last 3 outcomes confirmed off-chain only — evidence incomplete, not verified.',
        outcomesRecorded: 18n,
        verifiedOutcomes: 15n,
        violations: 3n,
        spendThisHour: PHRS('9.6'),
        failuresThisHour: 1n,
        quotaExhaustionsToday: 3n,
      },
      {
        target: '0x6666666666666666666666666666666666666666' as Address,
        name: 'CrossChainBridge',
        allowlisted: true,
        denylisted: true,
        decision: 'denied',
        rulesCited: ['denylist'],
        triggers: [],
        evidenceStatus: 'verified',
        evidenceDetail:
          'Denylisted by the sponsor after 2 verified quota-exhaustion violations and a failed entitlement check. The denylist wins over the allowlist: this target is denied even though it is still allowlisted.',
        outcomesRecorded: 7n,
        verifiedOutcomes: 7n,
        violations: 2n,
        spendThisHour: PHRS('0.4'),
        failuresThisHour: 0n,
        quotaExhaustionsToday: 2n,
      },
      {
        target: '0x7777777777777777777777777777777777777777' as Address,
        name: 'Unknown contract',
        allowlisted: false,
        denylisted: false,
        decision: 'not-trusted',
        rulesCited: ['fail-closed-unknown'],
        triggers: [],
        evidenceStatus: 'unverified',
        evidenceDetail:
          'No allowlist entry, no recorded outcomes, no evidence of any kind. Fail-closed: an unknown target is not trusted unless the sponsor explicitly allows unknown targets (this policy does not).',
        outcomesRecorded: 0n,
        verifiedOutcomes: 0n,
        violations: 0n,
        spendThisHour: 0n,
        failuresThisHour: 0n,
        quotaExhaustionsToday: 0n,
      },
    ];
    const alerts: TrustAlert[] = [
      {
        id: 'trust-1',
        timestamp: now - 900n,
        severity: 'warning',
        title: 'Spend velocity — SwapRouter near its hourly cap',
        detail:
          '9.6 PHRS spent this hour against a 10 PHRS/hour cap. A further 0.5 PHRS op would breach the cap, so the target is currently not-trusted for new sponsorship.',
        target: '0x5555555555555555555555555555555555555555' as Address,
        trigger: 'velocity',
      },
      {
        id: 'trust-2',
        timestamp: now - 3600n,
        severity: 'warning',
        title: 'Repeated quota exhaustion — SwapRouter (3 today)',
        detail:
          '3 quota-exhaustion violations recorded today, reaching the daily cap of 3. The quota-exhaustion trigger is firing alongside the velocity trigger.',
        target: '0x5555555555555555555555555555555555555555' as Address,
        trigger: 'quota-exhaustion',
      },
      {
        id: 'trust-3',
        timestamp: now - 2n * DAY,
        severity: 'critical',
        title: 'Target denylisted — CrossChainBridge',
        detail:
          'Sponsor denylisted this target after 2 verified quota-exhaustion violations. Denied for all sponsorship; the denylist wins over the allowlist.',
        target: '0x6666666666666666666666666666666666666666' as Address,
        trigger: 'denylist',
      },
      {
        id: 'trust-4',
        timestamp: now - 7200n,
        severity: 'info',
        title: 'Unknown target requested sponsorship',
        detail:
          '0x7777… has no allowlist entry and no recorded history. Fail-closed: not trusted. No evidence exists for this target (unverified).',
        target: '0x7777777777777777777777777777777777777777' as Address,
        trigger: 'fail-closed-unknown',
      },
    ];
    return {
      policyId,
      rules: {
        maxSpendVelocityPerHour: PHRS('10'),
        maxQuotaExhaustionsPerDay: 3n,
        maxFailuresPerHour: 5n,
        allowUnknownTargets: false,
        configured: true,
      },
      targets,
      alerts,
    };
  }

  async getTrustDecision(policyId: Hex, target: Address): Promise<TrustTarget> {
    const overview = await this.getTrustOverview(policyId);
    const found = overview.targets.find((t) => t.target.toLowerCase() === target.toLowerCase());
    if (found) return found;
    // Fail-closed, mirroring the contract: an unlisted target is
    // not-trusted with no evidence, whatever address is asked about.
    return {
      target,
      name: 'Unknown contract',
      allowlisted: false,
      denylisted: false,
      decision: 'not-trusted',
      rulesCited: ['fail-closed-unknown'],
      triggers: [],
      evidenceStatus: 'unverified',
      evidenceDetail:
        'No allowlist entry, no recorded outcomes, no evidence of any kind. Fail-closed: an unknown target is not trusted unless the sponsor explicitly allows unknown targets.',
      outcomesRecorded: 0n,
      verifiedOutcomes: 0n,
      violations: 0n,
      spendThisHour: 0n,
      failuresThisHour: 0n,
      quotaExhaustionsToday: 0n,
    };
  }

  // Feature 4 — sponsor intelligence (DEMO rows). Budget, quota,
  // stream and defender reuse the demo values above, so the panels
  // agree with the other screens. The I1 residue mirrors the live
  // proof's unit residue (+2,517 gwei: expectedDeposit above the
  // live EntryPoint deposit) — healthy, ~4 orders of magnitude inside
  // the 0.06-ether halt bound. Fallback episodes and detector alerts
  // are invented DEMO rows: the live adapter returns both sections as
  // unavailable through the adapter (it does not scan logs; the live
  // feed is screen-level on Sponsor/AI Intelligence), so these rows exist only to
  // exercise the UI. The demo dataset has no quota-violation events,
  // so that section is honestly empty here.
  async getSponsorIntelligence(policyId: Hex, user: Address): Promise<SponsorIntelligence> {
    assertDemoId(policyId, 'Policy');
    assertDemoUser(user);
    const now = NOW();
    const [budget, quota, paymasterInfo, defender, history, securityEvents] = await Promise.all([
      this.getBudget(policyId, user),
      this.getQuota(policyId, user),
      this.getPaymasterInfo(),
      this.getDefenderStatus(),
      this.listTransactions(policyId),
      this.listSecurityEvents(policyId),
    ]);
    const streamInspection = quota.streamId !== null ? await this.getStream(quota.streamId) : null;
    const stream = summarizeStreamStatus(quota, streamInspection?.lifecycle ?? null);
    const { utilizationPct } = computeBudgetUtilization(budget);
    const i1 = computeI1Status(paymasterInfo.deposit + 2_517_000_000_000n, paymasterInfo.deposit);
    return {
      policyId,
      user,
      budget,
      utilizationPct,
      quota,
      stream,
      i1,
      defender,
      history,
      rejectedAttempts: { items: history.items.filter((t) => isRejectedAttempt(t.status)) },
      securityEvents,
      quotaViolations: {
        items: securityEvents.items.filter(
          (e) => e.rejectionCode !== undefined && isQuotaViolationCode(e.rejectionCode),
        ),
      },
      fallbackEvents: {
        items: [
          {
            id: 'fb-1',
            timestamp: now - 5400n,
            kind: 'stream',
            severity: 'warning',
            title: 'D2 fallback — stream paused, base quota used',
            detail: 'The linked stream was paused, so the UserOp settled from base quota only (stream portion 0). One fallback signal for the detector storm count.',
          },
          {
            id: 'fb-2',
            timestamp: now - 2n * DAY,
            kind: 'stream',
            severity: 'info',
            title: 'D2 fallback — stream ended, base quota used',
            detail: 'The previous stream reached its end time; the UserOp settled from base quota only until a new stream was linked.',
          },
        ],
      },
      detectorAlerts: {
        items: [
          {
            id: 'da-1',
            timestamp: now - 300n,
            severity: 'info',
            type: 'HEALTHY',
            title: 'Monitor verdict HEALTHY',
            detail: 'Last detector run: HEALTHY, storm 0/10, no unaccounted outflow, no PostOpRevertReason events.',
          },
          {
            id: 'da-2',
            timestamp: now - 5400n,
            severity: 'warning',
            type: 'FALLBACK_STORM',
            title: 'Fallback storm threshold reached',
            detail: '10 fallback signals in the scan window (threshold 10). Storm alerting only — a storm never changes on-chain behaviour.',
          },
        ],
      },
    };
  }
}
