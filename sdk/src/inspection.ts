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
// Round 24 (inspection read integrity): every scalar read is shape-
// checked (boolean / uint256 / address / bytes32 — a truthy string or a
// negative "remaining quota" from a buggy or hostile RPC is refused,
// never coerced), struct reads must satisfy the contracts' own
// creation invariants, identity reads must match what was asked for
// (policyId, paymaster wiring, adapter paymasterData), and
// contradictory read pairs (active-but-expired, cancelled-but-funded,
// live-but-paused, halted-but-neither-paused-nor-tripped) are refused
// as unknown instead of being reported as fact. A PAUSED stream
// contributes 0 to combined quota, mirroring the paymaster's
// `_availableQuota` (R-23 D1: `accruedQuota` still returns the
// checkpointed amount for a paused stream, but validation admits
// base-only — counting it here overstated spendable quota).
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
import {
  assertAddress,
  assertBytes32,
  assertHttpUrl,
  assertNonZeroAddress,
  MAX_TIMER_TIMEOUT_MS,
  describeUnknownKey,
} from './validation.js';
import { warnLegacyScopeBlindRead } from './topology.js';

/** The zero address: unset or unconfigured address slots read back as this value. */
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as Address;
/** The zero bytes32: never a registry-assigned policy or stream ID. */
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

const UINT256_MAX = 2n ** 256n - 1n;

function reqBigint(value: unknown, what: string): bigint {
  // viem decodes integers of <= 48 bits (e.g. uint48 validityWindow)
  // as JS numbers and wider ints as bigint; the SDK's shared types
  // use bigint throughout, so normalize here. Every field read
  // through this helper is a uint256 on-chain, so a negative or
  // above-uint256 value cannot have come from the contract — it is
  // a buggy/hostile RPC and is refused, never clamped (a negative
  // "remaining quota" or gas price would invert every comparison
  // downstream).
  if (typeof value === 'bigint' && value >= 0n && value <= UINT256_MAX) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  throw shapeError(`${what} (expected uint256, got ${typeof value})`);
}

function reqBytes32(value: unknown, what: string): Hex {
  if (typeof value === 'string' && isHex(value) && value.length === 66) return value;
  throw shapeError(`${what} (expected bytes32, got ${typeof value === 'string' ? `a string of length ${value.length}` : typeof value})`);
}

function reqNonZeroAddress(value: unknown, what: string): Address {
  const address = reqAddress(value, what);
  if (address === ZERO_ADDRESS) {
    throw shapeError(`${what} (zero address where the contract requires a real one)`);
  }
  return address;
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
  throw shapeError(`${what} (expected address, got ${typeof value === 'string' ? `a string of length ${value.length}` : typeof value})`);
}

function reqHex(value: unknown, what: string): Hex {
  if (typeof value === 'string' && isHex(value) && value.length % 2 === 0) return value;
  throw shapeError(`${what} (expected even-length hex, got ${typeof value === 'string' ? `a string of length ${value.length}` : typeof value})`);
}

function reqString(value: unknown, what: string): string {
  if (typeof value === 'string') return value;
  throw shapeError(`${what} (expected string, got ${typeof value})`);
}

function reqAddressArray(value: unknown, what: string): readonly Address[] {
  // SponsorshipPolicy._validateAllowlist: <= 64 entries, no zero
  // entries, no duplicates — a read violating that did not come
  // from a policy this registry could have stored.
  if (!Array.isArray(value) || value.length > 64) {
    throw shapeError(`${what} (expected address[] of at most 64 entries)`);
  }
  const addresses = value.map((v) => reqNonZeroAddress(v, what));
  if (new Set(addresses.map((a) => a.toLowerCase())).size !== addresses.length) {
    throw shapeError(`${what} (duplicate allowlist entries)`);
  }
  return addresses;
}

