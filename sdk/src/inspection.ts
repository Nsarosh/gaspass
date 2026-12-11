// GasPassInspector — the SDK's read/inspection surface (Phase 6, Sergeant 2).
//
// Reads only: policy, quota, stream, entitlement, defender, paymaster
// liveness, and advisory sponsorship evaluation. No transactions, no
// wallet, no private keys, no deployment. All reads go through viem
// against the real contract ABIs:
// - GasPassRegistry: Sergeant 1's generated `gasPassRegistryAbi`
//   (src/abis.generated.ts — verbatim Foundry output).
// - Paymaster / stream / NFT / defender / EntryPoint: the generated
//   `inspection-abis.generated.ts` (scripts/generate-inspection-abis.mjs
//   — verbatim Foundry output, re-run after any contract change).
// Never hand-written ABIs that can drift from the contracts.
//
// Rejection codes are Sergeant 1's canonical `GasPassErrorCode`
// (src/errors.ts) — the same codes the core client throws. The inspector
// never invents its own codes.
//
// R-1 (cancelled streams): a cancelled stream contributes 0 quota
// (`accruedQuota` reads 0) and a linked-but-cancelled stream does NOT
// make an evaluation ineligible — the op is authorized base-only. Only
// the explicit `isStreamCancelled` read distinguishes "cancelled" (settle
// base-only / revert an in-flight op) from "live but drained" (settle
// normally). The inspector always reads it alongside `accruedQuota`.
//
// Expiry boundary (all three expiry kinds agree): an entitlement /
// policy / authorization is valid THROUGH its expiry second — it expires
// at `expiry + 1` (`block.timestamp > expiry`).

import {
  createPublicClient,
  encodeAbiParameters,
  getAddress,
  http,
  isAddress,
  isHex,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import { getCode } from 'viem/actions';
import { gasPassRegistryAbi } from './abis.generated.js';
import {
  ENTRYPOINT_V07_ADDRESS,
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_ATLANTIC_RPC_URL,
  pharosAtlanticChain,
  type SponsorshipProviderConfig,
} from './config.js';
import {
  CircuitBreakerTrippedError,
  ConfigurationError,
  decodeSponsorshipError,
  EntitlementInvalidError,
  GasBoundExceededError,
  GasPassError,
  GasPassErrorCode,
  InvalidPaymasterDataError,
  MaxSpendPerTxExceededError,
  PaymasterDepositTooLowError,
  PaymasterPausedError,
  PolicyInactiveError,
  QuotaExceededError,
  RateLimitedError,
  SelectorNotAllowedError,
  SponsorBudgetExhaustedError,
  StreamError,
  TargetNotAllowedError,
  UserNotAuthorizedError,
  ValidationError,
} from './errors.js';
import {
  entryPointV07Abi,
  gasPassNftAbi,
  gasPassPaymasterAbi,
  gasStreamControllerAbi,
  selfDefendingControllerAbi,
} from './inspection-abis.generated.js';
import type {
  Authorization,
  DefenderStatus,
  Entitlement,
  EvaluateSponsorshipArgs,
  GasPassConfig,
  PaymasterInfo,
  Policy,
  PolicyInspection,
  PolicyStatus,
  Quota,
  ScopedCall,
  SponsorshipChecklist,
  SponsorshipEvaluation,
  Stream,
  StreamInspection,
} from './types.js';
import { isUnlimitedValue, POLICY_STATUS_NAMES, UNLIMITED } from './types.js';
import { assertAddress, assertBytes32, assertHttpUrl } from './validation.js';

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as Address;
export const ZERO_BYTES32 =
  '0x0000000000000000000000000000000000000000000000000000000000000000' as Hex;

/** Max query window for defender spend/failure rates (1 day, enforced on-chain). */
const MAX_RATE_WINDOW_SECONDS = 86400n;

/** Resolved inspection config (defaults filled; deployment addresses as given). */
export interface ResolvedInspectionConfig {
  registryAddress: Address;
  paymasterAddress: Address | undefined;
  streamControllerAddress: Address | undefined;
  entitlementTokenAddress: Address | undefined;
  defenderAddress: Address | undefined;
  entryPointAddress: Address;
  rpcUrl: string;
  chainId: number;
  bundlerUrl: string | undefined;
  pollIntervalMs: number;
  pollTimeoutMs: number;
}

/**
 * Build an inspection config from Sergeant 1's provider config
 * (src/config.ts), plus the inspection-only addresses the provider does
 * not carry (stream controller, defender, NFT).
 */
export function inspectionConfigFromProvider(
  provider: SponsorshipProviderConfig,
  extras?: {
    streamControllerAddress?: Address | undefined;
    defenderAddress?: Address | undefined;
    entitlementTokenAddress?: Address | undefined;
  },
): GasPassConfig {
  return {
    registryAddress: provider.registryAddress,
    paymasterAddress: provider.paymasterAddress,
    streamControllerAddress: extras?.streamControllerAddress,
    defenderAddress: extras?.defenderAddress,
    entitlementTokenAddress: extras?.entitlementTokenAddress,
    entryPointAddress: provider.entryPointAddress,
    rpcUrl: provider.rpcUrl,
    chainId: provider.chainId,
    bundlerUrl: provider.bundlerUrl,
  };
}

// ---------------------------------------------------------------------------
// Result mappers (contract returns -> shared types)
// ---------------------------------------------------------------------------

// Phase 8.5.84 (S2): shape failures are typed GasPassErrors (code
// UNKNOWN_ERROR), not plain Errors, and address/hex/number checks are
// strict — a 42-char non-hex "address" or a NaN status index used to
// pass these helpers and explode (or mislead) downstream.
function shapeError(what: string): GasPassError {
  return new GasPassError(
    GasPassErrorCode.UNKNOWN_ERROR,
    `GasPass SDK: unexpected ${what} shape from contract read.`,
  );
}

function reqRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw shapeError(what);
  }
  return value as Record<string, unknown>;
}

function reqBigint(value: unknown, what: string): bigint {
  // viem decodes integers of <= 48 bits (e.g. uint48 validityWindow)
  // as JS numbers and wider ints as bigint; the SDK's shared types
  // use bigint throughout, so normalize here.
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  throw shapeError(`${what} (expected bigint, got ${typeof value})`);
}

function reqNumber(value: unknown, what: string): number {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (typeof value === 'bigint' && value >= -9007199254740991n && value <= 9007199254740991n) {
    return Number(value);
  }
  throw shapeError(`${what} (expected integer, got ${typeof value})`);
}

function reqBoolean(value: unknown, what: string): boolean {
  if (typeof value === 'boolean') return value;
  throw shapeError(`${what} (expected boolean, got ${typeof value})`);
}

function reqAddress(value: unknown, what: string): Address {
  if (typeof value === 'string' && isAddress(value)) return getAddress(value);
  throw shapeError(`${what} (expected address, got ${String(value)})`);
}

function reqHex(value: unknown, what: string): Hex {
  if (typeof value === 'string' && isHex(value) && value.length % 2 === 0) return value;
  throw shapeError(`${what} (expected even-length hex, got ${String(value)})`);
}

function reqString(value: unknown, what: string): string {
  if (typeof value === 'string') return value;
  throw shapeError(`${what} (expected string, got ${typeof value})`);
}

function reqAddressArray(value: unknown, what: string): readonly Address[] {
  if (Array.isArray(value)) return value.map((v) => reqAddress(v, what));
  throw shapeError(`${what} (expected address[])`);
}

function reqHexArray(value: unknown, what: string): readonly Hex[] {
  if (Array.isArray(value)) return value.map((v) => reqHex(v, what));
  throw shapeError(`${what} (expected bytes[])`);
}

function field(record: Record<string, unknown>, name: string, what: string): unknown {
  const value = record[name];
  if (value === undefined) {
    throw shapeError(`${what} (missing field ${name})`);
  }
  return value;
}

