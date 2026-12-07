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
 *   they are project-deployed contracts and no deployment exists yet.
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
  assertAddress,
  assertBytes32,
  assertHttpUrl,
  assertPositiveBigint,
} from './validation.js';

/** Pharos Atlantic Testnet — verified network facts (docs/PHAROS_COMPATIBILITY.md). */
export const PHAROS_ATLANTIC_CHAIN_ID = 688689;
export const PHAROS_ATLANTIC_RPC_URL = 'https://atlantic.dplabs-internal.com';
export const PHAROS_ATLANTIC_EXPLORER_URL = 'https://atlantic.pharosscan.xyz';

/** Canonical EntryPoint v0.7.0 on Atlantic (verified on-chain, docs/BUNDLER.md §3). */
export const ENTRYPOINT_V07_ADDRESS = '0x0000000071727De22E5E9d8BAf0edAc6f37da032' as Address;

/** Canonical SenderCreator v0.7.0 on Atlantic (Canonical Contracts page). */
export const SENDER_CREATOR_V07_ADDRESS = '0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C' as Address;

export const pharosAtlanticChain: Chain = defineChain({
  id: PHAROS_ATLANTIC_CHAIN_ID,
  name: 'Pharos Atlantic Testnet',
  nativeCurrency: { name: 'PHRS', symbol: 'PHRS', decimals: 18 },
  rpcUrls: { default: { http: [PHAROS_ATLANTIC_RPC_URL] } },
  blockExplorers: {
    default: { name: 'PharosScan', url: PHAROS_ATLANTIC_EXPLORER_URL },
  },
});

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
  /** GasPassRegistry deployment address — REQUIRED, no default (not yet deployed). */
  registryAddress: Address;
  /** GasPassPaymaster deployment address — REQUIRED, no default (not yet deployed). */
  paymasterAddress: Address;
  /** JSON-RPC URL for chain reads. Default: the Atlantic public RPC. */
  rpcUrl?: string;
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
  /** Gas limit the paymaster may spend validating the UserOp. Default: the bundler's estimate (fallback 100_000). */
  paymasterVerificationGasLimit?: bigint;
  /** Gas limit the paymaster may spend in postOp settlement. Default: the bundler's estimate (fallback 50_000). */
  paymasterPostOpGasLimit?: bigint;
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
  chainId: number;
  chain: Chain;
  initCode: Hex | undefined;
  /** Undefined here means "use the bundler estimate, fallback 100_000". */
  paymasterVerificationGasLimit: bigint | undefined;
  /** Undefined here means "use the bundler estimate, fallback 50_000". */
  paymasterPostOpGasLimit: bigint | undefined;
  gasLimits: { callGasLimit?: bigint; verificationGasLimit?: bigint; preVerificationGas?: bigint } | undefined;
  signUserOp: ((args: { userOpHash: Hex; account: Address }) => Promise<Hex>) | undefined;
  userOpReceiptTimeoutMs: number;
  userOpReceiptPollMs: number;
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

/**
 * Validate and resolve init config. Throws {@link ConfigurationError} /
 * {@link ValidationError} on anything missing or malformed — before any
 * network call is made.
 */
