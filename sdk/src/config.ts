/**
 * config.ts — SDK configuration, Pharos Atlantic defaults, and validation.
 *
 * Address policy (enforced here, not by convention):
 * - Network facts that ARE verified for Pharos Atlantic Testnet have
 *   defaults: chain ID 688689 (live `eth_chainId` probe, docs/BUNDLER.md
 *   §3), public RPC `https://atlantic.dplabs-internal.com`, and the
 *   canonical EntryPoint v0.7.0
 *   `0x0000000071727De22E5E9d8BAf0edAc6f37da032` (Canonical Contracts page
 *   + live `eth_getCode`). Every one of them is overridable.
 * - The GasPassRegistry and GasPassPaymaster addresses have NO default:
 *   they are project-deployed contracts; no address is baked in as a default.
 *   They are REQUIRED config — the SDK refuses to start without them
 *   rather than guessing an address. Never hardcode a deployment address.
 * - No mainnet address appears anywhere in this file.
 *
 * Bundler policy (docs/BUNDLER.md): NO public ERC-4337 bundler exists
 * for Pharos Atlantic. The bundler URL is REQUIRED config and must point
 * at a self-hosted bundler (Rundler or Alto) run against an RPC endpoint
 * with the Debug API enabled — the public RPC does not expose
 * `debug_traceCall`, so a bundler cannot run against it. The SDK never
 * claims a public bundler exists.
 */