/** Map a `SponsorshipPolicy` struct return to the shared `Policy` type. */
function toPolicy(raw: unknown): Policy {
  const r = reqRecord(raw, 'SponsorshipPolicy');
  const statusIndex = reqNumber(field(r, 'status', 'SponsorshipPolicy'), 'policy.status');
  const status: PolicyStatus | undefined = POLICY_STATUS_NAMES[statusIndex];
  if (status === undefined) {
    throw shapeError(`policy.status (unknown PolicyStatus index ${statusIndex})`);
  }
  return {
    policyId: reqHex(field(r, 'policyId', 'SponsorshipPolicy'), 'policy.policyId'),
    sponsor: reqAddress(field(r, 'sponsor', 'SponsorshipPolicy'), 'policy.sponsor'),
    paymaster: reqAddress(field(r, 'paymaster', 'SponsorshipPolicy'), 'policy.paymaster'),
    entitlementTokenId: reqBigint(
      field(r, 'entitlementTokenId', 'SponsorshipPolicy'),
      'policy.entitlementTokenId',
    ),
    maxGasPerTx: reqBigint(field(r, 'maxGasPerTx', 'SponsorshipPolicy'), 'policy.maxGasPerTx'),
    maxCallGasLimit: reqBigint(
      field(r, 'maxCallGasLimit', 'SponsorshipPolicy'),
      'policy.maxCallGasLimit',
    ),
    maxVerificationGasLimit: reqBigint(
      field(r, 'maxVerificationGasLimit', 'SponsorshipPolicy'),
      'policy.maxVerificationGasLimit',
    ),
    maxPreVerificationGas: reqBigint(
      field(r, 'maxPreVerificationGas', 'SponsorshipPolicy'),
      'policy.maxPreVerificationGas',
    ),
    maxSpendPerTx: reqBigint(field(r, 'maxSpendPerTx', 'SponsorshipPolicy'), 'policy.maxSpendPerTx'),
    perUserCap: reqBigint(field(r, 'perUserCap', 'SponsorshipPolicy'), 'policy.perUserCap'),
    sponsorBudget: reqBigint(field(r, 'sponsorBudget', 'SponsorshipPolicy'), 'policy.sponsorBudget'),
    txCountCap: reqBigint(field(r, 'txCountCap', 'SponsorshipPolicy'), 'policy.txCountCap'),
    dailyTxLimit: reqBigint(field(r, 'dailyTxLimit', 'SponsorshipPolicy'), 'policy.dailyTxLimit'),
    dailySpendLimit: reqBigint(
      field(r, 'dailySpendLimit', 'SponsorshipPolicy'),
      'policy.dailySpendLimit',
    ),
    windowSeconds: reqBigint(field(r, 'windowSeconds', 'SponsorshipPolicy'), 'policy.windowSeconds'),
    maxTxPerWindow: reqBigint(
      field(r, 'maxTxPerWindow', 'SponsorshipPolicy'),
      'policy.maxTxPerWindow',
    ),
    allowedTargets: reqAddressArray(
      field(r, 'allowedTargets', 'SponsorshipPolicy'),
      'policy.allowedTargets',
    ),
    allowedSelectors: reqHexArray(
      field(r, 'allowedSelectors', 'SponsorshipPolicy'),
      'policy.allowedSelectors',
    ),
    expiry: reqBigint(field(r, 'expiry', 'SponsorshipPolicy'), 'policy.expiry'),
    status,
    requiresReservation: reqBoolean(
      field(r, 'requiresReservation', 'SponsorshipPolicy'),
      'policy.requiresReservation',
    ),
  };
}

/** Map a `Stream` struct return to the shared `Stream` type. */
function toStream(raw: unknown): Stream {
  const r = reqRecord(raw, 'Stream');
  return {
    policyId: reqHex(field(r, 'policyId', 'Stream'), 'stream.policyId'),
    user: reqAddress(field(r, 'user', 'Stream'), 'stream.user'),
    accrualRatePerSecond: reqBigint(
      field(r, 'accrualRatePerSecond', 'Stream'),
      'stream.accrualRatePerSecond',
    ),
    cap: reqBigint(field(r, 'cap', 'Stream'), 'stream.cap'),
    startTime: reqBigint(field(r, 'startTime', 'Stream'), 'stream.startTime'),
    endTime: reqBigint(field(r, 'endTime', 'Stream'), 'stream.endTime'),
    spent: reqBigint(field(r, 'spent', 'Stream'), 'stream.spent'),
    paused: reqBoolean(field(r, 'paused', 'Stream'), 'stream.paused'),
    cancelled: reqBoolean(field(r, 'cancelled', 'Stream'), 'stream.cancelled'),
    pausedAt: reqBigint(field(r, 'pausedAt', 'Stream'), 'stream.pausedAt'),
    totalPaused: reqBigint(field(r, 'totalPaused', 'Stream'), 'stream.totalPaused'),
  };
}

/** Map a `getAuthorization` (granted, expiry) return — object or positional tuple. */
function toAuthorization(raw: unknown): { granted: boolean; expiry: bigint } {
  if (Array.isArray(raw)) {
    return { granted: reqBoolean(raw[0], 'authorization.granted'), expiry: reqBigint(raw[1], 'authorization.expiry') };
  }
  const r = reqRecord(raw, 'Authorization');
  return {
    granted: reqBoolean(field(r, 'granted', 'Authorization'), 'authorization.granted'),
    expiry: reqBigint(field(r, 'expiry', 'Authorization'), 'authorization.expiry'),
  };
}

/** Map an `evaluateSponsorship` (eligible, maxGasLimitAllowed, paymasterData) return. */
function toSponsorshipResult(raw: unknown): {
  eligible: boolean;
  maxGasLimitAllowed: bigint;
  paymasterData: Hex;
} {
  if (Array.isArray(raw)) {
    return {
      eligible: reqBoolean(raw[0], 'evaluateSponsorship.eligible'),
      maxGasLimitAllowed: reqBigint(raw[1], 'evaluateSponsorship.maxGasLimitAllowed'),
      paymasterData: reqHex(raw[2], 'evaluateSponsorship.paymasterData'),
    };
  }
  const r = reqRecord(raw, 'evaluateSponsorship');
  return {
    eligible: reqBoolean(field(r, 'eligible', 'evaluateSponsorship'), 'eligible'),
    maxGasLimitAllowed: reqBigint(
      field(r, 'maxGasLimitAllowed', 'evaluateSponsorship'),
      'maxGasLimitAllowed',
    ),
    paymasterData: reqHex(field(r, 'paymasterData', 'evaluateSponsorship'), 'paymasterData'),
  };
}

function sameAddress(a: Address, b: Address): boolean {
  return getAddress(a).toLowerCase() === getAddress(b).toLowerCase();
}

// ---------------------------------------------------------------------------
// Inspector
// ---------------------------------------------------------------------------

export class GasPassInspector {
  readonly config: ResolvedInspectionConfig;
  readonly client: PublicClient;