function reqSelectorArray(value: unknown, what: string): readonly Hex[] {
  if (!Array.isArray(value) || value.length > 64) {
    throw shapeError(`${what} (expected bytes4[] of at most 64 entries)`);
  }
  const selectors = value.map((v) => {
    if (typeof v !== 'string' || !isHex(v) || v.length !== 10 || v === '0x00000000') {
      throw shapeError(`${what} (expected non-zero 4-byte selectors, got ${typeof v === 'string' ? `a string of length ${v.length}` : typeof v})`);
    }
    return v;
  });
  if (new Set(selectors.map((x) => x.toLowerCase())).size !== selectors.length) {
    throw shapeError(`${what} (duplicate allowlist entries)`);
  }
  return selectors;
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
  const policy: Policy = {
    policyId: reqBytes32(field(r, 'policyId', 'SponsorshipPolicy'), 'policy.policyId'),
    sponsor: reqNonZeroAddress(field(r, 'sponsor', 'SponsorshipPolicy'), 'policy.sponsor'),
    paymaster: reqNonZeroAddress(field(r, 'paymaster', 'SponsorshipPolicy'), 'policy.paymaster'),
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
    allowedSelectors: reqSelectorArray(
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
  // SponsorshipPolicy.validate invariants, enforced at create/update:
  // a stored policy violating them cannot exist on-chain.
  if (policy.policyId === ZERO_BYTES32) throw shapeError('policy.policyId (zero policy id)');
  if (policy.maxGasPerTx === 0n) throw shapeError('policy.maxGasPerTx (zero gas bound)');
  if (
    policy.maxCallGasLimit > policy.maxGasPerTx ||
    policy.maxVerificationGasLimit > policy.maxGasPerTx ||
    policy.maxPreVerificationGas > policy.maxGasPerTx
  ) {
    throw shapeError('policy component gas cap above maxGasPerTx');
  }
  if (policy.maxTxPerWindow > 0n && policy.windowSeconds === 0n) {
    throw shapeError('policy window limit without a window length');
  }
  return policy;
}

/** Map a `Stream` struct return to the shared `Stream` type. */
function toStream(raw: unknown): Stream {
  const r = reqRecord(raw, 'Stream');
  const stream: Stream = {
    policyId: reqBytes32(field(r, 'policyId', 'Stream'), 'stream.policyId'),
    user: reqNonZeroAddress(field(r, 'user', 'Stream'), 'stream.user'),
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
  // GasStreamController.createStream / pause invariants: cap and
  // rate are non-zero, the window is non-empty, spent never exceeds
  // the cap it was debited against, and pausedAt is set exactly
  // while paused.
  if (stream.cap === 0n) throw shapeError('stream.cap (zero cap)');
  if (stream.accrualRatePerSecond === 0n) throw shapeError('stream.accrualRatePerSecond (zero rate)');
  if (stream.endTime <= stream.startTime) throw shapeError('stream time window (endTime <= startTime)');
  if (stream.spent > stream.cap) throw shapeError('stream.spent above cap');
  if (stream.paused !== (stream.pausedAt !== 0n)) {
    throw shapeError('stream paused/pausedAt contradiction');
  }
  return stream;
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

/** Read-only inspector for a GasPass deployment: policy, authorization, stream, quota, defender and sponsorship-eligibility reads over RPC, with malformed chain data rejected rather than coerced. */
export class GasPassInspector {
  readonly config: ResolvedInspectionConfig;
  readonly client: PublicClient;

  constructor(config: GasPassConfig, client?: PublicClient) {
    if (config === null || typeof config !== 'object' || Array.isArray(config)) {
      throw new ConfigurationError('GasPassInspector expects a config object.');
    }
    // Typo guard (Rounds 15/18/19 pattern): an unknown key is a
    // misspelled option that would otherwise be silently ignored —
    // e.g. `paymasterAdress` leaving paymaster reads unconfigured.
    const KNOWN_CONFIG_KEYS = [
      'registryAddress', 'paymasterAddress', 'streamControllerAddress',
      'entitlementTokenAddress', 'defenderAddress', 'entryPointAddress',
      'rpcUrl', 'chainId', 'bundlerUrl', 'polling',
    ];
    for (const key of Object.keys(config)) {
      if (!KNOWN_CONFIG_KEYS.includes(key)) {
        throw new ConfigurationError(
          `GasPassInspector config has unknown option ${describeUnknownKey(key)} (allowed: ${KNOWN_CONFIG_KEYS.join(', ')}); refusing to silently ignore it — check for a typo.`,
        );
      }
    }
    if (config.polling !== undefined) {
      if (config.polling === null || typeof config.polling !== 'object' || Array.isArray(config.polling)) {
        throw new ConfigurationError('polling must be an { intervalMs, timeoutMs } object.');
      }
      for (const key of Object.keys(config.polling)) {
        if (key !== 'intervalMs' && key !== 'timeoutMs') {
          throw new ConfigurationError(
            `polling has unknown option ${describeUnknownKey(key)} (allowed: intervalMs, timeoutMs); refusing to silently ignore it — check for a typo.`,
          );
        }
      }
    }
    const registryAddress = assertNonZeroAddress(config.registryAddress, 'registryAddress');
    const paymasterAddress =
      config.paymasterAddress === undefined
        ? undefined
        : assertNonZeroAddress(config.paymasterAddress, 'paymasterAddress');
    const streamControllerAddress =
      config.streamControllerAddress === undefined
        ? undefined
        : assertNonZeroAddress(config.streamControllerAddress, 'streamControllerAddress');
    const entitlementTokenAddress =
      config.entitlementTokenAddress === undefined
        ? undefined
        : assertNonZeroAddress(config.entitlementTokenAddress, 'entitlementTokenAddress');
    const defenderAddress =
      config.defenderAddress === undefined
        ? undefined
        : assertNonZeroAddress(config.defenderAddress, 'defenderAddress');
    const entryPointAddress =
      config.entryPointAddress === undefined
        ? ENTRYPOINT_V07_ADDRESS
        : assertNonZeroAddress(config.entryPointAddress, 'entryPointAddress');
    // Distinct-role addresses (A-Z S1, same rule as resolveConfig):
    // one deployment cannot be registry and paymaster (etc.) at
    // once; equality is a copy-paste mistake that would read the
    // wrong contract under a trusted label.
    const roleAddresses: Array<[string, string | undefined]> = [
      ['registryAddress', registryAddress],
      ['paymasterAddress', paymasterAddress],
      ['streamControllerAddress', streamControllerAddress],
      ['entitlementTokenAddress', entitlementTokenAddress],
      ['defenderAddress', defenderAddress],
      ['entryPointAddress', entryPointAddress],
    ];
    for (let i = 0; i < roleAddresses.length; i++) {
      for (let j = i + 1; j < roleAddresses.length; j++) {
        const [nameA, addrA] = roleAddresses[i]!;
        const [nameB, addrB] = roleAddresses[j]!;
        if (addrA !== undefined && addrB !== undefined && addrA.toLowerCase() === addrB.toLowerCase()) {
          throw new ConfigurationError(
            `${nameA} and ${nameB} are the same address (${addrA}); each role is a distinct deployment — check for a copy-paste mistake.`,
          );
        }
      }
    }
    const chainId = config.chainId === undefined ? PHAROS_ATLANTIC_CHAIN_ID : config.chainId;
    if (!Number.isSafeInteger(chainId) || chainId <= 0) {
      throw new ConfigurationError(`chainId must be a positive integer, got: ${typeof chainId === 'number' ? String(chainId) : typeof chainId}.`);
    }
    // Wrong-chain default (deep hunt): non-Atlantic chainId with no
    // rpcUrl read Atlantic state under another chain's identity.
    if (chainId !== PHAROS_ATLANTIC_CHAIN_ID && config.rpcUrl === undefined && client === undefined) {
      throw new ConfigurationError(
        `rpcUrl is required for non-Atlantic chainId ${chainId}; the Atlantic RPC default must not serve another chain.`,
      );
    }
    const rpcUrl =
      config.rpcUrl === undefined
        ? PHAROS_ATLANTIC_RPC_URL
        : assertHttpUrl(config.rpcUrl, 'rpcUrl');
    const bundlerUrl =
      config.bundlerUrl === undefined
        ? undefined
        : assertHttpUrl(config.bundlerUrl, 'bundlerUrl');
    // Frozen (deep hunt): inspector.config is public; mutating it
    // repointed every later read at unvalidated addresses.
    this.config = Object.freeze({
      registryAddress,
      paymasterAddress,
      streamControllerAddress,
      entitlementTokenAddress,
      defenderAddress,
      entryPointAddress,
      rpcUrl,
      chainId,
      bundlerUrl,
      pollIntervalMs: config.polling?.intervalMs === undefined ? 5000 : config.polling.intervalMs,
      pollTimeoutMs: config.polling?.timeoutMs === undefined ? 300000 : config.polling.timeoutMs,
    });
    // Integer validation (Phase 8.5.84, S2): NaN slipped past a
    // `<= 0` check and produced an infinite busy-poll in
    // waitForUserOperation (the same bug class fixed for the bundler
    // receipt wait in Phase 8.5, missed here).
    if (
      !Number.isSafeInteger(this.config.pollIntervalMs) ||
      this.config.pollIntervalMs <= 0 ||
      this.config.pollIntervalMs > MAX_TIMER_TIMEOUT_MS ||
      !Number.isSafeInteger(this.config.pollTimeoutMs) ||
      this.config.pollTimeoutMs <= 0 ||
      this.config.pollTimeoutMs > MAX_TIMER_TIMEOUT_MS
    ) {
      // Upper bound (A-Z S1): these values feed platform timers in
      // the poll loops; above 2^31-1 Node clamps the delay to 1 ms,
      // silently inverting the caller's timeout — same rule the
      // bundler/config/wallet-send-calls timeouts already enforce.
      throw new ConfigurationError(
        `polling interval and timeout must be positive integers (ms) no greater than ${MAX_TIMER_TIMEOUT_MS}.`,
      );
    }
    this.client =
      client ??
      createPublicClient({
        chain:
          chainId === PHAROS_ATLANTIC_CHAIN_ID
            ? pharosAtlanticChain
            : {
                ...pharosAtlanticChain,
                id: chainId,
                name: `Chain ${chainId}`,
                rpcUrls: { default: { http: [rpcUrl] } },
              },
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
        .then((block) => reqBigint(block?.timestamp, 'latest block timestamp'));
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
    const exists = await this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'policyExists',
      args: [policyId],
    });
    return reqBoolean(exists, 'policyExists');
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
    const policy = toPolicy(raw);
    // Identity: the registry must answer for the policy that was
    // asked about — a foreign policy struct (buggy/hostile RPC, or
    // a registry answering a different mapping slot) must never be
    // reported as this policy's caps/allowlist.
    if (policy.policyId.toLowerCase() !== policyId.toLowerCase()) {
      throw shapeError(
        `getPolicy identity (asked for ${policyId}, registry answered ${policy.policyId})`,
      );
    }
    return policy;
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
    // isPolicyActive is exists AND ACTIVE AND not expired on-chain;
    // an "active" answer contradicting the struct is unknown, not
    // active.
    if (active && (expired || policy.status !== 'ACTIVE')) {
      throw shapeError(
        `isPolicyActive contradiction (active=true but status=${policy.status}, expired=${expired})`,
      );
    }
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
    const active = await this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'isPolicyActive',
      args: [policyId],
    });
    return reqBoolean(active, 'isPolicyActive');
  }

  /** Registry `getAuthorization` + derived expiry flag. SCOPE-BLIND:
   * existence only — a scoped grant's signed target/selector are
   * enforced per operation on-chain (`getAuthorizationForCalls`),
   * not by this read. Never gate sponsorship on this alone.
   * @deprecated Legacy scope-blind read; use `getAuthorizationForCalls`. */
  async getAuthorization(policyId: Hex, user: Address): Promise<Authorization> {
    warnLegacyScopeBlindRead('getAuthorization');
    return this.getAuthorizationInternal(policyId, user);
  }

  /**
   * Scope-blind existence read WITHOUT the deprecation warning, for
   * SDK-internal composition (e.g. `getEntitlement`, which reports
   * authorization existence alongside the authoritative entitlement
   * verdict and never gates sponsorship on it alone). Internal use
   * must not fire the legacy warning at callers who never called a
   * deprecated method — nor burn the once-per-process warning so a
   * later genuine legacy call goes unwarned.
   */
  private async getAuthorizationInternal(
    policyId: Hex,
    user: Address,
  ): Promise<Authorization> {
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
   * SCOPE-BLIND like `getAuthorization` (see above).
   * @deprecated Legacy scope-blind read; use `getAuthorizationForCalls`. */
  async isAuthorized(policyId: Hex, user: Address): Promise<boolean> {
    warnLegacyScopeBlindRead('isAuthorized');
    assertBytes32(policyId, 'policyId');
    const checkedUser = assertAddress(user, 'user');
    const authorized = await this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'isAuthorized',
      args: [policyId, checkedUser],
    });
    return reqBoolean(authorized, 'isAuthorized');
  }

  // --- quota ---------------------------------------------------------------

  /** Registry `getRemainingBudget` (UNLIMITED when sponsorBudget is 0). */
  async getRemainingBudget(policyId: Hex): Promise<bigint> {
    assertBytes32(policyId, 'policyId');
    const remaining = await this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'getRemainingBudget',
      args: [policyId],
    });
    return reqBigint(remaining, 'getRemainingBudget');
  }

  /** Registry `getTotalSpent` — the global-cap input across ALL policies. */
  async getTotalSpent(): Promise<bigint> {
    const total = await this.client.readContract({
      address: this.config.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'getTotalSpent',
      args: [],
    });
    return reqBigint(total, 'getTotalSpent');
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
    const id = reqBytes32(streamId, 'streamOf');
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

    // Every registry figure is a uint256 on-chain; validate before
    // any arithmetic or comparison uses them.
    const quotaFigures = {
      baseRemaining: reqBigint(baseRemaining, 'getRemainingQuota'),
      sponsorBudgetRemaining: reqBigint(sponsorBudgetRemaining, 'getRemainingBudget'),
      dailySpendRemaining: reqBigint(dailySpendRemaining, 'getRemainingDailySpend'),
      dailyTxRemaining: reqBigint(dailyTxRemaining, 'getRemainingDailyTx'),
      windowTxRemaining: reqBigint(windowTxRemaining, 'getRemainingWindowTx'),
      userSpent: reqBigint(userSpent, 'getUserSpent'),
      policySpent: reqBigint(policySpent, 'getPolicySpent'),
      userTxCount: reqBigint(userTxCount, 'getUserTxCount'),
      dailySpent: reqBigint(dailySpent, 'getDailySpent'),
      dailyTxCount: reqBigint(dailyTxCount, 'getDailyTxCount'),
      windowTxCount: reqBigint(windowTxCount, 'getWindowTxCount'),
    };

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
    // Linked stream but no controller configured (deep hunt): the
    // stream component is UNKNOWN, not drained — surface it.
    let streamReadFailed =
      streamId !== null && this.config.streamControllerAddress === undefined;
    if (streamId !== null && this.config.streamControllerAddress !== undefined) {
      try {
        const inspection = await this.inspectStream(streamId);
        // Identity: the linked stream must be THIS policy/user's
        // stream — a foreign stream's accrual must never inflate
        // this user's quota. A mismatch lands in the catch below
        // and is surfaced as streamReadFailed (unknown), fail-closed.
        if (
          inspection.stream.policyId.toLowerCase() !== policyId.toLowerCase() ||
          !sameAddress(inspection.stream.user, checkedUser)
        ) {
          throw shapeError('linked stream identity (foreign policy/user)');
        }
        streamCancelled = inspection.cancelled;
        streamPaused = inspection.paused;
        // R-23 D1 mirror: a paused (or cancelled) stream contributes
        // 0 spendable quota — `accruedQuota` still returns the
        // checkpointed amount while paused, but paymaster validation
        // admits base-only, so counting it overstated combined quota
        // and could mark an op quota-sufficient that validation
        // would reject.
        streamAccrued =
          streamCancelled || streamPaused ? 0n : inspection.available;
      } catch {
        streamAccrued = 0n;
        streamCancelled = false;
        streamPaused = false;
        streamReadFailed = true;
      }
    }

    const baseUnlimited = isUnlimitedValue(quotaFigures.baseRemaining);
    let combinedRemaining: bigint;
    if (baseUnlimited) {
      combinedRemaining = UNLIMITED;
    } else {
      const total = quotaFigures.baseRemaining + streamAccrued;
      // Finite saturation (deep hunt): base+stream reaching the
      // UNLIMITED sentinel is still finite quota, not unlimited.
      combinedRemaining = total >= UNLIMITED ? UNLIMITED - 1n : total;
    }
    return {
      policyId,
      user: checkedUser,
      baseRemaining: quotaFigures.baseRemaining,
      baseUnlimited,
      streamId,
      streamAccrued,
      streamCancelled,
      streamPaused,
      streamReadFailed,
      combinedRemaining,
      sponsorBudgetRemaining: quotaFigures.sponsorBudgetRemaining,
      sponsorBudgetUnlimited: isUnlimitedValue(quotaFigures.sponsorBudgetRemaining),
      dailySpendRemaining: quotaFigures.dailySpendRemaining,
      dailyTxRemaining: quotaFigures.dailyTxRemaining,
      windowTxRemaining: quotaFigures.windowTxRemaining,
      userSpent: quotaFigures.userSpent,
      policySpent: quotaFigures.policySpent,
      userTxCount: quotaFigures.userTxCount,
      dailySpent: quotaFigures.dailySpent,
      dailyTxCount: quotaFigures.dailyTxCount,
      windowTxCount: quotaFigures.windowTxCount,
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
    // The struct flag and the dedicated read are the same storage
    // slot on-chain; disagreement means one answer is not about
    // this stream. A cancelled stream's quota is forfeited
    // (`accruedQuota` returns 0), and available can never exceed
    // the cap the checkpoint is clamped to.
    if (cancelled !== stream.cancelled) {
      throw shapeError('stream cancelled flag contradiction (struct vs isStreamCancelled)');
    }
    if (cancelled && available !== 0n) {
      throw shapeError('cancelled stream with non-zero accruedQuota');
    }
    if (available > stream.cap) {
      throw shapeError('accruedQuota above stream cap');
    }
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
    | 'paused'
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
    if (code !== undefined && (!isHex(code) || code.length % 2 !== 0)) return 'controller-invalid';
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
    // Paused mirrors cancelled at validation (base-only, R-23 D1)
    // but is reversible — report it as its own state, not 'ok'
    // (which implied the stream quota was spendable).
    try {
      const stream = await this.getStream(streamId);
      if (stream.paused) return 'paused';
    } catch {
      return 'stream-not-found';
    }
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
      this.getAuthorizationInternal(policyId, checkedUser),
      this.latestTimestamp(),
    ]);

    const checkedTokenAddress = reqAddress(tokenAddress, 'entitlementToken');
    const checkedValid = reqBoolean(valid, 'checkEntitlement');
    // A configured entitlement token that disagrees with the
    // registry's wired token is a wiring identity failure — the
    // balance/expiry reads below would describe a different token
    // than the operator configured.
    if (
      this.config.entitlementTokenAddress !== undefined &&
      !sameAddress(checkedTokenAddress, this.config.entitlementTokenAddress)
    ) {
      throw shapeError(
        `entitlementToken identity (registry wired ${checkedTokenAddress}, configured ${this.config.entitlementTokenAddress})`,
      );
    }
    // Required-but-unwired can never be valid on-chain
    // (_entitlementStatus fails closed); valid=true there is a
    // contradiction, not an entitlement.
    if (required && checkedTokenAddress === ZERO_ADDRESS && checkedValid) {
      throw shapeError('checkEntitlement valid with no entitlement token wired');
    }
    let balance = 0n;
    let tokenExpiry = 0n;
    let tokenReadFailed = false;
    if (required && checkedTokenAddress !== ZERO_ADDRESS) {
      // A reverting / codeless token read fails closed here (balance 0,
      // expiry 0) — `valid` above already encodes the registry's verdict.
      try {
        const rawBalance = await this.client.readContract({
          address: checkedTokenAddress,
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
          address: checkedTokenAddress,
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
      tokenAddress: checkedTokenAddress === ZERO_ADDRESS ? null : checkedTokenAddress,
      balance,
      tokenExpiry,
      tokenExpired: tokenExpiry !== 0n && now > tokenExpiry,
      authorized: auth.granted && !auth.expired,
      authorizationExpiry: auth.expiry,
      authorizationExpired: auth.expired,
      valid: checkedValid,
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
    const info: PaymasterInfo = {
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
    // Wiring identity: the paymaster must point at the registry and
    // EntryPoint this inspector was configured with (and at the
    // configured defender/stream controller when set) — otherwise
    // every other read in this snapshot describes a different
    // deployment than the one being inspected.
    if (info.mechanismId.length === 0) throw shapeError('mechanismId (empty)');
    if (!sameAddress(info.registry, this.config.registryAddress)) {
      throw shapeError(
        `paymaster registry identity (paymaster wired ${info.registry}, configured ${this.config.registryAddress})`,
      );
    }
    if (!sameAddress(info.entryPoint, this.config.entryPointAddress)) {
      throw shapeError(
        `paymaster entryPoint identity (paymaster wired ${info.entryPoint}, configured ${this.config.entryPointAddress})`,
      );
    }
    if (
      this.config.defenderAddress !== undefined &&
      !sameAddress(info.defender, this.config.defenderAddress)
    ) {
      throw shapeError(
        `paymaster defender identity (paymaster wired ${info.defender}, configured ${this.config.defenderAddress})`,
      );
    }
    if (
      this.config.streamControllerAddress !== undefined &&
      !sameAddress(info.streamController, this.config.streamControllerAddress)
    ) {
      throw shapeError(
        `paymaster streamController identity (paymaster wired ${info.streamController}, configured ${this.config.streamControllerAddress})`,
      );
    }
    // isLive is defined as not-paused AND registry set AND defender
    // not halted AND nonzero deposit; live=true contradicting the
    // snapshot's own paused/deposit reads is unknown, not live.
    if (info.live && (info.paused || info.deposit === 0n)) {
      throw shapeError(
        `isLive contradiction (live=true but paused=${info.paused}, deposit=${info.deposit.toString()})`,
      );
    }
    return info;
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
    const chainIdRaw = await this.client.getChainId();
    if (!Number.isSafeInteger(chainIdRaw) || chainIdRaw <= 0) {
      throw shapeError(`chainId (expected positive integer, got ${typeof chainIdRaw === 'number' ? String(chainIdRaw) : typeof chainIdRaw})`);
    }
    const chainId = chainIdRaw;
    const hasCode = async (address: Address): Promise<boolean> => {
      const code = await getCode(this.client, { address });
      if (code !== undefined && (!isHex(code) || code.length % 2 !== 0)) {
        // Odd-length hex ('0x1') is not bytecode (S2 hunt): size()
        // rounding made it read as deployed code.
        throw shapeError(`eth_getCode for ${address} (expected even-length hex, got ${typeof code})`);
      }
      return code !== undefined && code !== '0x' && code.length > 2;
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
    const status: DefenderStatus = {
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
    // isHalted is exactly paused OR circuit-breaker-tripped
    // on-chain, and a trip stamps trippedAt while a reset clears
    // reason+trippedAt — contradictory snapshots are unknown, not
    // a defender state a sponsor should act on.
    if (status.halted !== (status.paused || status.circuitBreakerTripped)) {
      throw shapeError(
        `defender halted contradiction (halted=${status.halted}, paused=${status.paused}, tripped=${status.circuitBreakerTripped})`,
      );
    }
    if (status.circuitBreakerTripped && status.circuitBreakerTrippedAt === 0n) {
      throw shapeError('circuit breaker tripped with no trippedAt timestamp');
    }
    if (
      !status.circuitBreakerTripped &&
      (status.circuitBreakerTrippedAt !== 0n || status.circuitBreakerReason.length !== 0)
    ) {
      throw shapeError('circuit breaker not tripped but reason/trippedAt still set');
    }
    return status;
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
    const checkedUserTxCount = reqBigint(userTxCount, 'getUserTxCount');
    const checkedDailyTxRemaining = reqBigint(dailyTxRemaining, 'getRemainingDailyTx');
    const checkedWindowTxRemaining = reqBigint(windowTxRemaining, 'getRemainingWindowTx');
    if (policy.txCountCap !== 0n && checkedUserTxCount >= policy.txCountCap) return false;
    if (policy.dailyTxLimit !== 0n && checkedDailyTxRemaining === 0n) return false;
    if (policy.maxTxPerWindow !== 0n && checkedWindowTxRemaining === 0n) return false;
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
    // Snapshot (deep hunt): args.maxGasLimit/gasPrice were re-read
    // after awaits, so mutation changed the evaluated call.
    const maxGasLimit = args.maxGasLimit;
    const suppliedGasPrice = args.gasPrice;
    assertNonNegativeBigintLocal(maxGasLimit, 'maxGasLimit');
    if (maxGasLimit === 0n) {
      throw new ValidationError('maxGasLimit must be greater than 0.', {
        details: { maxGasLimit: '0' },
      });
    }
    // A negative gas price would price worst-case cost below zero
    // and report almost anything eligible (Phase 8.5.84, S2).
    if (suppliedGasPrice !== undefined) assertNonNegativeBigintLocal(suppliedGasPrice, 'gasPrice');
    const paymaster = this.requirePaymaster();

    const context = encodeAbiParameters([{ type: 'bytes32' }], [policyId]);
    // ADVISORY-ONLY LEGACY OUTPUT (Phase 8.3): `evaluateSponsorship`
    // returns 32-byte `abi.encode(policyId)` — no `validUntil`
    // anchor — and this inspector result carries that value through
    // unchanged. It is never fed into a UserOp build path: the
    // UserOp's `paymasterData` is the 64-byte
    // `abi.encode(policyId, validUntil)` built by `encodePaymasterData`
    // in userOp.ts. The contract documents the same split
    // (GasPassPaymaster.sol).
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
          args: { policyId, user, target, selector, maxGasLimit: maxGasLimit },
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
      suppliedGasPrice === undefined
        ? this.client.getGasPrice()
        : Promise.resolve(suppliedGasPrice),
      this.client
        .readContract({
          address: paymaster,
          abi: gasPassPaymasterAbi,
          functionName: 'evaluateSponsorship',
          args: [user, target, selector, maxGasLimit, context],
        })
        .then(toSponsorshipResult),
      this.getPaymasterInfo(),
      this.getDefenderStatus(),
      this.getStreamWiringStatus(policyId, user),
    ]);

    // A live gas price is a uint256; a negative/garbage one would
    // price worst-case cost below zero and mark anything eligible.
    const checkedGasPrice = reqBigint(gasPrice, 'gasPrice');
    // Adapter identity: evaluateSponsorship echoes
    // abi.encode(policyId) as its advisory paymasterData — anything
    // else is not this policy's answer and must never be handed to
    // a caller as sponsorship data. Its maxGasLimitAllowed is 0 or
    // the policy's maxGasPerTx on-chain, and an eligible verdict
    // must admit the requested gas limit.
    if (adapter.paymasterData.toLowerCase() !== context.toLowerCase()) {
      throw shapeError(
        `evaluateSponsorship paymasterData identity (expected ${context}, got ${adapter.paymasterData})`,
      );
    }
    if (adapter.maxGasLimitAllowed > policy.maxGasPerTx) {
      throw shapeError('evaluateSponsorship maxGasLimitAllowed above policy maxGasPerTx');
    }
    if (adapter.eligible && adapter.maxGasLimitAllowed < maxGasLimit) {
      throw shapeError(
        'evaluateSponsorship eligible verdict below the requested maxGasLimit',
      );
    }
    const worstCaseCost = maxGasLimit * checkedGasPrice;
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
      withinGasBound: maxGasLimit <= policy.maxGasPerTx,
      withinSpendBound:
        policy.maxSpendPerTx === 0n || worstCaseCost <= policy.maxSpendPerTx,
      quotaSufficient: worstCaseCost <= quota.combinedRemaining,
      budgetSufficient: worstCaseCost <= budgetRemaining,
      rateLimitOk,
      defenderOk: defenderStatus === null || !defenderStatus.halted,
      streamWiringOk: wiring === 'ok' || wiring === 'cancelled' || wiring === 'paused',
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
        `Total declared gas limit ${maxGasLimit.toString()} exceeds the policy's maxGasPerTx ${policy.maxGasPerTx.toString()}. On Pharos the sponsor is charged by gas_limit, so the bound is enforced on declared limits.`,
        { details: { totalGasLimit: maxGasLimit, maxGasPerTx: policy.maxGasPerTx } },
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
      args: { policyId, user, target, selector, maxGasLimit: maxGasLimit },
      eligible,
      maxGasLimitAllowed: adapter.maxGasLimitAllowed,
      paymasterData: adapter.paymasterData,
      worstCaseCost,
      gasPrice: checkedGasPrice,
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
  if (typeof windowSeconds !== 'bigint' || windowSeconds <= 0n || windowSeconds > MAX_RATE_WINDOW_SECONDS) {
    throw new ValidationError(
      `windowSeconds must be > 0 and <= 86400 (1 day) — the defender reverts otherwise; got ${windowSeconds.toString()}.`,
      { details: { windowSeconds: windowSeconds.toString() } },
    );
  }
}

function assertNonNegativeBigintLocal(value: unknown, name: string): bigint {
  if (typeof value !== 'bigint' || value < 0n) {
    throw new ValidationError(`${name} must be a non-negative bigint, got ${typeof value === 'number' ? String(value) : typeof value}.`, {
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
      `${name} must be a 4-byte function selector (0x + 8 hex characters), got: ${typeof value === 'string' ? `a string of length ${value.length}` : typeof value}.`,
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