import {
  createPublicClient,
  defineChain,
  fallback,
  http,
  isHex,
  size,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { ConfigurationError } from './errors.js';
import {
  MAX_TIMER_TIMEOUT_MS,
  MAX_UINT128,
  assertNonZeroBytes32,
  assertHttpUrl,
  assertNonZeroAddress,
  assertPositiveBigint,
  describeUnknownKey,
} from './validation.js';

/** Pharos Atlantic Testnet — verified network facts (docs/PHAROS_COMPATIBILITY.md). */
export const PHAROS_ATLANTIC_CHAIN_ID = 688689;
/** Default public Pharos Atlantic RPC endpoint (overridable via config). */
export const PHAROS_ATLANTIC_RPC_URL = 'https://atlantic.dplabs-internal.com';
/** Pharos Atlantic block-explorer base URL for transaction/address links. */
export const PHAROS_ATLANTIC_EXPLORER_URL = 'https://atlantic.pharosscan.xyz';

/** Canonical EntryPoint v0.7.0 on Atlantic (verified on-chain, docs/BUNDLER.md §3). */
export const ENTRYPOINT_V07_ADDRESS = '0x0000000071727De22E5E9d8BAf0edAc6f37da032' as Address;

/**
 * Paymaster gas floors — SINGLE SOURCE OF TRUTH on the SDK side.
 * Must match `GasPassPaymaster.VALIDATION_GAS_FLOOR` /
 * `POST_OP_GAS_FLOOR` (contracts/GasPassPaymaster.sol), enforced
 * by `_checkGasBoundAndCost`. Measured reality
 * (docs/GAS_REPORT.md): validation worst path 213,558–246,683 gas,
 * postOp worst path 426,181–540,810 gas — Phase 8.4 (F-GAS-1,
 * FIXED): the combined worst postOp path (entitlement + stream split
 * + reservation settle + defender reporting, 540,810 gas checkpointed)
 * exceeded the old 500,000 postOp floor (GAS_REPORT.md §12), so the
 * floor was RAISED to 600,000 in Phase 8.4 (coordinator decision, one
 * coordinated change on both sides; never lowered). 600,000 gives
 * 59,190 gas (10.9%) headroom over the 540,810 worst path. Phase 8.5
 * (8.5-HIGH-1): the worst-case `opReverted` postOp re-measured at
 * 570,717 gas — only 4.9% headroom — and the revoke-tripwire /
 * settle-revert variants were unmeasured, so the floor was RAISED
 * again to 650,000 in Phase 8.5.1 (same coordinated change; never
 * lowered). See docs/GAS_REPORT.md §12.5 for the new measurements.
 * The guard test in test/userop.test.ts fails loudly if the two sides
 * drift (P0, Phase 8.2 SDK_GAS_ESTIMATION_P0_ANALYSIS.md).
 */
export const PAYMASTER_VERIFICATION_GAS_FLOOR = 300_000n;
/** Minimum `paymasterPostOpGasLimit` the paymaster enforces (see the floor note above). */
export const PAYMASTER_POST_OP_GAS_FLOOR = 650_000n;

/**
 * Validity-window bounds for the caller-supplied `validUntil` anchor
 * (Phase 8.3, R1). The SDK sets `validUntil = chainNow +
 * validityWindowSeconds` when it builds a UserOp, so the window must
 * satisfy the same bounds the paymaster enforces on its own
 * `validityWindow` immutable at deploy
 * (contracts/GasPassPaymaster.sol: 60..3600 s) — below 60 s a
 * bundler rejects the op as expiring too soon, above 3600 s the anchor
 * outlives every reservation TTL the SDK will issue. Default 900 s
 * matches the paymaster's deploy default
 * (scripts/DeployGasPass.s.sol) and the reservation TTL default.
 */
export const DEFAULT_VALIDITY_WINDOW_SECONDS = 900;
/** Shortest caller-supplied authorization validity window the paymaster accepts, seconds. */
export const MIN_VALIDITY_WINDOW_SECONDS = 60;
/** Longest caller-supplied authorization validity window the paymaster accepts, seconds. */
export const MAX_VALIDITY_WINDOW_SECONDS = 3600;

/** Canonical SenderCreator v0.7.0 on Atlantic (Canonical Contracts page). */
export const SENDER_CREATOR_V07_ADDRESS = '0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C' as Address;

/** viem `Chain` definition for Pharos Atlantic Testnet (chain ID 688689). */
export const pharosAtlanticChain: Chain = defineChain({
  id: PHAROS_ATLANTIC_CHAIN_ID,
  name: 'Pharos Atlantic Testnet',
  nativeCurrency: { name: 'PHRS', symbol: 'PHRS', decimals: 18 },
  rpcUrls: { default: { http: [PHAROS_ATLANTIC_RPC_URL] } },
  blockExplorers: {
    default: { name: 'PharosScan', url: PHAROS_ATLANTIC_EXPLORER_URL },
  },
});
// Frozen (deep hunt): the shared chain object is handed to every
// client; mutating its id/rpcUrls repointed later clients.
Object.freeze(pharosAtlanticChain.nativeCurrency);
Object.freeze(pharosAtlanticChain.rpcUrls.default.http);
Object.freeze(pharosAtlanticChain.rpcUrls.default);
Object.freeze(pharosAtlanticChain.rpcUrls);
if (pharosAtlanticChain.blockExplorers !== undefined) {
  Object.freeze(pharosAtlanticChain.blockExplorers.default);
  Object.freeze(pharosAtlanticChain.blockExplorers);
}
Object.freeze(pharosAtlanticChain);

/**
 * The sponsorship provider: everything about WHERE sponsorship happens.
 * Carries the bundler URL and the EntryPoint address (per the init spec),
 * plus the project-deployed registry/paymaster addresses.
 */
export interface SponsorshipProviderConfig {
  /**
   * Bundler JSON-RPC URL — REQUIRED. There is no public bundler for
   * Pharos Atlantic; point this at a self-hosted Rundler/Alto instance
   * (see docs/BUNDLER.md §5). The bundler must run against an RPC
   * endpoint with the Debug API enabled — NOT the public RPC.
   */
  bundlerUrl: string;
  /** EntryPoint v0.7.0 address. Default: the canonical Atlantic address. */
  entryPointAddress?: Address;
  /** GasPassRegistry deployment address — REQUIRED, no baked-in default. */
  registryAddress: Address;
  /** GasPassPaymaster deployment address — REQUIRED, no baked-in default. */
  paymasterAddress: Address;
  /** JSON-RPC URL for chain reads. Default: the Atlantic public RPC. */
  rpcUrl?: string;
  /**
   * Ordered fallback JSON-RPC URLs for chain READS, tried after
   * `rpcUrl` when it errors/times out (viem `fallback` transport).
   * Same chain only — a fallback on another chain is a config bug
   * the init chain-id check cannot see per-endpoint, so only list
   * endpoints you have verified serve `chainId`. Max 4, duplicates
   * of the primary/each other are dropped. Reads only: this never
   * changes the bundler URL and never replays a submission.
   */
  rpcFallbackUrls?: readonly string[];
  /** Chain ID. Default: 688689 (Pharos Atlantic Testnet). */
  chainId?: number;
}

/** Full config accepted by `GasPass.init()`. */
export interface GasPassInitConfig {
  /** Wallet used to sign UserOps and to send `activate()`. Never a private key — a viem WalletClient. */
  walletClient: WalletClient;
  /** The policy under which transactions are sponsored (`bytes32`). */
  policyId: Hex;
  /** The user's deployed ERC-4337 smart account — the UserOp `sender`. */
  accountAddress: Address;
  /** Where sponsorship happens (bundler, EntryPoint, registry, paymaster). */
  sponsorshipProvider: SponsorshipProviderConfig;
  /** Optional pre-built public client; otherwise one is created from `rpcUrl`. */
  publicClient?: PublicClient;
  /**
   * Optional init code for a counterfactual (not yet deployed) account:
   * `factory address (20 bytes) ++ factoryData`. Omit for an already
   * deployed account. The project ships no account factory, so there is
   * no default — supply your own factory's init code if you use this.
   */
  initCode?: Hex;
  /** Gas limit the paymaster may spend validating the UserOp. Default: the bundler's estimate (fallback 300_000 — the paymaster's VALIDATION_GAS_FLOOR). */
  paymasterVerificationGasLimit?: bigint;
  /** Gas limit the paymaster may spend in postOp settlement. Default: the bundler's estimate (fallback 650_000 — the paymaster's POST_OP_GAS_FLOOR). */
  paymasterPostOpGasLimit?: bigint;
  /**
   * Validity window in seconds for the caller-supplied `validUntil`
   * anchor (Phase 8.3, R1): the SDK sets
   * `validUntil = chainNow + validityWindowSeconds` when it builds a
   * UserOp. Default: 900 s. Must be an integer in 60..3600 (the
   * paymaster's own deploy bounds, GasPassPaymaster.sol). The
   * paymaster clamps the anchor down to every stored expiry
   * (policy / auth / token / stream end) and the EntryPoint enforces
   * the clamped value (AA32) at inclusion — the window bounds the
   * validation→inclusion window, it is not itself an expiry.
   */
  validityWindowSeconds?: number;
  /**
   * Fixed gas limits to use instead of asking the bundler to estimate.
   * Only set this if your bundler cannot estimate (or you need exact
   * limits); the paymaster enforces the policy bound on these values.
   * NOTE: on Pharos the sponsor is charged by gas_limit, so the SDK
   * never pads estimates — do not add a buffer here either.
   */
  gasLimits?: {
    callGasLimit?: bigint;
    verificationGasLimit?: bigint;
    preVerificationGas?: bigint;
  };
  /**
   * Pre-reservation (ERC-7562 R8): reserve worst-case quota on-chain
   * before submitting a UserOp, so concurrent ops cannot both be
   * admitted against the same quota. Default: enabled — pre-reservation
   * is the default SDK execution path. Set `enabled: false` to opt out
   * explicitly (unreserved ops race, bounded by (N−1) × maxSpendPerTx).
   * `address` overrides the reservation contract (default: read from
   * the paymaster's `reservation()` — the paymaster's own wiring is the
   * source of truth; address(0) there means "no reservation layer",
   * and execute() then proceeds unreserved). `ttlSeconds` is the
   * reservation lifetime (default 900 s, matching the paymaster's
   * default validityWindow; contract maximum 3600 s).
   */
  reservation?: {
    enabled?: boolean;
    address?: Address;
    ttlSeconds?: number;
  };
  /**
   * Override UserOp signing (e.g. a multisig / non-ECDSA account whose
   * `validateUserOp` expects a different signature format). Default:
   * the wallet signs the raw userOpHash (no EIP-191 prefix), which is
   * what a SimpleAccount-style ECDSA account expects.
   */
  signUserOp?: (args: { userOpHash: Hex; account: Address }) => Promise<Hex>;
  /** How long to wait for a UserOp receipt. Default: 120_000 ms. */
  userOpReceiptTimeoutMs?: number;
  /** Receipt poll interval. Default: 2_000 ms. */
  userOpReceiptPollMs?: number;
  /** Per-request bundler JSON-RPC timeout. Default: 30_000 ms, max 2_147_483_647 (platform-timer bound). A hung bundler must not hang execute() forever. */
  bundlerRequestTimeoutMs?: number;
  /**
   * Verify at init() that the public client is on the configured chain
   * and that the registry/paymaster/entryPoint addresses hold code.
   * Default: true. Read-only checks; disable only for offline use.
   */
  verifyContracts?: boolean;
}

/** Resolved, fully-validated config held by a `GasPass` instance. */
export interface ResolvedGasPassConfig {
  walletClient: WalletClient;
  publicClient: PublicClient;
  policyId: Hex;
  accountAddress: Address;
  bundlerUrl: string;
  entryPointAddress: Address;
  registryAddress: Address;
  paymasterAddress: Address;
  rpcUrl: string;
  /** Primary + fallbacks, in try order, frozen. Length 1 = no fallback configured. */
  rpcUrls: readonly string[];
  chainId: number;
  chain: Chain;
  initCode: Hex | undefined;
  /** Undefined here means "use the bundler estimate, fallback 300_000" (the paymaster's VALIDATION_GAS_FLOOR). */
  paymasterVerificationGasLimit: bigint | undefined;
  /** Undefined here means "use the bundler estimate, fallback 650_000" (the paymaster's POST_OP_GAS_FLOOR). */
  paymasterPostOpGasLimit: bigint | undefined;
  /** Validity window in seconds for the `validUntil` anchor (Phase 8.3, R1). Always resolved: default 900, validated 60..3600. */
  validityWindowSeconds: number;
  /** Resolved pre-reservation settings (R8). `enabled` defaults to true; `address` undefined means "read from the paymaster". */
  reservation: { enabled: boolean; address: Address | undefined; ttlSeconds: number };
  gasLimits: { callGasLimit?: bigint; verificationGasLimit?: bigint; preVerificationGas?: bigint } | undefined;
  signUserOp: ((args: { userOpHash: Hex; account: Address }) => Promise<Hex>) | undefined;
  userOpReceiptTimeoutMs: number;
  userOpReceiptPollMs: number;
  bundlerRequestTimeoutMs: number;
  verifyContracts: boolean;
}

function resolveChain(chainId: number, rpcUrl: string): Chain {
  if (chainId === PHAROS_ATLANTIC_CHAIN_ID) return pharosAtlanticChain;
  // Any other chain is explicit config, not a default: keep viem happy
  // with a minimal chain definition named after the ID.
  return defineChain({
    id: chainId,
    name: `Chain ${chainId}`,
    nativeCurrency: { name: 'PHRS', symbol: 'PHRS', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}

/** Reject unknown config keys (typo guard) as ConfigurationError. */
function assertKnownConfigKeys(value: object, label: string, allowed: readonly string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new ConfigurationError(
        `${label} has unknown option ${describeUnknownKey(key)} (allowed: ${allowed.join(', ')}); refusing to silently ignore it — check for a typo.`,
      );
    }
  }
}

/**
 * Validate and resolve init config. Throws {@link ConfigurationError} /
 * {@link ValidationError} on anything missing or malformed — before any
 * network call is made.
 */
export function resolveConfig(config: GasPassInitConfig): ResolvedGasPassConfig {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new ConfigurationError(`GasPass.init() expects a config object, got ${typeof config}.`);
  }
  // Typo guard (A-Z S2; same rule the inspector and the ERC-7677
  // handler already enforce): this was the one config surface
  // without it, so `verifyContract: false`, a `chainid` typo
  // (silently defaulting to Atlantic), `gasLimits.callGaslimit` or
  // `reservation.enable` were dropped and the default used instead.
  assertKnownConfigKeys(config, 'GasPass.init() config', [
    'walletClient', 'policyId', 'accountAddress', 'sponsorshipProvider',
    'publicClient', 'initCode', 'paymasterVerificationGasLimit',
    'paymasterPostOpGasLimit', 'validityWindowSeconds', 'gasLimits',
    'reservation', 'signUserOp', 'userOpReceiptTimeoutMs',
    'userOpReceiptPollMs', 'bundlerRequestTimeoutMs', 'verifyContracts',
  ]);
  const { walletClient, policyId, accountAddress, sponsorshipProvider } = config;

  if (!walletClient || typeof walletClient !== 'object' || typeof (walletClient as WalletClient).signMessage !== 'function') {
    throw new ConfigurationError(
      'walletClient is required and must be a viem WalletClient (with signMessage). The SDK never accepts a raw private key.',
    );
  }
  const validPolicyId = assertNonZeroBytes32(policyId, 'policyId');
  // Phase 8.5.84 (S2): deployment/account addresses must be non-zero.
  // verifyContracts catches a codeless registry/paymaster/EntryPoint,
  // but the account is never code-checked and verification can be
  // disabled — a zero address is always a config mistake.
  const validAccount = assertNonZeroAddress(accountAddress, 'accountAddress');

  if (sponsorshipProvider === null || typeof sponsorshipProvider !== 'object' || Array.isArray(sponsorshipProvider)) {
    throw new ConfigurationError('sponsorshipProvider is required: { bundlerUrl, registryAddress, paymasterAddress, ... }.');
  }
  assertKnownConfigKeys(sponsorshipProvider, 'sponsorshipProvider', [
    'bundlerUrl', 'entryPointAddress', 'registryAddress',
    'paymasterAddress', 'rpcUrl', 'rpcFallbackUrls', 'chainId',
  ]);
  const bundlerUrl = assertHttpUrl(sponsorshipProvider.bundlerUrl, 'sponsorshipProvider.bundlerUrl');
  const entryPointAddress =
    sponsorshipProvider.entryPointAddress === undefined
      ? ENTRYPOINT_V07_ADDRESS
      : assertNonZeroAddress(sponsorshipProvider.entryPointAddress, 'sponsorshipProvider.entryPointAddress');
  // Registry / paymaster: REQUIRED, no baked-in defaults.
  if (sponsorshipProvider.registryAddress === undefined) {
    throw new ConfigurationError(
      'sponsorshipProvider.registryAddress is required: the GasPassRegistry deployment address. There is no baked-in default — pass your deployment address.',
    );
  }
  if (sponsorshipProvider.paymasterAddress === undefined) {
    throw new ConfigurationError(
      'sponsorshipProvider.paymasterAddress is required: the GasPassPaymaster deployment address. There is no baked-in default — pass your deployment address.',
    );
  }
  const registryAddress = assertNonZeroAddress(sponsorshipProvider.registryAddress, 'sponsorshipProvider.registryAddress');
  const paymasterAddress = assertNonZeroAddress(sponsorshipProvider.paymasterAddress, 'sponsorshipProvider.paymasterAddress');
  // Distinct-role addresses (A-Z S1): registry == paymaster (or
  // either == EntryPoint/account) is always a copy-paste config
  // mistake — one contract cannot be two of these roles — yet it
  // resolved cleanly and only failed later as confusing on-chain
  // reverts (or, with verifyContracts off, sponsored calls against
  // the wrong contract). Reservation address is checked below,
  // once resolved.
  const roleAddresses: Array<[string, string]> = [
    ['accountAddress', validAccount],
    ['sponsorshipProvider.entryPointAddress', entryPointAddress],
    ['sponsorshipProvider.registryAddress', registryAddress],
    ['sponsorshipProvider.paymasterAddress', paymasterAddress],
  ];
  for (let i = 0; i < roleAddresses.length; i++) {
    for (let j = i + 1; j < roleAddresses.length; j++) {
      if (roleAddresses[i]![1].toLowerCase() === roleAddresses[j]![1].toLowerCase()) {
        throw new ConfigurationError(
          `${roleAddresses[i]![0]} and ${roleAddresses[j]![0]} are the same address (${roleAddresses[i]![1]}); each role is a distinct contract/account — check for a copy-paste mistake.`,
        );
      }
    }
  }

  // Only `undefined` defaults (bug-hunt 2026-12-16): `chainId: null`
  // used to fall through `??` to Atlantic, silently re-pointing a
  // malformed config at a chain the caller never named. Null now
  // reaches the validator below and throws, like every other field.
  const chainId = sponsorshipProvider.chainId === undefined ? PHAROS_ATLANTIC_CHAIN_ID : sponsorshipProvider.chainId;
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new ConfigurationError(`sponsorshipProvider.chainId must be a positive integer, got: ${typeof chainId === 'number' ? String(chainId) : typeof chainId}.`);
  }
  // Wrong-chain default (deep hunt 2026-12-15): chainId 1 with no
  // rpcUrl silently resolved to the Atlantic RPC under a chain-1
  // identity. The Atlantic default is only for Atlantic.
  if (chainId !== PHAROS_ATLANTIC_CHAIN_ID && sponsorshipProvider.rpcUrl === undefined && config.publicClient === undefined) {
    throw new ConfigurationError(
      `sponsorshipProvider.rpcUrl is required for non-Atlantic chainId ${chainId}; the Atlantic RPC default must not serve another chain.`,
    );
  }
  const rpcUrl =
    sponsorshipProvider.rpcUrl === undefined
      ? PHAROS_ATLANTIC_RPC_URL
      : assertHttpUrl(sponsorshipProvider.rpcUrl, 'sponsorshipProvider.rpcUrl');
  const rpcFallbackUrls = sponsorshipProvider.rpcFallbackUrls === undefined ? [] : sponsorshipProvider.rpcFallbackUrls;
  if (!Array.isArray(rpcFallbackUrls) || rpcFallbackUrls.length > 4) {
    throw new ConfigurationError(
      'sponsorshipProvider.rpcFallbackUrls must be an array of at most 4 fallback RPC URLs.',
    );
  }
  const rpcUrls: readonly string[] = Object.freeze([
    rpcUrl,
    ...rpcFallbackUrls
      .map((u, i) => assertHttpUrl(u, `sponsorshipProvider.rpcFallbackUrls[${i}]`))
      .filter((u, i, all) => u !== rpcUrl && all.indexOf(u) === i),
  ]);
  let initCode: Hex | undefined;
  if (config.initCode !== undefined) {
    // Even length too (S2 hunt): odd hex is not a byte string and
    // splitInitCode/encoders would silently shift factoryData.
    if (typeof config.initCode !== 'string' || !isHex(config.initCode) || config.initCode.length % 2 !== 0 || size(config.initCode) < 20) {
      throw new ConfigurationError(
        'initCode must be 0x-prefixed hex of at least 20 bytes (factory address ++ factoryData).',
      );
    }
    if (/^0x0{40}/.test(config.initCode)) {
      throw new ConfigurationError('initCode factory address must not be the zero address.');
    }
    initCode = config.initCode;
  }

  const paymasterVerificationGasLimit =
    config.paymasterVerificationGasLimit === undefined
      ? undefined
      : assertPositiveBigint(config.paymasterVerificationGasLimit, 'paymasterVerificationGasLimit');
  const paymasterPostOpGasLimit =
    config.paymasterPostOpGasLimit === undefined
      ? undefined
      : assertPositiveBigint(config.paymasterPostOpGasLimit, 'paymasterPostOpGasLimit');
  // P0 (Phase 8.2): explicit values below the paymaster floors are
  // rejected HERE, at init(), not at submit time — a below-floor op
  // can never validate (PmVerificationGasTooLow /
  // PmPostOpGasTooLow), so accepting the config would only defer a
  // guaranteed revert. The floors are never silently lowered.
  if (
    paymasterVerificationGasLimit !== undefined &&
    paymasterVerificationGasLimit < PAYMASTER_VERIFICATION_GAS_FLOOR
  ) {
    throw new ConfigurationError(
      `paymasterVerificationGasLimit ${paymasterVerificationGasLimit} is below the paymaster's enforced floor ${PAYMASTER_VERIFICATION_GAS_FLOOR} (GasPassPaymaster.VALIDATION_GAS_FLOOR, contracts/GasPassPaymaster.sol). Set it to at least ${PAYMASTER_VERIFICATION_GAS_FLOOR}, or leave it unset to use the bundler estimate (clamped up to the floor).`,
    );
  }
  if (paymasterPostOpGasLimit !== undefined && paymasterPostOpGasLimit < PAYMASTER_POST_OP_GAS_FLOOR) {
    throw new ConfigurationError(
      `paymasterPostOpGasLimit ${paymasterPostOpGasLimit} is below the paymaster's enforced floor ${PAYMASTER_POST_OP_GAS_FLOOR} (GasPassPaymaster.POST_OP_GAS_FLOOR, contracts/GasPassPaymaster.sol). Set it to at least ${PAYMASTER_POST_OP_GAS_FLOOR}, or leave it unset to use the bundler estimate (clamped up to the floor).`,
    );
  }

  // Phase 8.5.84 (S2): paymaster gas limits pack into uint128 fields;
  // a larger value used to explode as a raw viem padding error at
  // encode time instead of failing fast here.
  for (const [name, value] of [
    ['paymasterVerificationGasLimit', paymasterVerificationGasLimit],
    ['paymasterPostOpGasLimit', paymasterPostOpGasLimit],
  ] as const) {
    if (value !== undefined && value > MAX_UINT128) {
      throw new ConfigurationError(`${name} exceeds uint128 (the packed paymasterAndData field), got: ${value.toString()}.`);
    }
  }

  // Validity window (Phase 8.3, R1): the anchor `validUntil =
  // chainNow + validityWindowSeconds` must stay inside the
  // paymaster's own deploy bounds (60..3600 s,
  // GasPassPaymaster.sol). Fail fast at init(), not at submit
  // time — a window below 60 s is rejected by bundlers as expiring
  // too soon, and a window above 3600 s outlives every reservation
  // TTL the SDK will issue.
  const validityWindowSeconds = config.validityWindowSeconds === undefined ? DEFAULT_VALIDITY_WINDOW_SECONDS : config.validityWindowSeconds;
  if (
    !Number.isInteger(validityWindowSeconds) ||
    validityWindowSeconds < MIN_VALIDITY_WINDOW_SECONDS ||
    validityWindowSeconds > MAX_VALIDITY_WINDOW_SECONDS
  ) {
    throw new ConfigurationError(
      `validityWindowSeconds must be an integer in ${MIN_VALIDITY_WINDOW_SECONDS}..${MAX_VALIDITY_WINDOW_SECONDS} (paymaster deploy bounds, GasPassPaymaster.sol), got: ${typeof config.validityWindowSeconds === 'number' ? String(config.validityWindowSeconds) : typeof config.validityWindowSeconds}.`,
    );
  }

  // Pre-reservation (R8): enabled by default; TTL must fit the
  // contract's MAX_RESERVATION_TTL (3600 s) — the contract reverts
  // ReservationExpiryInvalid otherwise, so validate here, fail fast.
  if (
    config.reservation !== undefined &&
    (config.reservation === null || typeof config.reservation !== 'object' || Array.isArray(config.reservation))
  ) {
    throw new ConfigurationError('reservation must be an object { enabled?, address?, ttlSeconds? }.');
  }
  if (config.reservation !== undefined) {
    assertKnownConfigKeys(config.reservation, 'reservation', ['enabled', 'address', 'ttlSeconds']);
  }
  if (config.reservation?.enabled !== undefined && typeof config.reservation.enabled !== 'boolean') {
    throw new ConfigurationError('reservation.enabled must be a boolean.');
  }
  const reservationTtlSeconds = config.reservation?.ttlSeconds === undefined ? 900 : config.reservation.ttlSeconds;
  if (!Number.isInteger(reservationTtlSeconds) || reservationTtlSeconds <= 0 || reservationTtlSeconds > 3600) {
    throw new ConfigurationError(
      `reservation.ttlSeconds must be an integer in 1..3600 (contract MAX_RESERVATION_TTL), got: ${typeof reservationTtlSeconds === 'number' ? String(reservationTtlSeconds) : typeof reservationTtlSeconds}.`,
    );
  }
  const reservation = Object.freeze({
    enabled: config.reservation?.enabled ?? true,
    address:
      config.reservation?.address === undefined
        ? undefined
        : // An explicitly configured zero address is a mistake, not
          // "no layer" — use reservation.enabled: false to opt out.
          assertNonZeroAddress(config.reservation.address, 'reservation.address'),
    ttlSeconds: reservationTtlSeconds,
  });

  if (reservation.address !== undefined) {
    for (const [name, addr] of roleAddresses) {
      if (reservation.address.toLowerCase() === addr.toLowerCase()) {
        throw new ConfigurationError(
          `reservation.address and ${name} are the same address (${addr}); the reservation contract is a distinct deployment — check for a copy-paste mistake.`,
        );
      }
    }
  }

  let gasLimits: ResolvedGasPassConfig['gasLimits'];
  if (config.gasLimits !== undefined) {
    if (config.gasLimits === null || typeof config.gasLimits !== 'object' || Array.isArray(config.gasLimits)) {
      throw new ConfigurationError('gasLimits must be an object { callGasLimit?, verificationGasLimit?, preVerificationGas? }.');
    }
    assertKnownConfigKeys(config.gasLimits, 'gasLimits', [
      'callGasLimit', 'verificationGasLimit', 'preVerificationGas',
    ]);
    gasLimits = {};
    for (const field of ['callGasLimit', 'verificationGasLimit', 'preVerificationGas'] as const) {
      const value = config.gasLimits[field];
      if (value !== undefined) {
        const checked = assertPositiveBigint(value, `gasLimits.${field}`);
        if (checked > MAX_UINT128) {
          throw new ConfigurationError(`gasLimits.${field} exceeds uint128 (the packed UserOp field), got: ${checked.toString()}.`);
        }
        gasLimits[field] = checked;
      }
    }
    Object.freeze(gasLimits);
  }

  const userOpReceiptTimeoutMs = config.userOpReceiptTimeoutMs === undefined ? 120_000 : config.userOpReceiptTimeoutMs;
  const userOpReceiptPollMs = config.userOpReceiptPollMs === undefined ? 2_000 : config.userOpReceiptPollMs;
  const bundlerRequestTimeoutMs = config.bundlerRequestTimeoutMs === undefined ? 30_000 : config.bundlerRequestTimeoutMs;
  // Upper bound mirrors bundlerRequestTimeoutMs below and
  // waitForSponsoredCalls (daily1214 S1): an uncapped receipt timeout
  // makes the poll deadline effectively infinite, so the
  // outcome-UNKNOWN UserOpTimeoutError would never surface.
  if (
    !Number.isSafeInteger(userOpReceiptTimeoutMs) ||
    userOpReceiptTimeoutMs <= 0 ||
    userOpReceiptTimeoutMs > MAX_TIMER_TIMEOUT_MS
  ) {
    throw new ConfigurationError(`userOpReceiptTimeoutMs must be a positive integer (ms) no greater than ${MAX_TIMER_TIMEOUT_MS}, got: ${typeof userOpReceiptTimeoutMs === 'number' ? String(userOpReceiptTimeoutMs) : typeof userOpReceiptTimeoutMs}.`);
  }
  if (
    !Number.isSafeInteger(userOpReceiptPollMs) ||
    userOpReceiptPollMs <= 0 ||
    userOpReceiptPollMs > MAX_TIMER_TIMEOUT_MS
  ) {
    throw new ConfigurationError(`userOpReceiptPollMs must be a positive integer (ms) no greater than ${MAX_TIMER_TIMEOUT_MS}, got: ${typeof userOpReceiptPollMs === 'number' ? String(userOpReceiptPollMs) : typeof userOpReceiptPollMs}.`);
  }
  if (
    !Number.isSafeInteger(bundlerRequestTimeoutMs) ||
    bundlerRequestTimeoutMs <= 0 ||
    bundlerRequestTimeoutMs > MAX_TIMER_TIMEOUT_MS
  ) {
    // Upper bound mirrors BundlerClient (daily1214 S1): above 2^31-1
    // the AbortSignal timer overflows to 1 ms, inverting the intent.
    throw new ConfigurationError(`bundlerRequestTimeoutMs must be a positive integer (ms) no greater than ${MAX_TIMER_TIMEOUT_MS}, got: ${typeof bundlerRequestTimeoutMs === 'number' ? String(bundlerRequestTimeoutMs) : typeof bundlerRequestTimeoutMs}.`);
  }
  if (config.signUserOp !== undefined && typeof config.signUserOp !== 'function') {
    throw new ConfigurationError('signUserOp must be a function ({ userOpHash, account }) => Promise<Hex>.');
  }
  if (config.verifyContracts !== undefined && typeof config.verifyContracts !== 'boolean') {
    throw new ConfigurationError('verifyContracts must be a boolean.');
  }
  if (
    config.publicClient !== undefined &&
    (config.publicClient === null ||
      typeof config.publicClient !== 'object' ||
      typeof (config.publicClient as PublicClient).readContract !== 'function' ||
      typeof (config.publicClient as PublicClient).getChainId !== 'function')
  ) {
    throw new ConfigurationError('publicClient must be a viem PublicClient (with readContract / getChainId).');
  }

  const chain = resolveChain(chainId, rpcUrl);
  const publicClient =
    config.publicClient ??
    createPublicClient({
      chain,
      // Single endpoint stays a plain http transport (unchanged
      // behaviour); fallbacks engage only when configured.
      transport:
        rpcUrls.length === 1 ? http(rpcUrl) : fallback(rpcUrls.map((u) => http(u))),
    });

  // Frozen (Phase 8.5.84, S2): the resolved config is the client's
  // source of truth for addresses/policy; a caller mutating the
  // object handed back by `gasPass.config` must not silently
  // re-point a live client at different contracts.
  return Object.freeze({
    walletClient,
    publicClient,
    policyId: validPolicyId,
    accountAddress: validAccount,
    bundlerUrl,
    entryPointAddress,
    registryAddress,
    paymasterAddress,
    rpcUrl,
    rpcUrls,
    chainId,
    chain,
    initCode,
    paymasterVerificationGasLimit,
    paymasterPostOpGasLimit,
    validityWindowSeconds,
    reservation,
    gasLimits,
    signUserOp: config.signUserOp,
    userOpReceiptTimeoutMs,
    userOpReceiptPollMs,
    bundlerRequestTimeoutMs,
    verifyContracts: config.verifyContracts ?? true,
  });
}