  constructor(config: GasPassConfig, client?: PublicClient) {
    if (config === null || typeof config !== 'object') {
      throw new ConfigurationError('GasPassInspector expects a config object.');
    }
    const registryAddress = assertAddress(config.registryAddress, 'registryAddress');
    const paymasterAddress =
      config.paymasterAddress === undefined
        ? undefined
        : assertAddress(config.paymasterAddress, 'paymasterAddress');
    const streamControllerAddress =
      config.streamControllerAddress === undefined
        ? undefined
        : assertAddress(config.streamControllerAddress, 'streamControllerAddress');
    const entitlementTokenAddress =
      config.entitlementTokenAddress === undefined
        ? undefined
        : assertAddress(config.entitlementTokenAddress, 'entitlementTokenAddress');
    const defenderAddress =
      config.defenderAddress === undefined
        ? undefined
        : assertAddress(config.defenderAddress, 'defenderAddress');
    const entryPointAddress =
      config.entryPointAddress === undefined
        ? ENTRYPOINT_V07_ADDRESS
        : assertAddress(config.entryPointAddress, 'entryPointAddress');
    const rpcUrl =
      config.rpcUrl === undefined
        ? PHAROS_ATLANTIC_RPC_URL
        : assertHttpUrl(config.rpcUrl, 'rpcUrl');
    const bundlerUrl =
      config.bundlerUrl === undefined
        ? undefined
        : assertHttpUrl(config.bundlerUrl, 'bundlerUrl');
    const chainId = config.chainId ?? PHAROS_ATLANTIC_CHAIN_ID;
    if (!Number.isSafeInteger(chainId) || chainId <= 0) {
      throw new ConfigurationError(`chainId must be a positive integer, got: ${String(chainId)}.`);
    }
    this.config = {
      registryAddress,
      paymasterAddress,
      streamControllerAddress,
      entitlementTokenAddress,
      defenderAddress,
      entryPointAddress,
      rpcUrl,
      chainId,
      bundlerUrl,
      pollIntervalMs: config.polling?.intervalMs ?? 5000,
      pollTimeoutMs: config.polling?.timeoutMs ?? 300000,
    };
    // Integer validation (Phase 8.5.84, S2): NaN slipped past a
    // `<= 0` check and produced an infinite busy-poll in
    // waitForUserOperation (the same bug class fixed for the bundler
    // receipt wait in Phase 8.5, missed here).
    if (
      !Number.isSafeInteger(this.config.pollIntervalMs) ||
      this.config.pollIntervalMs <= 0 ||
      !Number.isSafeInteger(this.config.pollTimeoutMs) ||
      this.config.pollTimeoutMs <= 0
    ) {
      throw new ConfigurationError('polling interval and timeout must be positive integers (ms).');
    }
    this.client =
      client ??
      createPublicClient({
        chain:
          chainId === PHAROS_ATLANTIC_CHAIN_ID
            ? pharosAtlanticChain
            : { ...pharosAtlanticChain, id: chainId },
        transport: http(rpcUrl),
      });
  }

  // --- helpers -------------------------------------------------------------

  private requirePaymaster(): Address {
    if (this.config.paymasterAddress === undefined) {
      throw new ConfigurationError(
        'paymasterAddress is not configured: this read needs the GasPassPaymaster deployment address.',
      );
    }
    return this.config.paymasterAddress;
  }

  private requireStreamController(): Address {
    if (this.config.streamControllerAddress === undefined) {
      throw new ConfigurationError(
        'streamControllerAddress is not configured: this read needs the GasStreamController deployment address.',
      );
    }
    return this.config.streamControllerAddress;
  }

  private requireDefender(): Address {
    if (this.config.defenderAddress === undefined) {
      throw new ConfigurationError(
        'defenderAddress is not configured: this read needs the SelfDefendingController deployment address.',
      );
    }
    return this.config.defenderAddress;
  }

  /** In-flight `getBlock('latest')` shared by concurrent reads.
   * Composite reads (`evaluateSponsorship`, `getEntitlement`) fan out
   * several expiry derivations at once; without sharing, each issued
   * its own identical RPC. Dedupe is in-flight only — the promise is
   * dropped on settle, so no timestamp is ever served stale beyond
   * the concurrency window that requested it. */
  private inFlightLatestTimestamp: Promise<bigint> | null = null;

  private latestTimestamp(): Promise<bigint> {
    if (this.inFlightLatestTimestamp === null) {
      const pending = this.client
        .getBlock({ blockTag: 'latest' })
        .then((block) => block.timestamp);
      this.inFlightLatestTimestamp = pending;
      const clear = () => {
        if (this.inFlightLatestTimestamp === pending) {
          this.inFlightLatestTimestamp = null;
        }
      };
      pending.then(clear, clear);
    }
    return this.inFlightLatestTimestamp;
  }

