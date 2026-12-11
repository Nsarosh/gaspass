/**
 * config.ts — dashboard configuration.
 *
 * Address policy (mirrors sdk/src/config.ts):
 * - Network facts that ARE verified for Pharos Atlantic Testnet have
 *   defaults: chain ID 688689, public RPC
 *   https://atlantic.dplabs-internal.com, and the canonical EntryPoint
 *   v0.7.0 0x0000000071727De22E5E9d8BAf0edAc6f37da032. Every one of them
 *   is overridable via VITE_* env vars.
 * - The GasPassRegistry / GasPassPaymaster / GasPassNFT addresses have
 *   NO default: they are project-deployed contracts. A verified
 *   deployment DOES exist on Atlantic (commit 91998ce, singleton +
 *   unit funded and live since 2026-12-10/11 — see the Proof &
 *   Verification Center). They are REQUIRED for live mode — the adapter
 *   refuses to read live data without them rather than guessing an
 *   address. Never hardcode a deployment address: copy it from the
 *   deployment record into .env. The GasStreamController has no live
 *   value to copy — streams are OFF (zero address), so live mode stays
 *   UNCONFIGURED on that address until a controller is deployed.
 * - No mainnet address appears anywhere in this file.
 *
 * Bundler policy (docs/BUNDLER.md): NO public ERC-4337 bundler exists
 * for Pharos Atlantic. The dashboard performs READS only and never
 * needs a bundler; it never claims one exists.
 */
import type { Address, Hex } from 'viem';

export const PHAROS_ATLANTIC_CHAIN_ID = 688689;
export const PHAROS_ATLANTIC_RPC_URL = 'https://atlantic.dplabs-internal.com';
export const PHAROS_ATLANTIC_EXPLORER_URL = 'https://atlantic.pharosscan.xyz';
export const ENTRYPOINT_V07_ADDRESS =
  '0x0000000071727De22E5E9d8BAf0edAc6f37da032' as Address;

export type DataSource = 'live' | 'demo';

export interface DashboardConfig {
  /** 'demo' (default) or 'live'. Demo never touches the network. */
  dataSource: DataSource;
  rpcUrl: string;
  chainId: number;
  entryPointAddress: Address;
  /** Null until a verified deployment is configured. */
  registryAddress: Address | null;
  paymasterAddress: Address | null;
  streamControllerAddress: Address | null;
  nftAddress: Address | null;
  /** TrustRegistry (Feature 3). Null until a deployment is configured;
   * live trust reads throw UNCONFIGURED until then. NOT part of
   * missingLiveAddresses: the other live reads must keep working
   * without a trust deployment. */
  trustRegistryAddress: Address | null;
}

function envAddress(name: string): Address | null {
  const raw = (import.meta.env[name] as string | undefined)?.trim();
  if (!raw) return null;
  return raw as Address;
}

function envDataSource(): DataSource {
  const raw = (import.meta.env.VITE_DATA_SOURCE as string | undefined)?.trim().toLowerCase();
  return raw === 'live' ? 'live' : 'demo';
}

export const config: DashboardConfig = {
  dataSource: envDataSource(),
  rpcUrl:
    (import.meta.env.VITE_RPC_URL as string | undefined)?.trim() ||
    PHAROS_ATLANTIC_RPC_URL,
  chainId: Number(import.meta.env.VITE_CHAIN_ID ?? PHAROS_ATLANTIC_CHAIN_ID),
  entryPointAddress:
    envAddress('VITE_ENTRYPOINT_ADDRESS') ?? ENTRYPOINT_V07_ADDRESS,
  registryAddress: envAddress('VITE_REGISTRY_ADDRESS'),
  paymasterAddress: envAddress('VITE_PAYMASTER_ADDRESS'),
  streamControllerAddress: envAddress('VITE_STREAM_CONTROLLER_ADDRESS'),
  nftAddress: envAddress('VITE_NFT_ADDRESS'),
  trustRegistryAddress: envAddress('VITE_TRUST_REGISTRY_ADDRESS'),
};

/** Addresses that must be configured before any live read is attempted. */
export function missingLiveAddresses(cfg: DashboardConfig): string[] {
  const missing: string[] = [];
  if (!cfg.registryAddress) missing.push('VITE_REGISTRY_ADDRESS');
  if (!cfg.paymasterAddress) missing.push('VITE_PAYMASTER_ADDRESS');
  if (!cfg.streamControllerAddress) missing.push('VITE_STREAM_CONTROLLER_ADDRESS');
  if (!cfg.nftAddress) missing.push('VITE_NFT_ADDRESS');
  return missing;
}

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as Address;
export const ZERO_BYTES32 =
  '0x0000000000000000000000000000000000000000000000000000000000000000' as Hex;

/** Demo identifiers — valid-shaped but obviously fake; only ever used by the demo adapter. */
export const DEMO_POLICY_ID =
  '0x1111111111111111111111111111111111111111111111111111111111111111' as Hex;
export const DEMO_USER =
  '0x1111111111111111111111111111111111111111' as Address;
export const DEMO_STREAM_ID =
  '0x2222222222222222222222222222222222222222222222222222222222222222' as Hex;