export function resolveConfig(config: GasPassInitConfig): ResolvedGasPassConfig {
  if (config === null || typeof config !== 'object') {
    throw new ConfigurationError(`GasPass.init() expects a config object, got ${typeof config}.`);
  }
  const { walletClient, policyId, accountAddress, sponsorshipProvider } = config;

  if (!walletClient || typeof walletClient !== 'object' || typeof (walletClient as WalletClient).signMessage !== 'function') {
    throw new ConfigurationError(
      'walletClient is required and must be a viem WalletClient (with signMessage). The SDK never accepts a raw private key.',
    );
  }
  const validPolicyId = assertBytes32(policyId, 'policyId');
  const validAccount = assertAddress(accountAddress, 'accountAddress');

  if (sponsorshipProvider === null || typeof sponsorshipProvider !== 'object') {
    throw new ConfigurationError('sponsorshipProvider is required: { bundlerUrl, registryAddress, paymasterAddress, ... }.');
  }
  const bundlerUrl = assertHttpUrl(sponsorshipProvider.bundlerUrl, 'sponsorshipProvider.bundlerUrl');
  const entryPointAddress =
    sponsorshipProvider.entryPointAddress === undefined
      ? ENTRYPOINT_V07_ADDRESS
      : assertAddress(sponsorshipProvider.entryPointAddress, 'sponsorshipProvider.entryPointAddress');
  // Registry / paymaster: REQUIRED, no defaults — no deployment exists yet.
  if (sponsorshipProvider.registryAddress === undefined) {
    throw new ConfigurationError(
      'sponsorshipProvider.registryAddress is required: the GasPassRegistry deployment address. There is no default — the contracts are not deployed yet.',
    );
  }
  if (sponsorshipProvider.paymasterAddress === undefined) {
    throw new ConfigurationError(
      'sponsorshipProvider.paymasterAddress is required: the GasPassPaymaster deployment address. There is no default — the contracts are not deployed yet.',
    );
  }
  const registryAddress = assertAddress(sponsorshipProvider.registryAddress, 'sponsorshipProvider.registryAddress');
  const paymasterAddress = assertAddress(sponsorshipProvider.paymasterAddress, 'sponsorshipProvider.paymasterAddress');

  const rpcUrl =
    sponsorshipProvider.rpcUrl === undefined
      ? PHAROS_ATLANTIC_RPC_URL
      : assertHttpUrl(sponsorshipProvider.rpcUrl, 'sponsorshipProvider.rpcUrl');
  const chainId = sponsorshipProvider.chainId ?? PHAROS_ATLANTIC_CHAIN_ID;
  if (!Number.isInteger(chainId) || chainId <= 0) {
    throw new ConfigurationError(`sponsorshipProvider.chainId must be a positive integer, got: ${String(chainId)}.`);
  }

  let initCode: Hex | undefined;
  if (config.initCode !== undefined) {
    if (typeof config.initCode !== 'string' || !isHex(config.initCode) || size(config.initCode) < 20) {
      throw new ConfigurationError(
        'initCode must be 0x-prefixed hex of at least 20 bytes (factory address ++ factoryData).',
      );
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

  let gasLimits: ResolvedGasPassConfig['gasLimits'];
  if (config.gasLimits !== undefined) {
    gasLimits = {};
    if (config.gasLimits.callGasLimit !== undefined) {
      gasLimits.callGasLimit = assertPositiveBigint(config.gasLimits.callGasLimit, 'gasLimits.callGasLimit');
    }
    if (config.gasLimits.verificationGasLimit !== undefined) {
      gasLimits.verificationGasLimit = assertPositiveBigint(config.gasLimits.verificationGasLimit, 'gasLimits.verificationGasLimit');
    }
    if (config.gasLimits.preVerificationGas !== undefined) {
      gasLimits.preVerificationGas = assertPositiveBigint(config.gasLimits.preVerificationGas, 'gasLimits.preVerificationGas');
    }
  }

  const userOpReceiptTimeoutMs = config.userOpReceiptTimeoutMs ?? 120_000;
  const userOpReceiptPollMs = config.userOpReceiptPollMs ?? 2_000;
  if (!Number.isInteger(userOpReceiptTimeoutMs) || userOpReceiptTimeoutMs <= 0) {
    throw new ConfigurationError(`userOpReceiptTimeoutMs must be a positive integer (ms), got: ${String(userOpReceiptTimeoutMs)}.`);
  }
  if (!Number.isInteger(userOpReceiptPollMs) || userOpReceiptPollMs <= 0) {
    throw new ConfigurationError(`userOpReceiptPollMs must be a positive integer (ms), got: ${String(userOpReceiptPollMs)}.`);
  }

  const chain = resolveChain(chainId, rpcUrl);
  const publicClient =
    config.publicClient ?? createPublicClient({ chain, transport: http(rpcUrl) });

  return {
    walletClient,
    publicClient,
    policyId: validPolicyId,
    accountAddress: validAccount,
    bundlerUrl,
    entryPointAddress,
    registryAddress,
    paymasterAddress,
    rpcUrl,
    chainId,
    chain,
    initCode,
    paymasterVerificationGasLimit,
    paymasterPostOpGasLimit,
    gasLimits,
    signUserOp: config.signUserOp,
    userOpReceiptTimeoutMs,
    userOpReceiptPollMs,
    verifyContracts: config.verifyContracts ?? true,
  };
}