  /** Read a view that may revert for "not found" — rethrow as the typed SDK error. */
  private async readOrThrow<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw decodeSponsorshipError(error);
    }
  }

  // --- policy --------------------------------------------------------------

  /** Registry `policyExists`. */
  async policyExists(policyId: Hex): Promise<boolean> {
    assertBytes32(policyId, 'policyId');
    return this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'policyExists',
      args: [policyId],
    });
  }

  /**
   * Registry `getPolicy`, mapped to the shared `Policy` type.
   * Throws a typed `POLICY_NOT_FOUND` error for an unknown ID.
   */
  async getPolicy(policyId: Hex): Promise<Policy> {
    assertBytes32(policyId, 'policyId');
    const raw = await this.readOrThrow(() =>
      this.client.readContract({
        address: this.config.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'getPolicy',
        args: [policyId],
      }),
    );
    return toPolicy(raw);
  }

  /**
   * Policy read plus derived activity/expiry/effective caps.
   * Caps (max gas/tx, per-user cap, sponsor budget), allowlist (targets +
   * selectors), expiry, tx-count cap, daily/window limits, paused/active
   * status — all from the stored struct.
   */
  async inspectPolicy(policyId: Hex): Promise<PolicyInspection> {
    const [policy, active, now] = await Promise.all([
      this.getPolicy(policyId),
      this.isPolicyActive(policyId),
      this.latestTimestamp(),
    ]);
    const expired = policy.expiry !== 0n && now > policy.expiry;
    return {
      policy,
      exists: true,
      active,
      expired,
      effectiveMaxCallGasLimit:
        policy.maxCallGasLimit === 0n ? policy.maxGasPerTx : policy.maxCallGasLimit,
      effectiveMaxVerificationGasLimit:
        policy.maxVerificationGasLimit === 0n
          ? policy.maxGasPerTx
          : policy.maxVerificationGasLimit,
      effectiveMaxPreVerificationGas:
        policy.maxPreVerificationGas === 0n
          ? policy.maxGasPerTx
          : policy.maxPreVerificationGas,
      evaluatedAt: now,
    };
  }

  /** Registry `isPolicyActive`: exists AND status ACTIVE AND not expired. */
  async isPolicyActive(policyId: Hex): Promise<boolean> {
    assertBytes32(policyId, 'policyId');
    return this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'isPolicyActive',
      args: [policyId],
    });
  }

  /** Registry `getAuthorization` + derived expiry flag. SCOPE-BLIND:
   * existence only — a scoped grant's signed target/selector are
   * enforced per operation on-chain (`getAuthorizationForCalls`),
   * not by this read. Never gate sponsorship on this alone. */
  async getAuthorization(policyId: Hex, user: Address): Promise<Authorization> {
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    const [raw, now] = await Promise.all([
      this.client.readContract({
        address: this.config.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'getAuthorization',
        args: [policyId, checkedUser],
      }),
      this.latestTimestamp(),
    ]);
    const { granted, expiry } = toAuthorization(raw);
    return { granted, expiry, expired: expiry !== 0n && now > expiry };
  }

  /** Registry `getAuthorizationForCalls` + derived expiry flag: the
   * PER-OPERATION authorization read. A scoped-grant-only user is
   * granted only when every supplied call matches the grant's signed
   * target AND selector (a registry grant authorizes independently —
   * OR semantics, as on-chain). This is the read to gate sponsorship
   * advice on; `getAuthorization`/`isAuthorized` are scope-blind.
   * Fail-closed locally: an empty call list, a malformed target, or a
   * non-4-byte selector throws `ValidationError` before any RPC —
   * an operation that calls nothing must not ride a scoped grant. */
  async getAuthorizationForCalls(
    policyId: Hex,
    user: Address,
    calls: readonly ScopedCall[],
  ): Promise<Authorization> {
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    if (!Array.isArray(calls) || calls.length === 0) {
      throw new ValidationError(
        'getAuthorizationForCalls requires at least one call: an empty call list never authorizes a scoped grant.',
        { details: { calls: Array.isArray(calls) ? '[]' : typeof calls } },
      );
    }
    const targets = calls.map((call, i) => {
      if (call === null || typeof call !== 'object') {
        throw new ValidationError(`calls[${i}] must be a { target, selector } object.`);
      }
      return assertAddress(call.target, `calls[${i}].target`);
    });
    const selectors = calls.map((call, i) =>
      assertHexSelector(call.selector, `calls[${i}].selector`),
    );
    const [raw, now] = await Promise.all([
      this.client.readContract({
        address: this.config.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'getAuthorizationForCalls',
        args: [policyId, checkedUser, targets, selectors],
      }),
      this.latestTimestamp(),
    ]);
    const { granted, expiry } = toAuthorization(raw);
    return { granted, expiry, expired: expiry !== 0n && now > expiry };
  }

  /** Registry `isAuthorized`: granted, not revoked, and (if set) not expired.
   * SCOPE-BLIND like `getAuthorization` (see above). */
  async isAuthorized(policyId: Hex, user: Address): Promise<boolean> {
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    return this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'isAuthorized',
      args: [policyId, checkedUser],
    });
  }

  // --- quota ---------------------------------------------------------------

  /** Registry `getRemainingBudget` (UNLIMITED when sponsorBudget is 0). */
  async getRemainingBudget(policyId: Hex): Promise<bigint> {
    assertBytes32(policyId, 'policyId');
    return this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'getRemainingBudget',
      args: [policyId],
    });
  }

  /** Registry `getTotalSpent` — the global-cap input across ALL policies. */
  async getTotalSpent(): Promise<bigint> {
    return this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'getTotalSpent',
      args: [],
    });
  }

  /**
   * Linked stream for (policy, user) from the paymaster's `streamOf`
   * mapping. Null when no stream is linked (base quota only) or when no
   * paymaster is configured.
   */
  async getLinkedStream(policyId: Hex, user: Address): Promise<Hex | null> {
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    if (this.config.paymasterAddress === undefined) return null;
    const streamId = await this.client.readContract({
      address: this.config.paymasterAddress,
      abi: gasPassPaymasterAbi,
      functionName: 'streamOf',
      args: [policyId, checkedUser],
    });
    const id = reqHex(streamId, 'streamOf');
    return id === ZERO_BYTES32 ? null : id;
  }

  /**
   * Per-user remaining quota: base remaining + linked-stream accrued
   * (R-1: a cancelled stream contributes 0), sponsor budget remaining,
   * and the daily/window counters. Mirrors the paymaster's
   * `_availableQuota` / `_availableDailySpend` (saturating, unlimited
   * base stays unlimited).
   */
  async getQuota(policyId: Hex, user: Address): Promise<Quota> {
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    const registry = this.config.registryAddress;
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
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getRemainingQuota',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getRemainingBudget',
        args: [policyId],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getRemainingDailySpend',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getRemainingDailyTx',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getRemainingWindowTx',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getUserSpent',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getPolicySpent',
        args: [policyId],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getUserTxCount',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getDailySpent',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getDailyTxCount',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'getWindowTxCount',
        args: [policyId, checkedUser],
      }),
      this.getLinkedStream(policyId, checkedUser),
    ]);

    // Stream component: 0 when no stream is linked, no controller is
    // configured, or the stream cannot be read (fail-closed on the stream
    // component only — the base quota still applies). Phase 8.5
    // (8.5-LOW-2): a failed read is now SURFACED via `streamReadFailed`
    // instead of being swallowed as "live but drained" — the cancelled /
    // paused flags stay false (unknown, not false) and the caller must
    // treat the stream state as unknown.
    let streamAccrued = 0n;
    let streamCancelled = false;
    let streamPaused = false;
    let streamReadFailed = false;
    if (streamId !== null && this.config.streamControllerAddress !== undefined) {
      try {
        const inspection = await this.inspectStream(streamId);
        streamAccrued = inspection.available;
        streamCancelled = inspection.cancelled;
        streamPaused = inspection.paused;
      } catch {
        streamAccrued = 0n;
        streamCancelled = false;
        streamPaused = false;
        streamReadFailed = true;
      }
    }

    const baseUnlimited = isUnlimitedValue(baseRemaining);
    let combinedRemaining: bigint;
    if (baseUnlimited) {
      combinedRemaining = UNLIMITED;
    } else {
      const total = baseRemaining + streamAccrued;
      combinedRemaining = total < baseRemaining ? UNLIMITED : total;
    }
    return {
      policyId,
      user: checkedUser,
      baseRemaining,
      baseUnlimited,
      streamId,
      streamAccrued,
      streamCancelled,
      streamPaused,
      streamReadFailed,
      combinedRemaining,
      sponsorBudgetRemaining,
      sponsorBudgetUnlimited: isUnlimitedValue(sponsorBudgetRemaining),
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
  }

  // --- streams -------------------------------------------------------------

  /**
   * Stream controller `getStream`, mapped to the shared `Stream` type.
   * Throws a typed `STREAM_ERROR` for an unknown stream ID.
   */
  async getStream(streamId: Hex): Promise<Stream> {
    assertBytes32(streamId, 'streamId');
    const controller = this.requireStreamController();
    const raw = await this.readOrThrow(() =>
      this.client.readContract({
        address: controller,
        abi: gasStreamControllerAbi,
        functionName: 'getStream',
        args: [streamId],
      }),
    );
    return toStream(raw);
  }

  /**
   * Stream + live accrued quota, with the R-1 cancellation read.
   * `available` is 0 for a cancelled stream AND for a live stream that
   * accrued nothing — only `cancelled` tells the two apart.
   */
  async inspectStream(streamId: Hex): Promise<StreamInspection> {
    assertBytes32(streamId, 'streamId');
    const controller = this.requireStreamController();
    const [stream, availableRaw, cancelledRaw] = await Promise.all([
      this.getStream(streamId),
      this.readOrThrow(() =>
        this.client.readContract({
          address: controller,
          abi: gasStreamControllerAbi,
          functionName: 'accruedQuota',
          args: [streamId],
        }),
      ),
      this.readOrThrow(() =>
        this.client.readContract({
          address: controller,
          abi: gasStreamControllerAbi,
          functionName: 'isStreamCancelled',
          args: [streamId],
        }),
      ),
    ]);
    const available = reqBigint(availableRaw, 'accruedQuota');
    const cancelled = reqBoolean(cancelledRaw, 'isStreamCancelled');
    return { stream, available, cancelled, paused: stream.paused };
  }

  /**
   * Stream wiring status for (policy, user), mirroring the paymaster's
   * `_streamWiringStatus`: Ok when no stream is linked or the linked
   * stream is fully wired; Cancelled when the linked stream was
   * cancelled (contributes 0 quota, base-only — NOT a failure).
   */
  async getStreamWiringStatus(
    policyId: Hex,
    user: Address,
  ): Promise<
    | 'ok'
    | 'cancelled'
    | 'controller-not-configured'
    | 'controller-invalid'
    | 'spender-not-authorized'
    | 'stream-not-found'
  > {
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    const streamId = await this.getLinkedStream(policyId, checkedUser);
    if (streamId === null) return 'ok';
    const paymaster = this.requirePaymaster();
    if (this.config.streamControllerAddress === undefined) return 'controller-not-configured';
    const controller = this.config.streamControllerAddress;
    const code = await getCode(this.client, { address: controller });
    if (code === undefined || code === '0x') return 'controller-not-configured';
    let cancelled: boolean;
    try {
      const cancelledRaw = await this.client.readContract({
        address: controller,
        abi: gasStreamControllerAbi,
        functionName: 'isStreamCancelled',
        args: [streamId],
      });
      cancelled = reqBoolean(cancelledRaw, 'isStreamCancelled');
    } catch {
      // Pre-R-1 / foreign controller without the read: fall through to
      // the legacy checks, exactly like the paymaster does.
      cancelled = false;
    }
    if (cancelled) return 'cancelled';
    let authorized: boolean;
    try {
      const authorizedRaw = await this.client.readContract({
        address: controller,
        abi: gasStreamControllerAbi,
        functionName: 'authorizedSpenders',
        args: [paymaster],
      });
      authorized = reqBoolean(authorizedRaw, 'authorizedSpenders');
    } catch {
      return 'controller-invalid';
    }
    if (!authorized) return 'spender-not-authorized';
    try {
      await this.client.readContract({
        address: controller,
        abi: gasStreamControllerAbi,
        functionName: 'accruedQuota',
        args: [streamId],
      });
    } catch {
      return 'stream-not-found';
    }
    return 'ok';
  }

  // --- entitlement ---------------------------------------------------------

  /**
   * Entitlement state for a user under a policy. `valid` is the
   * registry's `checkEntitlement` — authoritative — and is false for
   * expired entitlements (Phase 3.1 fix: expiry enforced at sponsorship
   * time, for every holder). Balance + token expiry are reported
   * alongside so callers can tell "no balance" from "expired".
   */
  async getEntitlement(policyId: Hex, user: Address): Promise<Entitlement> {
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    const policy = await this.getPolicy(policyId);
    const required = policy.entitlementTokenId !== 0n;
    const [tokenAddress, valid, auth, now] = await Promise.all([
      this.client.readContract({
        address: this.config.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'entitlementToken',
        args: [],
      }),
      this.client.readContract({
        address: this.config.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'checkEntitlement',
        args: [policyId, checkedUser],
      }),
      this.getAuthorization(policyId, checkedUser),
      this.latestTimestamp(),
    ]);

    let balance = 0n;
    let tokenExpiry = 0n;
    let tokenReadFailed = false;
    if (required && tokenAddress !== ZERO_ADDRESS) {
      // A reverting / codeless token read fails closed here (balance 0,
      // expiry 0) — `valid` above already encodes the registry's verdict.
      try {
        const rawBalance = await this.client.readContract({
          address: tokenAddress,
          abi: gasPassNftAbi,
          functionName: 'balanceOf',
          args: [checkedUser, policy.entitlementTokenId],
        });
        balance = reqBigint(rawBalance, 'balanceOf');
      } catch {
        balance = 0n;
        tokenReadFailed = true;
      }
      try {
        const rawExpiry = await this.client.readContract({
          address: tokenAddress,
          abi: gasPassNftAbi,
          functionName: 'tokenExpiry',
          args: [policy.entitlementTokenId],
        });
        tokenExpiry = reqBigint(rawExpiry, 'tokenExpiry');
      } catch {
        tokenExpiry = 0n;
        tokenReadFailed = true;
      }
    }
    return {
      policyId,
      user: checkedUser,
      required,
      tokenId: policy.entitlementTokenId,
      tokenAddress: tokenAddress === ZERO_ADDRESS ? null : tokenAddress,
      balance,
      tokenExpiry,
      tokenExpired: tokenExpiry !== 0n && now > tokenExpiry,
      authorized: auth.granted && !auth.expired,
      authorizationExpiry: auth.expiry,
      authorizationExpired: auth.expired,
      valid,
      tokenReadFailed,
    };
  }

  // --- paymaster / adapter -------------------------------------------------

  /** Paymaster liveness / funding snapshot (all paymaster views). */
  async getPaymasterInfo(): Promise<PaymasterInfo> {
    const paymaster = this.requirePaymaster();
    const [mechanismId, live, paused, deposit, validityWindow, registry, defender, streamController, entryPoint] =
      await Promise.all([
        this.client.readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'mechanismId',
          args: [],
        }),
        this.client.readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'isLive',
          args: [],
        }),
        this.client.readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'paused',
          args: [],
        }),
        this.client.readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'getDeposit',
          args: [],
        }),
        this.client.readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'validityWindow',
          args: [],
        }),
        this.client.readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'registry',
          args: [],
        }),
        this.client.readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'defender',
          args: [],
        }),
        this.client.readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'streamController',
          args: [],
        }),
        this.client.readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'entryPoint',
          args: [],
        }),
      ]);
    return {
      address: paymaster,
      mechanismId: reqString(mechanismId, 'mechanismId'),
      live: reqBoolean(live, 'isLive'),
      paused: reqBoolean(paused, 'paused'),
      deposit: reqBigint(deposit, 'getDeposit'),
      validityWindow: reqBigint(validityWindow, 'validityWindow'),
      registry: reqAddress(registry, 'registry'),
      defender: reqAddress(defender, 'defender'),
      streamController: reqAddress(streamController, 'streamController'),
      entryPoint: reqAddress(entryPoint, 'entryPoint'),
    };
  }

  /** Paymaster `isLive()`: not paused, registry set, defender (if any) not halted, nonzero deposit. */
  async isSponsorshipLive(): Promise<boolean> {
    const paymaster = this.requirePaymaster();
    const live = await this.client.readContract({
      address: paymaster,
      abi: gasPassPaymasterAbi,
      functionName: 'isLive',
      args: [],
    });
    return reqBoolean(live, 'isLive');
  }

  /** Current EntryPoint deposit backing the paymaster (wei of PHRS). */
  async getPaymasterDeposit(): Promise<bigint> {
    const paymaster = this.requirePaymaster();
    const deposit = await this.client.readContract({
      address: paymaster,
      abi: gasPassPaymasterAbi,
      functionName: 'getDeposit',
      args: [],
    });
    return reqBigint(deposit, 'getDeposit');
  }

  /** EntryPoint `balanceOf` for any account (paymaster deposit when passed the paymaster). */
  async getEntryPointBalance(account: Address): Promise<bigint> {
    const checked = assertAddress(account, 'account');
    const balance = await this.client.readContract({
      address: this.config.entryPointAddress,
      abi: entryPointV07Abi,
      functionName: 'balanceOf',
      args: [checked],
    });
    return reqBigint(balance, 'balanceOf');
  }

  /**
   * Verify on-chain that the configured chain matches and that the
   * configured contract addresses hold code. Read-only; mirrors the
   * core client's `verifyContracts` check for the inspection config.
   */
  async verifyDeployment(): Promise<{
    chainId: number;
    chainMatches: boolean;
    registry: boolean;
    paymaster: boolean | null;
    streamController: boolean | null;
    defender: boolean | null;
    entryPoint: boolean;
  }> {
    const chainId = await this.client.getChainId();
    const hasCode = async (address: Address): Promise<boolean> => {
      const code = await getCode(this.client, { address });
      return code !== undefined && code !== '0x';
    };
    const [registry, entryPoint, paymaster, streamController, defender] = await Promise.all([
      hasCode(this.config.registryAddress),
      hasCode(this.config.entryPointAddress),
      this.config.paymasterAddress === undefined
        ? Promise.resolve(null)
        : hasCode(this.config.paymasterAddress),
      this.config.streamControllerAddress === undefined
        ? Promise.resolve(null)
        : hasCode(this.config.streamControllerAddress),
      this.config.defenderAddress === undefined
        ? Promise.resolve(null)
        : hasCode(this.config.defenderAddress),
    ]);
    return {
      chainId,
      chainMatches: chainId === this.config.chainId,
      registry,
      paymaster,
      streamController,
      defender,
      entryPoint,
    };
  }

  // --- defender ------------------------------------------------------------

  /** SelfDefendingController status snapshot; null when no defender is configured. */
  async getDefenderStatus(): Promise<DefenderStatus | null> {
    if (this.config.defenderAddress === undefined) return null;
    const defender = this.config.defenderAddress;
    const [halted, paused, tripped, reason, trippedAt, globalSpendCap, spendRateThreshold, spendRateWindow, maxAttemptsPerWindow, totalSpent] =
      await Promise.all([
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'isHalted',
          args: [],
        }),
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'isPaused',
          args: [],
        }),
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'isCircuitBreakerTripped',
          args: [],
        }),
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'getCircuitBreakerReason',
          args: [],
        }),
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'getCircuitBreakerTrippedAt',
          args: [],
        }),
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'globalSpendCap',
          args: [],
        }),
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'spendRateThreshold',
          args: [],
        }),
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'spendRateWindow',
          args: [],
        }),
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'maxAttemptsPerWindow',
          args: [],
        }),
        this.client.readContract({
          address: defender,
          abi: selfDefendingControllerAbi,
          functionName: 'getTotalSpent',
          args: [],
        }),
      ]);
    return {
      address: defender,
      halted: reqBoolean(halted, 'isHalted'),
      paused: reqBoolean(paused, 'isPaused'),
      circuitBreakerTripped: reqBoolean(tripped, 'isCircuitBreakerTripped'),
      circuitBreakerReason: reqString(reason, 'getCircuitBreakerReason'),
      circuitBreakerTrippedAt: reqBigint(trippedAt, 'getCircuitBreakerTrippedAt'),
      globalSpendCap: reqBigint(globalSpendCap, 'globalSpendCap'),
      spendRateThreshold: reqBigint(spendRateThreshold, 'spendRateThreshold'),
      spendRateWindow: reqBigint(spendRateWindow, 'spendRateWindow'),
      maxAttemptsPerWindow: reqBigint(maxAttemptsPerWindow, 'maxAttemptsPerWindow'),
      totalSpent: reqBigint(totalSpent, 'getTotalSpent'),
    };
  }

  /**
   * Defender `getSpendRate` (wei per second over the trailing window).
   * Reverts on-chain for window 0 or > 1 day — validated here first.
   */
  async getSpendRate(windowSeconds: bigint): Promise<bigint> {
    const defender = this.requireDefender();
    assertRateWindow(windowSeconds);
    const rate = await this.client.readContract({
      address: defender,
      abi: selfDefendingControllerAbi,
      functionName: 'getSpendRate',
      args: [windowSeconds],
    });
    return reqBigint(rate, 'getSpendRate');
  }

  /** Defender `getFailureRate` (failures per second for one policy). Same window bounds as `getSpendRate`. */
  async getFailureRate(policyId: Hex, windowSeconds: bigint): Promise<bigint> {
    assertBytes32(policyId, 'policyId');
    const defender = this.requireDefender();
    assertRateWindow(windowSeconds);
    const rate = await this.client.readContract({
      address: defender,
      abi: selfDefendingControllerAbi,
      functionName: 'getFailureRate',
      args: [policyId, windowSeconds],
    });
    return reqBigint(rate, 'getFailureRate');
  }

  /**
   * Defender `checkRateLimit` (false when halted, registry unset, or any
   * cap hit). Without a defender, the same caps are evaluated directly
   * against the registry's remaining-count reads (mirrors the
   * paymaster's `_withinRateLimits`).
   */
  async checkRateLimit(policyId: Hex, user: Address): Promise<boolean> {
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    if (this.config.defenderAddress !== undefined) {
      const allowed = await this.client.readContract({
        address: this.config.defenderAddress,
        abi: selfDefendingControllerAbi,
        functionName: 'checkRateLimit',
        args: [policyId, checkedUser],
      });
      return reqBoolean(allowed, 'checkRateLimit');
    }
    const policy = await this.getPolicy(policyId);
    const [userTxCount, dailyTxRemaining, windowTxRemaining] = await Promise.all([
      this.client.readContract({
        address: this.config.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'getUserTxCount',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: this.config.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'getRemainingDailyTx',
        args: [policyId, checkedUser],
      }),
      this.client.readContract({
        address: this.config.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'getRemainingWindowTx',
        args: [policyId, checkedUser],
      }),
    ]);
    if (policy.txCountCap !== 0n && userTxCount >= policy.txCountCap) return false;
    if (policy.dailyTxLimit !== 0n && dailyTxRemaining === 0n) return false;
    if (policy.maxTxPerWindow !== 0n && windowTxRemaining === 0n) return false;
    return true;
  }

  /** Defender `checkQuota` (base registry quota + linked-stream accrued quota, Phase 8.4 follow-up F-8.4-1). True when no defender is configured. */
  async checkDefenderQuota(policyId: Hex, user: Address, worstCaseCost: bigint): Promise<boolean> {
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    assertNonNegativeBigintLocal(worstCaseCost, 'worstCaseCost');
    if (this.config.defenderAddress === undefined) return true;
    const allowed = await this.client.readContract({
      address: this.config.defenderAddress,
      abi: selfDefendingControllerAbi,
      functionName: 'checkQuota',
      args: [policyId, checkedUser, worstCaseCost],
    });
    return reqBoolean(allowed, 'checkQuota');
  }

  /** Defender `checkGlobalCaps`. True when no defender is configured. */
  async checkGlobalCaps(worstCaseCost: bigint): Promise<boolean> {
    assertNonNegativeBigintLocal(worstCaseCost, 'worstCaseCost');
    if (this.config.defenderAddress === undefined) return true;
    const allowed = await this.client.readContract({
      address: this.config.defenderAddress,
      abi: selfDefendingControllerAbi,
      functionName: 'checkGlobalCaps',
      args: [worstCaseCost],
    });
    return reqBoolean(allowed, 'checkGlobalCaps');
  }

  // --- sponsorship evaluation ----------------------------------------------

  /**
   * Advisory sponsorship evaluation for one (user, target, selector,
   * maxGasLimit) under a policy.
   *
   * Runs the paymaster's `evaluateSponsorship` AND the inspector's own
   * per-check breakdown, priced at the LIVE gas price. `rejection` is
   * the first failing check in the paymaster's validation order
   * (ARCHITECTURE.md §2.2), using Sergeant 1's canonical
   * `GasPassErrorCode` — the same code the paymaster's revert would
   * decode to. `rejection` is null when eligible.
   *
   * Caveats (documented, not hidden):
   * - The paymaster's `evaluateSponsorship` skips its cost checks in a
   *   static `eth_call` (`tx.gasprice` is 0 there); the inspector prices
   *   worst-case cost at the live gas price, so it can be stricter.
   * - The inspector prices worst-case cost as `maxGasLimit x gasPrice`
   *   (the doc's formula); validation uses the superset including the
   *   paymaster's own verification/postOp gas, so an op the inspector
   *   calls eligible can still be rejected on `MAX_SPEND_PER_TX_EXCEEDED`
   *   at validation.
   * - This is advisory only — it never substitutes for
   *   `validatePaymasterUserOp`, and it cannot see the
   *   validation-vs-inclusion race (quota checked at validation,
   *   deducted in postOp).
   */
  async evaluateSponsorship(args: EvaluateSponsorshipArgs): Promise<SponsorshipEvaluation> {
    if (args === null || typeof args !== 'object') {
      throw new ValidationError('evaluateSponsorship expects an args object.');
    }
    const policyId = assertBytes32(args.policyId, 'policyId');
    const user = assertAddress(args.user, 'user');
    const target = assertAddress(args.target, 'target');
    const selector = assertHexSelector(args.selector, 'selector');
    assertNonNegativeBigintLocal(args.maxGasLimit, 'maxGasLimit');
    if (args.maxGasLimit === 0n) {
      throw new ValidationError('maxGasLimit must be greater than 0.', {
        details: { maxGasLimit: '0' },
      });
    }
    // A negative gas price would price worst-case cost below zero
    // and report almost anything eligible (Phase 8.5.84, S2).
    if (args.gasPrice !== undefined) assertNonNegativeBigintLocal(args.gasPrice, 'gasPrice');
    const paymaster = this.requirePaymaster();

    const context = encodeAbiParameters([{ type: 'bytes32' }], [policyId]);
    // ADVISORY-ONLY LEGACY OUTPUT (Phase 8.3): `evaluateSponsorship`
    // returns 32-byte `abi.encode(policyId)` — no `validUntil`
    // anchor — and this inspector result carries that value through
    // unchanged. It is never fed into a UserOp build path: the
    // UserOp's `paymasterData` is the 64-byte
    // `abi.encode(policyId, validUntil)` built by `encodePaymasterData`
    // in userOp.ts. The contract documents the same split
    // (GasPassPaymaster.sol:828-838).
    const paymasterData = context;

    // The policy read throws POLICY_NOT_FOUND for an unknown ID — turn
    // it into an ineligible evaluation instead of a throw.
    let policy: Policy;
    try {
      policy = await this.getPolicy(policyId);
    } catch (error) {
      if (error instanceof GasPassError && error.code === GasPassErrorCode.POLICY_NOT_FOUND) {
        const rejection = new PolicyInactiveError(
          `Policy ${policyId} does not exist in the registry.`,
          GasPassErrorCode.POLICY_NOT_FOUND,
          { details: { policyId } },
        );
        return this.evaluationResult({
          args: { policyId, user, target, selector, maxGasLimit: args.maxGasLimit },
          eligible: false,
          maxGasLimitAllowed: 0n,
          paymasterData,
          worstCaseCost: 0n,
          gasPrice: 0n,
          rejection,
          checks: emptyChecklist(),
        });
      }
      throw error;
    }

    const [
      now,
      active,
      auth,
      entitlement,
      quota,
      budgetRemaining,
      gasPrice,
      adapter,
      paymasterInfo,
      defenderStatus,
      wiring,
    ] = await Promise.all([
      this.latestTimestamp(),
      this.isPolicyActive(policyId),
      // Per-operation scope binding (not the scope-blind existence
      // read): a scoped-grant-only user evaluating an out-of-scope
      // target/selector must read authorized=false here, matching
      // paymaster validation — otherwise the checklist said
      // authorized=true and the rejection degraded to UNKNOWN_ERROR.
      this.getAuthorizationForCalls(policyId, user, [{ target, selector }]),
      this.getEntitlement(policyId, user),
      this.getQuota(policyId, user),
      this.getRemainingBudget(policyId),
      args.gasPrice === undefined
        ? this.client.getGasPrice()
        : Promise.resolve(args.gasPrice),
      this.client
        .readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'evaluateSponsorship',
          args: [user, target, selector, args.maxGasLimit, context],
        })
        .then(toSponsorshipResult),
      this.getPaymasterInfo(),
      this.getDefenderStatus(),
      this.getStreamWiringStatus(policyId, user),
    ]);

    const worstCaseCost = args.maxGasLimit * gasPrice;
    const expired = policy.expiry !== 0n && now > policy.expiry;
    const protectedTarget =
      sameAddress(target, paymaster) ||
      sameAddress(target, this.config.registryAddress) ||
      sameAddress(target, this.config.entryPointAddress) ||
      (this.config.streamControllerAddress !== undefined &&
        sameAddress(target, this.config.streamControllerAddress));
    const allowlisted =
      !protectedTarget &&
      policy.allowedTargets.some((t) => sameAddress(t, target)) &&
      policy.allowedSelectors.some((s) => s.toLowerCase() === selector.toLowerCase());

    // Daily spend available for validation: the registry's daily
    // remaining alone (Phase 8.5, 8.5-LOW-10 — mirrors the
    // paymaster's `_availableDailySpend`). The stream portion of a
    // spend now consumes the daily ledger at settlement, so the
    // daily remaining already reflects stream spend; adding stream
    // accrued here again would double-count it and overstate the
    // daily remaining.
    const dailyAvailable = quota.dailySpendRemaining;

    const [rateLimitOk, defenderQuotaOk, globalCapsOk] = await Promise.all([
      this.checkRateLimit(policyId, user),
      this.checkDefenderQuota(policyId, user, worstCaseCost),
      this.checkGlobalCaps(worstCaseCost),
    ]);

    const checks: SponsorshipChecklist = {
      paymasterLive: paymasterInfo.live,
      policyActive: active,
      authorized: auth.granted && !auth.expired,
      entitlementValid: entitlement.valid,
      allowlisted,
      withinGasBound: args.maxGasLimit <= policy.maxGasPerTx,
      withinSpendBound:
        policy.maxSpendPerTx === 0n || worstCaseCost <= policy.maxSpendPerTx,
      quotaSufficient: worstCaseCost <= quota.combinedRemaining,
      budgetSufficient: worstCaseCost <= budgetRemaining,
      rateLimitOk,
      defenderOk: defenderStatus === null || !defenderStatus.halted,
      streamWiringOk: wiring === 'ok' || wiring === 'cancelled',
    };

    // First failing check in the paymaster's validation order.
    let rejection: GasPassError | null = null;
    if (paymasterInfo.paused) {
      rejection = new PaymasterPausedError('The GasPass paymaster is paused; all sponsorship is halted.');
    } else if (defenderStatus !== null && defenderStatus.halted) {
      rejection = new CircuitBreakerTrippedError(
        defenderStatus.circuitBreakerTripped
          ? `The circuit breaker is tripped (${defenderStatus.circuitBreakerReason}); it latches until an admin resets it.`
          : 'The SelfDefendingController is paused; all sponsorship is halted.',
      );
    } else if (paymasterInfo.deposit === 0n) {
      rejection = new PaymasterDepositTooLowError(
        'The paymaster EntryPoint deposit is zero, so it cannot sponsor anything (AA31).',
      );
    } else if (policy.status === 'REVOKED') {
      rejection = new PolicyInactiveError(
        `Policy ${policyId} was revoked. Revocation is terminal.`,
        GasPassErrorCode.POLICY_INACTIVE,
        { details: { policyId } },
      );
    } else if (policy.status === 'PAUSED') {
      rejection = new PolicyInactiveError(
        `Policy ${policyId} is paused by its sponsor or an admin.`,
        GasPassErrorCode.POLICY_INACTIVE,
        { details: { policyId } },
      );
    } else if (expired) {
      rejection = new PolicyInactiveError(
        `Policy ${policyId} has passed its expiry timestamp.`,
        GasPassErrorCode.POLICY_EXPIRED,
        { details: { policyId } },
      );
    } else if (!active) {
      rejection = new PolicyInactiveError(
        `Policy ${policyId} is not active (status ${policy.status}).`,
        GasPassErrorCode.POLICY_INACTIVE,
        { details: { policyId } },
      );
    } else if (!sameAddress(policy.paymaster, paymaster)) {
      rejection = new InvalidPaymasterDataError(
        `Policy ${policyId} is bound to paymaster ${policy.paymaster}, not this paymaster (${paymaster}).`,
        { details: { policyId, expected: paymaster, actual: policy.paymaster } },
      );
    } else if (!checks.authorized) {
      rejection = new UserNotAuthorizedError(
        auth.expired
          ? `User ${user} is not authorized under policy ${policyId}: the authorization expired at ${auth.expiry.toString()}.`
          : `User ${user} is not authorized under policy ${policyId} for target ${target} selector ${selector} (no grant, revoked, or the scoped grant does not cover this call).`,
        { details: { policyId, user } },
      );
    } else if (!checks.entitlementValid) {
      rejection = new EntitlementInvalidError(
        entitlement.tokenExpired
          ? `User ${user} holds the entitlement for policy ${policyId}, but the token type expired at ${entitlement.tokenExpiry.toString()} — expired entitlements never authorize sponsorship.`
          : `User ${user} does not currently hold a valid entitlement for policy ${policyId} (missing, or transferred away).`,
        { details: { policyId, user } },
      );
    } else if (protectedTarget) {
      rejection = new TargetNotAllowedError(
        `Call target ${target} is a protected contract (paymaster, registry, EntryPoint, or stream controller) and can never be allowlisted.`,
        { details: { target } },
      );
    } else if (!allowlisted) {
      const targetOk = policy.allowedTargets.some((t) => sameAddress(t, target));
      rejection = targetOk
        ? new SelectorNotAllowedError(
            `Function selector ${selector} is not allowlisted under policy ${policyId}.`,
            { details: { selector } },
          )
        : new TargetNotAllowedError(
            `Call target ${target} is not allowlisted under policy ${policyId}.`,
            { details: { target } },
          );
    } else if (!checks.withinGasBound) {
      rejection = new GasBoundExceededError(
        `Total declared gas limit ${args.maxGasLimit.toString()} exceeds the policy's maxGasPerTx ${policy.maxGasPerTx.toString()}. On Pharos the sponsor is charged by gas_limit, so the bound is enforced on declared limits.`,
        { details: { totalGasLimit: args.maxGasLimit, maxGasPerTx: policy.maxGasPerTx } },
      );
    } else if (!checks.withinSpendBound) {
      rejection = new MaxSpendPerTxExceededError(
        `Worst-case cost ${worstCaseCost.toString()} wei exceeds the policy's maxSpendPerTx ${policy.maxSpendPerTx.toString()} wei.`,
        { details: { worstCaseCost, maxSpendPerTx: policy.maxSpendPerTx } },
      );
    } else if (!checks.quotaSufficient) {
      rejection = new QuotaExceededError(
        `Worst-case cost ${worstCaseCost.toString()} wei exceeds the user's remaining quota ${quota.combinedRemaining.toString()} wei under this policy.`,
        GasPassErrorCode.QUOTA_EXCEEDED,
        { details: { worstCaseCost, available: quota.combinedRemaining } },
      );
    } else if (worstCaseCost > dailyAvailable) {
      rejection = new QuotaExceededError(
        `Worst-case cost ${worstCaseCost.toString()} wei exceeds the user's remaining daily spend ${dailyAvailable.toString()} wei under this policy.`,
        GasPassErrorCode.DAILY_SPEND_EXCEEDED,
        { details: { worstCaseCost, available: dailyAvailable } },
      );
    } else if (!defenderQuotaOk) {
      rejection = new QuotaExceededError(
        `The SelfDefendingController's independent quota check failed for user ${user} under policy ${policyId}.`,
        GasPassErrorCode.QUOTA_EXCEEDED,
        { details: { policyId, user } },
      );
    } else if (!checks.budgetSufficient) {
      rejection = new SponsorBudgetExhaustedError(
        `Worst-case cost ${worstCaseCost.toString()} wei exceeds the sponsor's remaining budget ${budgetRemaining.toString()} wei for this policy.`,
        { details: { worstCaseCost, available: budgetRemaining } },
      );
    } else if (!globalCapsOk) {
      rejection = new SponsorBudgetExhaustedError(
        `Worst-case cost ${worstCaseCost.toString()} wei exceeds the system's global spend cap.`,
        { details: { worstCaseCost } },
      );
    } else if (!rateLimitOk) {
      rejection = new RateLimitedError(
        `User ${user} is rate-limited under policy ${policyId} (tx-count / time-window cap).`,
        { details: { policyId, user } },
      );
    } else if (wiring === 'controller-not-configured') {
      rejection = new StreamError(
        'A stream is linked for this user, but no stream controller is configured on the paymaster.',
      );
    } else if (wiring === 'controller-invalid') {
      rejection = new StreamError('The configured stream controller has no code or is not a valid stream controller.');
    } else if (wiring === 'spender-not-authorized') {
      rejection = new StreamError(
        'The paymaster is not an authorized spender on the stream controller (the setSpender(paymaster, true) wiring step was missed or revoked).',
      );
    } else if (wiring === 'stream-not-found') {
      rejection = new StreamError('The stream linked for this user does not exist or cannot be read.');
    }

    // The adapter's own verdict: if it says ineligible and no checklist
    // check failed, report it as unknown (should not happen — the
    // checklist mirrors the adapter's checks).
    const eligible = rejection === null && adapter.eligible;
    if (!adapter.eligible && rejection === null) {
      rejection = new GasPassError(
        GasPassErrorCode.UNKNOWN_ERROR,
        'The paymaster reports this call ineligible, but no individual check failed. Treat as ineligible.',
      );
    }

    return this.evaluationResult({
      args: { policyId, user, target, selector, maxGasLimit: args.maxGasLimit },
      eligible,
      maxGasLimitAllowed: adapter.maxGasLimitAllowed,
      paymasterData: adapter.paymasterData,
      worstCaseCost,
      gasPrice,
      rejection,
      checks,
    });
  }

  private evaluationResult(input: {
    args: EvaluateSponsorshipArgs;
    eligible: boolean;
    maxGasLimitAllowed: bigint;
    paymasterData: Hex;
    worstCaseCost: bigint;
    gasPrice: bigint;
    rejection: GasPassError | null;
    checks: SponsorshipChecklist;
  }): SponsorshipEvaluation {
    return {
      eligible: input.eligible,
      maxGasLimitAllowed: input.maxGasLimitAllowed,
      paymasterData: input.paymasterData,
      policyId: input.args.policyId,
      user: input.args.user,
      target: input.args.target,
      selector: input.args.selector,
      maxGasLimit: input.args.maxGasLimit,
      worstCaseCost: input.worstCaseCost,
      gasPrice: input.gasPrice,
      rejection: input.rejection === null ? null : input.rejection.code,
      rejectionMessage: input.rejection === null ? null : input.rejection.message,
      checks: input.checks,
    };
  }
}

