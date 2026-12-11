/**
 * liveAdapter.ts — the LIVE implementation of GasPassAdapter.
 *
 * Read-only viem calls against the generated ABIs (src/abis.generated.ts)
 * and the configured contract addresses. No transactions, no wallet, no
 * private keys — this adapter cannot spend anything.
 *
 * Fail-closed behaviour:
 * - Missing contract addresses -> every read throws AdapterError
 *   UNCONFIGURED (the UI renders "not configured", never invented data).
 * - RPC unreachable -> RPC_UNREACHABLE; chain id mismatch ->
 *   CHAIN_MISMATCH; an address with no code -> NO_CODE.
 * - History lists (transactions, security events, policy history,
 *   utilization series) have no on-chain source without an indexer:
 *   they resolve to `{ items: [], unavailableReason }` and the UI
 *   renders an explicit empty state.
 *
 * Expiry semantics mirror the contracts: valid THROUGH the expiry
 * second (expires at expiry + 1). Stream reads always pair
 * `accruedQuota` with `isStreamCancelled` (R-1: both read 0 for a
 * cancelled stream and for a live-but-drained stream).
 */
import {
  createPublicClient,
  defineChain,
  getAddress,
  http,
  isAddress,
  isHex,
  parseAbiItem,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import {
  AdapterError,
  UNLIMITED,
  POLICY_STATUS_NAMES,
  type Budget,
  type ConnectionState,
  type DefenderStatus,
  type Entitlement,
  type GasPassAdapter,
  type PagedList,
  type PaymasterInfo,
  type Policy,
  type PolicyHistoryEvent,
  type PolicyInspection,
  type PolicyStatus,
  type Quota,
  type ReservationRecord,
  type SecurityEvent,
  type SponsorIntelligence,
  type StreamInspection,
  type TransactionRecord,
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
  gasPassNftAbi,
  gasPassPaymasterAbi,
  gasPassRegistryAbi,
  gasStreamControllerAbi,
  selfDefendingControllerAbi,
} from '../abis.generated';
import {
  config as defaultConfig,
  missingLiveAddresses,
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_ATLANTIC_EXPLORER_URL,
  ZERO_BYTES32,
  type DashboardConfig,
} from '../config';

const NO_INDEXER =
  'No UserOperation indexer is configured. Transaction and event history cannot be read from the contracts alone — it needs an indexer over EntryPoint UserOperationEvent logs. Nothing is shown rather than invented.';

/** Feature 2: reservation history has no on-chain source either — no
 *  SponsorshipReservation contract is deployed, and reading its event
 *  log would need the same indexer. Live mode therefore reports
 *  UNKNOWN rather than invented rows. */
const NO_RESERVATION_SOURCE =
  'Reservation history is unavailable in live mode: no SponsorshipReservation contract is deployed and there is no indexer over its ReservationCreated / ReservationSettled events. Nothing is shown rather than invented rows.';

/** Feature 4: D2 fallback episodes and detector alerts have no live
 *  source the dashboard can read. There is no dedicated fallback
 *  event in the contracts — the detector infers fallback episodes
 *  from SpendSettled settlements — and no detector feed is wired into
 *  the adapter. Both sections are therefore unavailable in live mode;
 *  run detector/monitor/gaspass_monitor.py for the live picture. */
const NO_DETECTOR_FEED =
  'Unavailable in live mode: no detector feed is wired into the dashboard. D2 fallback episodes and detector alerts are only visible in the detector/monitor output (detector/monitor/gaspass_monitor.py). Nothing is shown rather than invented rows.';

/**
 * `expectedDeposit()` is NOT in the generated paymaster ABI
 * (src/abis.generated.ts) — the same explicit-fragment pattern as the
 * events above. Signature verified against
 * contracts/GasPassPaymaster.sol:2012
 * (`function expectedDeposit() public view returns (int256)`).
 */
const EXPECTED_DEPOSIT_FN = parseAbiItem('function expectedDeposit() view returns (int256)');

/**
 * Canonical ERC-4337 v0.7 `UserOperationEvent` (EntryPoint) and the
 * paymaster `SpendSettled` event — explicit fragments, the same pattern
 * as sdk/src/status.ts. They must match the generated ABIs in
 * src/abis.generated.ts (entryPointV07Abi / gasPassPaymasterAbi)
 * exactly; a drift would fail decoding rather than silently mis-decode.
 */
const USER_OPERATION_EVENT = parseAbiItem(
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
);
const SPEND_SETTLED_EVENT = parseAbiItem(
  'event SpendSettled(bytes32 indexed policyId, address indexed user, bytes32 indexed userOpHash, uint8 mode, uint256 actualGasCost, uint256 streamPortion, uint256 basePortion, uint256 postOpGasReserveCost)',
);
const POST_OP_MODES = ['opSucceeded', 'opReverted', 'postOpReverted'] as const;

/** Gas numbers that on-chain logs cannot supply (see getTransactionByHash). */
const GAS_NOT_OBSERVABLE =
  'Actual validation / postOp gas are not separately observable from EntryPoint logs — only the declared limits (in the UserOp / bundler receipt) and the totals below. Validation gas + postOp gas are therefore shown as “not available”, never estimated.';

function isExpired(expiry: bigint, now: bigint): boolean {
  return expiry !== 0n && now > expiry;
}

export class LiveAdapter implements GasPassAdapter {
  readonly source = 'live' as const;
  private readonly cfg: DashboardConfig;
  private readonly client: PublicClient;

  constructor(cfg: DashboardConfig = defaultConfig) {
    this.cfg = cfg;
    const chain = defineChain({
      id: cfg.chainId,
      name: 'Pharos Atlantic Testnet',
      nativeCurrency: { name: 'PHRS', symbol: 'PHRS', decimals: 18 },
      rpcUrls: { default: { http: [cfg.rpcUrl] } },
      blockExplorers: {
        default: { name: 'PharosScan', url: PHAROS_ATLANTIC_EXPLORER_URL },
      },
    });
    this.client = createPublicClient({ chain, transport: http(cfg.rpcUrl) });
  }

  /** Throws UNCONFIGURED unless all four contract addresses are set. */
  private requireConfigured(): {
    registry: Address;
    paymaster: Address;
    stream: Address;
    nft: Address;
  } {
    const missing = missingLiveAddresses(this.cfg);
    if (missing.length > 0) {
      throw new AdapterError(
        'UNCONFIGURED',
        `Live mode is not configured: ${missing.join(', ')} ${
          missing.length === 1 ? 'is' : 'are'
        } not set. A verified deployment exists on Atlantic (commit 91998ce) — ` +
          `set the addresses in .env (VITE_REGISTRY_ADDRESS etc.) from the ` +
          `deployment record, or switch to demo mode. Note: the stream ` +
          `controller is the zero address on the live deployment (streams ` +
          `OFF), so VITE_STREAM_CONTROLLER_ADDRESS has no live value to set.`,
      );
    }
    return {
      registry: this.cfg.registryAddress as Address,
      paymaster: this.cfg.paymasterAddress as Address,
      stream: this.cfg.streamControllerAddress as Address,
      nft: this.cfg.nftAddress as Address,
    };
  }

  private assertPolicyId(policyId: Hex): void {
    if (!isHex(policyId) || policyId.length !== 66) {
      throw new AdapterError(
        'INVALID_INPUT',
        `Policy ID ${policyId} is not a 32-byte hex value (expected 0x + 64 hex chars).`,
      );
    }
  }

  private assertAddress(user: Address): void {
    if (!isAddress(user)) {
      throw new AdapterError('INVALID_INPUT', `${user} is not a valid address.`);
    }
  }

  private async chainNow(): Promise<bigint> {
    try {
      const block = await this.client.getBlock();
      return block.timestamp;
    } catch (err) {
      throw new AdapterError(
        'RPC_UNREACHABLE',
        `Could not read the latest block from ${this.cfg.rpcUrl}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  async getConnection(): Promise<ConnectionState> {
    try {
      const [chainId, blockNumber] = await Promise.all([
        this.client.getChainId(),
        this.client.getBlockNumber(),
      ]);
      if (chainId !== this.cfg.chainId) {
        return {
          status: 'error',
          chainId,
          blockNumber,
          rpcUrl: this.cfg.rpcUrl,
          lastError: `Chain mismatch: connected to chain ${chainId}, expected ${this.cfg.chainId} (Pharos Atlantic).`,
          checkedAt: new Date(),
        };
      }
      return { status: 'connected', chainId, blockNumber, rpcUrl: this.cfg.rpcUrl, checkedAt: new Date() };
    } catch (err) {
      return {
        status: 'disconnected',
        rpcUrl: this.cfg.rpcUrl,
        lastError: `RPC unreachable: ${err instanceof Error ? err.message : String(err)}`,
        checkedAt: new Date(),
      };
    }
  }

  async getVerification(): Promise<VerificationState> {
    const checks: string[] = [];
    const conn = await this.getConnection();
    if (conn.status !== 'connected') {
      return {
        verified: false,
        checks: [
          `RPC not connected (${conn.lastError ?? 'unknown error'}) — nothing can be verified.`,
        ],
      };
    }
    checks.push(`Connected to chain ${conn.chainId} (expected ${this.cfg.chainId}).`);
    const missing = missingLiveAddresses(this.cfg);
    if (missing.length > 0) {
      checks.push(`Not configured: ${missing.join(', ')} — no deployment to verify against.`);
      return { verified: false, checks };
    }
    const { registry, paymaster, stream, nft } = this.requireConfigured();
    let verified = true;
    for (const [label, addr] of [
      ['GasPassRegistry', registry],
      ['GasPassPaymaster', paymaster],
      ['GasStreamController', stream],
      ['GasPassNFT', nft],
    ] as const) {
      try {
        const code = await this.client.getCode({ address: addr });
        if (code && code !== '0x') {
          checks.push(`${label} ${addr}: contract code present (${code.length / 2 - 1} bytes).`);
        } else {
          checks.push(`${label} ${addr}: NO CODE at this address — not deployed or wrong address.`);
          verified = false;
        }
      } catch (err) {
        checks.push(`${label} ${addr}: code check failed (${err instanceof Error ? err.message : String(err)}).`);
        verified = false;
      }
    }
    return { verified, checks };
  }

  async getPolicy(policyId: Hex): Promise<PolicyInspection> {
    this.assertPolicyId(policyId);
    const { registry } = this.requireConfigured();
    const now = await this.chainNow();
    let raw: unknown;
    let exists = false;
    let active = false;
    try {
      [raw, exists, active] = await Promise.all([
        this.client.readContract({
          address: registry,
          abi: gasPassRegistryAbi,
          functionName: 'getPolicy',
          args: [policyId],
        }),
        this.client.readContract({
          address: registry,
          abi: gasPassRegistryAbi,
          functionName: 'policyExists',
          args: [policyId],
        }),
        this.client.readContract({
          address: registry,
          abi: gasPassRegistryAbi,
          functionName: 'isPolicyActive',
          args: [policyId],
        }),
      ]);
    } catch (err) {
      throw new AdapterError(
        'READ_FAILED',
        `getPolicy(${policyId}) failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const p = raw as Record<string, unknown>;
    const status = POLICY_STATUS_NAMES[Number(p['status'])] as PolicyStatus;
    const policy: Policy = {
      policyId: p['policyId'] as Hex,
      sponsor: getAddress(p['sponsor'] as string),
      paymaster: getAddress(p['paymaster'] as string),
      entitlementTokenId: p['entitlementTokenId'] as bigint,
      maxGasPerTx: p['maxGasPerTx'] as bigint,
      maxCallGasLimit: p['maxCallGasLimit'] as bigint,
      maxVerificationGasLimit: p['maxVerificationGasLimit'] as bigint,
      maxPreVerificationGas: p['maxPreVerificationGas'] as bigint,
      maxSpendPerTx: p['maxSpendPerTx'] as bigint,
      perUserCap: p['perUserCap'] as bigint,
      sponsorBudget: p['sponsorBudget'] as bigint,
      txCountCap: p['txCountCap'] as bigint,
      dailyTxLimit: p['dailyTxLimit'] as bigint,
      dailySpendLimit: p['dailySpendLimit'] as bigint,
      windowSeconds: p['windowSeconds'] as bigint,
      maxTxPerWindow: p['maxTxPerWindow'] as bigint,
      allowedTargets: ((p['allowedTargets'] as string[]) ?? []).map((a) => getAddress(a)),
      allowedSelectors: ((p['allowedSelectors'] as string[]) ?? []) as Hex[],
      expiry: p['expiry'] as bigint,
      status,
    };
    if (!exists) {
      throw new AdapterError('NOT_FOUND', `Policy ${policyId} does not exist in the registry.`);
    }
    const maxGas = policy.maxGasPerTx;
    return {
      policy,
      exists,
      active,
      expired: isExpired(policy.expiry, now),
      effectiveMaxCallGasLimit: policy.maxCallGasLimit === 0n ? maxGas : policy.maxCallGasLimit,
      effectiveMaxVerificationGasLimit:
        policy.maxVerificationGasLimit === 0n ? maxGas : policy.maxVerificationGasLimit,
      effectiveMaxPreVerificationGas:
        policy.maxPreVerificationGas === 0n ? maxGas : policy.maxPreVerificationGas,
      evaluatedAt: now,
    };
  }

  async getQuota(policyId: Hex, user: Address): Promise<Quota> {
    this.assertPolicyId(policyId);
    this.assertAddress(user);
    const { registry, paymaster, stream } = this.requireConfigured();
    try {
      const [
        baseRemaining,
        sponsorBudgetRemaining,
        dailySpendRemaining,
        dailyTxRemaining,
        windowTxRemaining,
        userSpent,
        policySpent,
        userTxCount,
        dailySpent,
        dailyTxCount,
        windowTxCount,
        streamId,
      ] = await Promise.all([
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getRemainingQuota', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getRemainingBudget', args: [policyId] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getRemainingDailySpend', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getRemainingDailyTx', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getRemainingWindowTx', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getUserSpent', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getPolicySpent', args: [policyId] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getUserTxCount', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getDailySpent', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getDailyTxCount', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getWindowTxCount', args: [policyId, user] }),
        this.client.readContract({ address: paymaster, abi: gasPassPaymasterAbi, functionName: 'streamOf', args: [policyId, user] }),
      ]);

      let streamAccrued = 0n;
      let streamCancelled = false;
      let streamPaused = false;
      const linkedStreamId = streamId as Hex;
      if (linkedStreamId !== ZERO_BYTES32) {
        // R-1: read accrued AND the explicit cancelled flag together.
        const [accrued, cancelled, streamRaw] = await Promise.all([
          this.client.readContract({ address: stream, abi: gasStreamControllerAbi, functionName: 'accruedQuota', args: [linkedStreamId] }),
          this.client.readContract({ address: stream, abi: gasStreamControllerAbi, functionName: 'isStreamCancelled', args: [linkedStreamId] }),
          this.client.readContract({ address: stream, abi: gasStreamControllerAbi, functionName: 'getStream', args: [linkedStreamId] }),
        ]);
        streamAccrued = accrued as bigint;
        streamCancelled = cancelled as boolean;
        streamPaused = (streamRaw as Record<string, unknown>)['paused'] as boolean;
      }

      const baseUnlimited = baseRemaining === UNLIMITED;
      const combinedRemaining = baseUnlimited
        ? UNLIMITED
        : baseRemaining + streamAccrued >= UNLIMITED
          ? UNLIMITED
          : baseRemaining + streamAccrued;
      return {
        policyId,
        user,
        baseRemaining,
        baseUnlimited,
        streamId: linkedStreamId === ZERO_BYTES32 ? null : linkedStreamId,
        streamAccrued,
        streamCancelled,
        streamPaused,
        combinedRemaining,
        sponsorBudgetRemaining,
        sponsorBudgetUnlimited: sponsorBudgetRemaining === UNLIMITED,
        dailySpendRemaining,
        dailyTxRemaining,
        windowTxRemaining,
        userSpent,
        policySpent,
        userTxCount,
        dailySpent,
        dailyTxCount,
        windowTxCount,
      };
    } catch (err) {
      if (err instanceof AdapterError) throw err;
      throw new AdapterError(
        'READ_FAILED',
        `Quota read for policy ${policyId} / user ${user} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async getBudget(policyId: Hex, user: Address): Promise<Budget> {
    this.assertPolicyId(policyId);
    this.assertAddress(user);
    const { registry } = this.requireConfigured();
    const [policy, quota, totalSpentAllPolicies] = await Promise.all([
      this.getPolicy(policyId),
      this.getQuota(policyId, user),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getTotalSpent',
      }),
    ]);
    const total = policy.policy.sponsorBudget;
    const spent = quota.policySpent;
    const unlimited = total === 0n;
    // Conservative available (Phase 7.1 audit): total − spent − reserved.
    // The queried user's remaining quota is worst-case exposure already
    // committed to them, so it is not spendable by anyone else. An
    // unlimited reserved quota commits the whole remaining budget (0).
    const reserved = quota.combinedRemaining;
    const available = unlimited
      ? UNLIMITED
      : reserved === UNLIMITED
        ? 0n
        : total >= spent + reserved
          ? total - spent - reserved
          : 0n;
    return {
      policyId,
      total: unlimited ? UNLIMITED : total,
      spent,
      reservedForQueriedUser: reserved,
      available,
      unlimited,
      totalSpentAllPolicies,
    };
  }

  async getStream(streamId: Hex): Promise<StreamInspection> {
    this.assertPolicyId(streamId);
    const { stream } = this.requireConfigured();
    const now = await this.chainNow();
    let raw: unknown;
    let available = 0n;
    let cancelled = false;
    try {
      [raw, available, cancelled] = await Promise.all([
        this.client.readContract({ address: stream, abi: gasStreamControllerAbi, functionName: 'getStream', args: [streamId] }),
        this.client.readContract({ address: stream, abi: gasStreamControllerAbi, functionName: 'accruedQuota', args: [streamId] }),
        this.client.readContract({ address: stream, abi: gasStreamControllerAbi, functionName: 'isStreamCancelled', args: [streamId] }),
      ]);
    } catch (err) {
      throw new AdapterError(
        'READ_FAILED',
        `Stream read for ${streamId} failed (unknown stream or controller error): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const s = raw as Record<string, unknown>;
    const streamObj = {
      policyId: s['policyId'] as Hex,
      user: getAddress(s['user'] as string),
      accrualRatePerSecond: s['accrualRatePerSecond'] as bigint,
      cap: s['cap'] as bigint,
      startTime: s['startTime'] as bigint,
      endTime: s['endTime'] as bigint,
      spent: s['spent'] as bigint,
      paused: s['paused'] as boolean,
      cancelled: s['cancelled'] as boolean,
      pausedAt: s['pausedAt'] as bigint,
      totalPaused: s['totalPaused'] as bigint,
    };
    const lifecycle: StreamInspection['lifecycle'] = cancelled
      ? 'CANCELLED'
      : streamObj.paused
        ? 'PAUSED'
        : now < streamObj.startTime
          ? 'NOT_STARTED'
          : now > streamObj.endTime && streamObj.endTime !== 0n
            ? 'ENDED'
            : 'ACCRUING';
    return { stream: streamObj, available, cancelled, paused: streamObj.paused, lifecycle };
  }

  async getEntitlement(policyId: Hex, user: Address): Promise<Entitlement> {
    this.assertPolicyId(policyId);
    this.assertAddress(user);
    const { registry, nft } = this.requireConfigured();
    const now = await this.chainNow();
    try {
      const [policy, valid, authorized, auth] = await Promise.all([
        this.getPolicy(policyId),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'checkEntitlement', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'isAuthorized', args: [policyId, user] }),
        this.client.readContract({ address: registry, abi: gasPassRegistryAbi, functionName: 'getAuthorization', args: [policyId, user] }),
      ]);
      const tokenId = policy.policy.entitlementTokenId;
      const required = tokenId !== 0n;
      let balance = 0n;
      let tokenExpiry = 0n;
      let tokenAddress: Address | null = null;
      if (required) {
        // The registry's wired token address is the NFT address from config.
        tokenAddress = nft;
        [balance, tokenExpiry] = await Promise.all([
          this.client.readContract({ address: nft, abi: gasPassNftAbi, functionName: 'balanceOf', args: [user, tokenId] }),
          this.client.readContract({ address: nft, abi: gasPassNftAbi, functionName: 'tokenExpiry', args: [tokenId] }),
        ]);
      }
      const authRecord = auth as unknown as [boolean, bigint];
      const authorizationExpiry = authRecord[1];
      return {
        policyId,
        user,
        required,
        tokenId,
        tokenAddress,
        balance,
        tokenExpiry,
        tokenExpired: isExpired(tokenExpiry, now),
        authorized,
        authorizationExpiry,
        authorizationExpired: isExpired(authorizationExpiry, now),
        valid: valid as boolean,
      };
    } catch (err) {
      if (err instanceof AdapterError) throw err;
      throw new AdapterError(
        'READ_FAILED',
        `Entitlement read for policy ${policyId} / user ${user} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async getPaymasterInfo(): Promise<PaymasterInfo> {
    const { paymaster } = this.requireConfigured();
    try {
      const [mechanismId, isLive, paused, deposit] = await Promise.all([
        this.client.readContract({ address: paymaster, abi: gasPassPaymasterAbi, functionName: 'mechanismId' }),
        this.client.readContract({ address: paymaster, abi: gasPassPaymasterAbi, functionName: 'isLive' }),
        this.client.readContract({ address: paymaster, abi: gasPassPaymasterAbi, functionName: 'paused' }),
        this.client.readContract({ address: paymaster, abi: gasPassPaymasterAbi, functionName: 'getDeposit' }),
      ]);
      return {
        mechanismId: mechanismId as string,
        isLive: isLive as boolean,
        paused: paused as boolean,
        deposit: deposit as bigint,
        registryAddress: this.cfg.registryAddress,
        streamControllerAddress: this.cfg.streamControllerAddress,
      };
    } catch (err) {
      throw new AdapterError(
        'READ_FAILED',
        `Paymaster info read failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async listTransactions(_policyId: Hex): Promise<PagedList<TransactionRecord>> {
    this.requireConfigured();
    return { items: [], unavailableReason: NO_INDEXER };
  }

  async listSecurityEvents(_policyId: Hex): Promise<PagedList<SecurityEvent>> {
    this.requireConfigured();
    return { items: [], unavailableReason: NO_INDEXER };
  }

  async listPolicyHistory(_policyId: Hex): Promise<PagedList<PolicyHistoryEvent>> {
    this.requireConfigured();
    return { items: [], unavailableReason: NO_INDEXER };
  }

  async getUtilizationSeries(_policyId: Hex): Promise<PagedList<UtilizationPoint>> {
    this.requireConfigured();
    return { items: [], unavailableReason: NO_INDEXER };
  }

  async listReservations(_policyId: Hex): Promise<PagedList<ReservationRecord>> {
    this.requireConfigured();
    return { items: [], unavailableReason: NO_RESERVATION_SOURCE };
  }

  // ---- Sergeant 2 additions: defender / security reads ----

  /** Reads the defender address from the paymaster; null when none is configured. */
  private async getDefenderAddress(): Promise<Address | null> {
    const { paymaster } = this.requireConfigured();
    const defender = (await this.client.readContract({
      address: paymaster,
      abi: gasPassPaymasterAbi,
      functionName: 'defender',
    })) as Address;
    return defender === '0x0000000000000000000000000000000000000000' ? null : defender;
  }

  async getDefenderStatus(): Promise<DefenderStatus | null> {
    const defender = await this.getDefenderAddress();
    if (!defender) return null;
    try {
      const [
        halted,
        paused,
        circuitBreakerTripped,
        circuitBreakerReason,
        circuitBreakerTrippedAt,
        globalSpendCap,
        spendRateThreshold,
        spendRateWindow,
        maxAttemptsPerWindow,
        totalSpent,
      ] = await Promise.all([
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'isHalted' }),
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'isPaused' }),
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'isCircuitBreakerTripped' }),
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'getCircuitBreakerReason' }),
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'getCircuitBreakerTrippedAt' }),
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'globalSpendCap' }),
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'spendRateThreshold' }),
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'spendRateWindow' }),
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'maxAttemptsPerWindow' }),
        this.client.readContract({ address: defender, abi: selfDefendingControllerAbi, functionName: 'getTotalSpent' }),
      ]);
      return {
        address: defender,
        halted: halted as boolean,
        paused: paused as boolean,
        circuitBreakerTripped: circuitBreakerTripped as boolean,
        circuitBreakerReason: circuitBreakerReason as string,
        circuitBreakerTrippedAt: circuitBreakerTrippedAt as bigint,
        globalSpendCap: globalSpendCap as bigint,
        spendRateThreshold: spendRateThreshold as bigint,
        spendRateWindow: spendRateWindow as bigint,
        maxAttemptsPerWindow: maxAttemptsPerWindow as bigint,
        totalSpent: totalSpent as bigint,
      };
    } catch (err) {
      throw new AdapterError(
        'READ_FAILED',
        `Defender status read failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async getSpendRate(windowSeconds: bigint): Promise<bigint> {
    const defender = await this.getDefenderAddress();
    if (!defender) {
      throw new AdapterError('UNCONFIGURED', 'No defender is configured on the paymaster, so no spend rate exists.');
    }
    try {
      return (await this.client.readContract({
        address: defender,
        abi: selfDefendingControllerAbi,
        functionName: 'getSpendRate',
        args: [windowSeconds],
      })) as bigint;
    } catch (err) {
      throw new AdapterError(
        'READ_FAILED',
        `getSpendRate failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async getFailureRate(policyId: Hex, windowSeconds: bigint): Promise<bigint> {
    this.assertPolicyId(policyId);
    const defender = await this.getDefenderAddress();
    if (!defender) {
      throw new AdapterError('UNCONFIGURED', 'No defender is configured on the paymaster, so no failure rate exists.');
    }
    try {
      return (await this.client.readContract({
        address: defender,
        abi: selfDefendingControllerAbi,
        functionName: 'getFailureRate',
        args: [policyId, windowSeconds],
      })) as bigint;
    } catch (err) {
      throw new AdapterError(
        'READ_FAILED',
        `getFailureRate failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Point lookup of one UserOperation by hash via EntryPoint
   * `UserOperationEvent` + paymaster `SpendSettled` logs. This is a
   * bounded point lookup (indexed by userOpHash), not a history scan,
   * so it stays within the seam's no-indexer rule. Scans from genesis:
   * on the public RPC a very large range may be slow or rate-limited,
   * in which case this throws READ_FAILED rather than returning a
   * partial answer.
   *
   * Honesty note: `validationGas` / `postOpGas` are returned as null —
   * the logs expose only the declared limits (in the UserOp itself)
   * and the EntryPoint totals, never the validation/postOp split. The
   * gap between the event's actualGasCost and the settlement's
   * actualGasCost is postOp gas + trailing EntryPoint overhead (the
   * settlement-gap measured on the local anvil run, sdk/README.md).
   */
  async getTransactionByHash(userOpHash: Hex): Promise<TransactionRecord | null> {
    if (!isHex(userOpHash) || userOpHash.length !== 66) {
      throw new AdapterError(
        'INVALID_INPUT',
        `UserOp hash ${userOpHash} is not a 32-byte hex value (expected 0x + 64 hex chars).`,
      );
    }
    const { paymaster } = this.requireConfigured();
    const entryPoint = this.cfg.entryPointAddress;
    let logs;
    try {
      logs = await this.client.getLogs({
        address: entryPoint,
        event: USER_OPERATION_EVENT,
        args: { userOpHash },
        fromBlock: 'earliest',
        toBlock: 'latest',
      });
    } catch (err) {
      throw new AdapterError(
        'READ_FAILED',
        `UserOperationEvent log scan failed (the public RPC may rate-limit genesis scans): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const log = logs[0];
    if (!log) return null;
    const args = log.args as unknown as Record<string, unknown>;
    // getLogs types blockNumber as bigint | null; fall back to latest when absent.
    const blockNumber = log.blockNumber ?? (await this.client.getBlockNumber());
    let settlement: {
      policyId: Hex;
      mode: (typeof POST_OP_MODES)[number];
      streamPortion: bigint;
      basePortion: bigint;
      actualGasCost: bigint;
      /** Conservative postOp gas reserve charged with this settlement (Finding 1). */
      postOpGasReserveCost: bigint;
    } | null = null;
    try {
      const sLogs = await this.client.getLogs({
        address: paymaster,
        event: SPEND_SETTLED_EVENT,
        args: { userOpHash },
        fromBlock: blockNumber,
        toBlock: blockNumber,
      });
      const sLog = sLogs[0];
      if (sLog) {
        const sArgs = sLog.args as unknown as Record<string, unknown>;
        const modeIndex = Number(sArgs['mode']);
        settlement = {
          policyId: sArgs['policyId'] as Hex,
          mode: POST_OP_MODES[modeIndex] ?? 'opSucceeded',
          streamPortion: sArgs['streamPortion'] as bigint,
          basePortion: sArgs['basePortion'] as bigint,
          actualGasCost: sArgs['actualGasCost'] as bigint,
          postOpGasReserveCost: sArgs['postOpGasReserveCost'] as bigint,
        };
      }
    } catch {
      // Settlement lookup is best-effort: the UserOp itself was found;
      // a missing settlement is reported as settlementFound: false.
      settlement = null;
    }
    let timestamp = 0n;
    try {
      const block = await this.client.getBlock({ blockNumber });
      timestamp = block.timestamp;
    } catch (err) {
      throw new AdapterError(
        'READ_FAILED',
        `Could not read block ${blockNumber.toString()} for the UserOp timestamp: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const success = args['success'] as boolean;
    // Reserve-inclusive settled cost (Finding 1): when a SpendSettled
    // event was found, the sponsor cost is the settlement's
    // actualGasCost PLUS the postOp gas reserve (== streamPortion +
    // basePortion). Without a settlement, fall back to the
    // UserOperationEvent total.
    const totalCostWei = settlement
      ? settlement.actualGasCost + settlement.postOpGasReserveCost
      : (args['actualGasCost'] as bigint);
    return {
      userOpHash,
      sender: getAddress(args['sender'] as string),
      paymaster: getAddress(args['paymaster'] as string),
      policyId: settlement?.policyId ?? ZERO_BYTES32,
      status: success ? 'included' : 'rejected-onchain',
      validationGas: null,
      postOpGas: null,
      gasNote: GAS_NOT_OBSERVABLE,
      settlementMode: settlement?.mode,
      settlementFound: settlement !== null,
      postOpGasReserveCost: settlement?.postOpGasReserveCost,
      totalCostWei,
      rejectionCode: success ? undefined : 'USEROP_REVERTED',
      rejectionReason: success
        ? undefined
        : 'UserOp included but the inner call reverted; the sponsor was charged for gas up to the revert.',
      timestamp,
    };
  }

  // Feature 3 — trust & reputation (TrustRegistry). No TrustRegistry
  // is deployed and no address is configured, so live trust reads
  // throw UNCONFIGURED: the screen renders UNKNOWN / unavailable
  // rather than invented rows. Wiring real reads here needs
  // VITE_TRUST_REGISTRY_ADDRESS plus the generated trustRegistryAbi
  // (see app/scripts/generate-abis.mjs) — a follow-up once a
  // deployment exists. The dashboard never claims live trust data.
  async getTrustOverview(_policyId: Hex): Promise<TrustOverview> {
    throw new AdapterError(
      'UNCONFIGURED',
      'No TrustRegistry is configured (VITE_TRUST_REGISTRY_ADDRESS is unset and no deployment exists). ' +
        'Trust & reputation data is unavailable in live mode — switch to demo mode to see labelled DEMO data.',
    );
  }

  async getTrustDecision(_policyId: Hex, _target: Address): Promise<TrustTarget> {
    throw new AdapterError(
      'UNCONFIGURED',
      'No TrustRegistry is configured (VITE_TRUST_REGISTRY_ADDRESS is unset and no deployment exists). ' +
        'Trust decisions are unavailable in live mode — switch to demo mode to see labelled DEMO data.',
    );
  }

  /**
   * Feature 4 — aggregated sponsor intelligence for one policy + user.
   *
   * On-chain reads (all via the existing methods, so their fail-closed
   * behaviour carries over): budget, quota, paymaster deposit,
   * `expectedDeposit()` (I1), defender status, and the linked stream's
   * lifecycle when a stream is linked. The history sections reuse
   * listTransactions / listSecurityEvents — unavailable without an
   * indexer. D2 fallback events and detector alerts are unavailable
   * (NO_DETECTOR_FEED): the dashboard has no detector feed.
   */
  async getSponsorIntelligence(policyId: Hex, user: Address): Promise<SponsorIntelligence> {
    this.assertPolicyId(policyId);
    this.assertAddress(user);
    const { paymaster } = this.requireConfigured();
    const [budget, quota, paymasterInfo, defender, history, securityEvents] = await Promise.all([
      this.getBudget(policyId, user),
      this.getQuota(policyId, user),
      this.getPaymasterInfo(),
      this.getDefenderStatus(),
      this.listTransactions(policyId),
      this.listSecurityEvents(policyId),
    ]);

    // I1: the mediated ledger's expectation vs the live EntryPoint
    // deposit. expectedDeposit() is read via the explicit fragment
    // above (it is not in the generated ABI).
    let expectedDeposit: bigint;
    try {
      expectedDeposit = (await this.client.readContract({
        address: paymaster,
        abi: [EXPECTED_DEPOSIT_FN],
        functionName: 'expectedDeposit',
      })) as bigint;
    } catch (err) {
      throw new AdapterError(
        'READ_FAILED',
        `expectedDeposit read failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const i1 = computeI1Status(expectedDeposit, paymasterInfo.deposit);

    // Stream: the quota tells us whether a stream is linked; the
    // controller gives the lifecycle. A failed stream read falls back
    // to the quota flags (summarizeStreamStatus handles lifecycle null).
    let lifecycle: 'NOT_STARTED' | 'ACCRUING' | 'ENDED' | 'PAUSED' | 'CANCELLED' | null = null;
    if (quota.streamId !== null) {
      try {
        lifecycle = (await this.getStream(quota.streamId)).lifecycle;
      } catch {
        lifecycle = null;
      }
    }
    const stream = summarizeStreamStatus(quota, lifecycle);
    const { utilizationPct } = computeBudgetUtilization(budget);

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
      rejectedAttempts: history.unavailableReason
        ? { items: [], unavailableReason: history.unavailableReason }
        : { items: history.items.filter((t) => isRejectedAttempt(t.status)) },
      securityEvents,
      quotaViolations: securityEvents.unavailableReason
        ? { items: [], unavailableReason: securityEvents.unavailableReason }
        : {
            items: securityEvents.items.filter(
              (e) => e.rejectionCode !== undefined && isQuotaViolationCode(e.rejectionCode),
            ),
          },
      fallbackEvents: { items: [], unavailableReason: NO_DETECTOR_FEED },
      detectorAlerts: { items: [], unavailableReason: NO_DETECTOR_FEED },
    };
  }
}

export { PHAROS_ATLANTIC_CHAIN_ID };