// ---------------------------------------------------------------------------
// Local validation helpers
// ---------------------------------------------------------------------------

function assertRateWindow(windowSeconds: bigint): void {
  if (windowSeconds <= 0n || windowSeconds > MAX_RATE_WINDOW_SECONDS) {
    throw new ValidationError(
      `windowSeconds must be > 0 and <= 86400 (1 day) — the defender reverts otherwise; got ${windowSeconds.toString()}.`,
      { details: { windowSeconds: windowSeconds.toString() } },
    );
  }
}

function assertNonNegativeBigintLocal(value: unknown, name: string): bigint {
  if (typeof value !== 'bigint' || value < 0n) {
    throw new ValidationError(`${name} must be a non-negative bigint, got ${String(value)}.`, {
      details: { [name]: String(value) },
    });
  }
  return value;
}

function assertHexSelector(value: unknown, name: string): Hex {
  // isHex matters (Phase 8.5.84, S2): '0xZZZZZZZZ' has the right
  // length and prefix but is not a selector.
  if (typeof value !== 'string' || !isHex(value) || value.length !== 10) {
    throw new ValidationError(
      `${name} must be a 4-byte function selector (0x + 8 hex characters), got: ${typeof value === 'string' ? value : typeof value}.`,
      { details: { [name]: value } },
    );
  }
  return value as Hex;
}

function emptyChecklist(): SponsorshipChecklist {
  return {
    paymasterLive: false,
    policyActive: false,
    authorized: false,
    entitlementValid: false,
    allowlisted: false,
    withinGasBound: false,
    withinSpendBound: false,
    quotaSufficient: false,
    budgetSufficient: false,
    rateLimitOk: false,
    defenderOk: false,
    streamWiringOk: false,
  };
}
