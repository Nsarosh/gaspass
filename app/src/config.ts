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
  /** 'live' or 'demo', from VITE_DATA_SOURCE (unset/invalid = 'demo',
   *  the fail-closed local default; the hosted production build sets
   *  'live' in app/.env.production). Demo never touches the network. */
  dataSource: DataSource;
  rpcUrl: string;
  chainId: number;
  entryPointAddress: Address;
  /** Null until a verified deployment is configured. */
  registryAddress: Address | null;
  paymasterAddress: Address | null;
  /** Optional extra paymasters scanned by the detector feed only
   *  (per-policy unit + ScopedAuthorization proof unit). They never
   *  become the adapter's configured paymaster and never block core
   *  reads; unset/malformed = simply not scanned, named as a partial
   *  gap by the feed. Config (env), never hardcoded here. */
  unitPaymasterAddress?: Address | null;
  proofPaymasterAddress?: Address | null;
  streamControllerAddress: Address | null;
  nftAddress: Address | null;
  /** TrustRegistry (Feature 3). Null until a deployment is configured;
   * live trust reads throw UNCONFIGURED until then. NOT part of
   * missingLiveAddresses: the other live reads must keep working
   * without a trust deployment. */
  trustRegistryAddress: Address | null;
  /** Default inspection values for the hosted/live build: the query
   *  bar is prefilled with these so a first-time visitor (a judge)
   *  sees live paymaster/budget values immediately instead of an
   *  empty state gated on two blank fields. Public identifiers only
   *  (a policy ID and a public operator address), clearly labelled
   *  in the UI as editable defaults. Null when unset/invalid — the
   *  query then starts empty exactly as before. */
  defaultPolicyId: Hex | null;
  defaultUserAddress: Address | null;
  /** Optional operator detector-indexer checkpoint URL
   *  (VITE_DETECTOR_INDEXER_URL, Sergeant 2b seam). Null = browser-
   *  local detector feed only (the hosted default; no indexer is
   *  claimed to exist). When set, the feed may reuse an indexer
   *  checkpoint (hash-verified, completeness indexer-attested and
   *  labelled) with RPC fallback. Production CSP connect-src must
   *  allow the origin or the browser blocks it and fallback applies. */
  detectorIndexerUrl?: string | null;
}

/*
 * Env validation (Phase 8.5.84, S3). Previously every VITE_* value was
 * trusted blindly: a malformed address was cast to `Address` and
 * counted as "configured", the zero address (streams OFF) also counted
 * as configured, a non-numeric VITE_CHAIN_ID became NaN and crashed
 * chain construction at render time, and any string was accepted as
 * the RPC URL. Invalid values now fail closed: contract addresses
 * become null (live mode reports UNCONFIGURED), chain/RPC fall back to
 * the verified Atlantic defaults, and every rejected variable is named
 * in `configIssues` so Settings can show it instead of hiding it.
 * Values are never echoed into issues (names only).
 */
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
export const ZERO_ADDRESS_VALUE = '0x0000000000000000000000000000000000000000';

/** Parse an env contract address. Null when unset, malformed, or the
 *  zero address (zero = "not deployed", e.g. streams OFF — it must
 *  never count as a configured live address). */
export function parseEnvAddress(raw: string | undefined): Address | null {
  const v = raw?.trim();
  if (!v) return null;
  if (!ADDRESS_RE.test(v)) return null;
  if (v.toLowerCase() === ZERO_ADDRESS_VALUE) return null;
  return v as Address;
}

/** Parse an env 32-byte hex value (e.g. a default policy ID). Null
 *  when unset, malformed, or the zero value — fail closed like the
 *  address parser, so a bad default never prefills the query bar. */
export function parseEnvBytes32(raw: string | undefined): Hex | null {
  const v = raw?.trim();
  if (!v) return null;
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) return null;
  if (/^0x0{64}$/.test(v)) return null;
  return v as Hex;
}

/** Parse an env chain id. Null when unset or not a positive integer. */
export function parseEnvChainId(raw: string | undefined): number | null {
  const v = raw?.trim();
  if (!v || !/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Parse an env RPC URL. Null when unset or not http(s). */
export function parseEnvRpcUrl(raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    // DAY1-S2: embedded credentials would be persisted in localStorage
    // and echoed by error paths — reject them outright. Plain http is
    // only acceptable for a local node; a remote http RPC can be
    // MITM'd into feeding the dashboard fabricated "live" data.
    if (u.username || u.password) return null;
    if (u.protocol === 'https:') return v;
    if (u.protocol === 'http:' &&
        (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]')) return v;
    return null;
  } catch {
    return null;
  }
}

/** Origin-only rendering of an RPC URL for display/errors: path and
 *  query routinely carry provider API keys and must never be shown. */
export function redactRpcUrl(raw: string): string {
  try {
    return new URL(raw).origin;
  } catch {
    return '[invalid rpc url]';
  }
}

/** May this RPC URL be persisted in localStorage? Only a bare origin
 *  (optional root slash). Path/query/fragment routinely carry
 *  provider API keys and the stated policy is that keys are never
 *  persisted or echoed — embedded userinfo credentials are already
 *  rejected by parseEnvRpcUrl, but a key-bearing path/query
 *  previously survived in localStorage across visits (audit-fix
 *  S3). Such URLs stay session-only: held in memory, applied to
 *  live reads, gone on reload. A non-canonical spelling (default
 *  port, uppercase host) is conservatively session-only too. */
export function isPersistableRpcUrl(raw: string): boolean {
  return redactRpcUrl(raw) === raw.replace(/\/$/, '');
}

/** import.meta.env is injected by Vite; guard so this module also
 *  loads under plain Node (unit tests) instead of throwing. */
const ENV: Record<string, string | undefined> =
  (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

/** Names of VITE_* variables that were set but rejected as invalid. */
export const configIssues: string[] = [];

function envAddress(name: string): Address | null {
  const raw = ENV[name];
  const parsed = parseEnvAddress(raw);
  if (raw?.trim() && parsed === null) configIssues.push(name);
  return parsed;
}

function envBytes32(name: string): Hex | null {
  const raw = ENV[name];
  const parsed = parseEnvBytes32(raw);
  if (raw?.trim() && parsed === null) configIssues.push(name);
  return parsed;
}

function envDataSource(): DataSource {
  const raw = ENV.VITE_DATA_SOURCE?.trim().toLowerCase();
  if (raw && raw !== 'live' && raw !== 'demo') configIssues.push('VITE_DATA_SOURCE');
  return raw === 'live' ? 'live' : 'demo';
}

function envRpcUrl(): string {
  const parsed = parseEnvRpcUrl(ENV.VITE_RPC_URL);
  if (ENV.VITE_RPC_URL?.trim() && parsed === null) configIssues.push('VITE_RPC_URL');
  return parsed ?? PHAROS_ATLANTIC_RPC_URL;
}

function envIndexerUrl(): string | null {
  // Same URL policy as the RPC URL: https, or http on localhost only,
  // never embedded credentials.
  const parsed = parseEnvRpcUrl(ENV.VITE_DETECTOR_INDEXER_URL);
  if (ENV.VITE_DETECTOR_INDEXER_URL?.trim() && parsed === null) {
    configIssues.push('VITE_DETECTOR_INDEXER_URL');
  }
  return parsed;
}

function envChainId(): number {
  const parsed = parseEnvChainId(ENV.VITE_CHAIN_ID);
  if (ENV.VITE_CHAIN_ID?.trim() && parsed === null) configIssues.push('VITE_CHAIN_ID');
  return parsed ?? PHAROS_ATLANTIC_CHAIN_ID;
}

export const config: DashboardConfig = {
  dataSource: envDataSource(),
  rpcUrl: envRpcUrl(),
  chainId: envChainId(),
  entryPointAddress:
    envAddress('VITE_ENTRYPOINT_ADDRESS') ?? ENTRYPOINT_V07_ADDRESS,
  registryAddress: envAddress('VITE_REGISTRY_ADDRESS'),
  paymasterAddress: envAddress('VITE_PAYMASTER_ADDRESS'),
  unitPaymasterAddress: envAddress('VITE_UNIT_PAYMASTER_ADDRESS'),
  proofPaymasterAddress: envAddress('VITE_PROOF_PAYMASTER_ADDRESS'),
  streamControllerAddress: envAddress('VITE_STREAM_CONTROLLER_ADDRESS'),
  nftAddress: envAddress('VITE_NFT_ADDRESS'),
  trustRegistryAddress: envAddress('VITE_TRUST_REGISTRY_ADDRESS'),
  defaultPolicyId: envBytes32('VITE_DEFAULT_POLICY_ID'),
  defaultUserAddress: envAddress('VITE_DEFAULT_USER_ADDRESS'),
  detectorIndexerUrl: envIndexerUrl(),
};

/**
 * Core addresses that must be configured before the live session can
 * be verified (registry + paymaster + NFT are deployed on Atlantic).
 * The stream controller and trust registry are deliberately NOT core:
 * streams are OFF and no TrustRegistry is deployed, so requiring them
 * made every live read UNCONFIGURED even though the deployed
 * contracts are perfectly readable. Reads that actually need those
 * contracts throw UNCONFIGURED individually (see liveAdapter), and
 * unconfiguredOptionalLiveAddresses() names them for display.
 */
export function missingLiveAddresses(cfg: DashboardConfig): string[] {
  const missing: string[] = [];
  // Zero/malformed addresses count as missing even when a caller built
  // the config by hand (8.5.84, S3) — "configured" must mean usable.
  if (!parseEnvAddress(cfg.registryAddress ?? undefined)) missing.push('VITE_REGISTRY_ADDRESS');
  if (!parseEnvAddress(cfg.paymasterAddress ?? undefined)) missing.push('VITE_PAYMASTER_ADDRESS');
  if (!parseEnvAddress(cfg.nftAddress ?? undefined)) missing.push('VITE_NFT_ADDRESS');
  return missing;
}

/** Optional live contracts with no deployment configured. Their reads
 *  report UNCONFIGURED / UNKNOWN; they never block core live reads. */
export function unconfiguredOptionalLiveAddresses(cfg: DashboardConfig): string[] {
  const unconfigured: string[] = [];
  if (!parseEnvAddress(cfg.streamControllerAddress ?? undefined)) unconfigured.push('VITE_STREAM_CONTROLLER_ADDRESS');
  if (!parseEnvAddress(cfg.trustRegistryAddress ?? undefined)) unconfigured.push('VITE_TRUST_REGISTRY_ADDRESS');
  return unconfigured;
}

/** Origins the production CSP `connect-src` allows (app/vite.config.ts
 *  + scripts/check-csp.mjs must stay in sync — hardening tests pin
 *  this list). A Settings RPC override to any other origin is blocked
 *  by the browser in production builds; Settings warns BEFORE saving
 *  instead of letting the user discover a silent NOT CONNECTED. */
export const CSP_ALLOWED_RPC_ORIGINS: readonly string[] = [
  'https://atlantic.dplabs-internal.com',
];

/** True when `raw`'s origin is reachable under the production CSP:
 *  the Atlantic RPC origin, or a localhost/127.0.0.1 http origin
 *  (connect-src allows http://localhost:* / http://127.0.0.1:*).
 *  Dev builds ship no CSP, so this is a production-only constraint —
 *  callers must only warn, never hard-reject, on this basis. */
export function rpcOriginAllowedByCsp(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
    return CSP_ALLOWED_RPC_ORIGINS.includes(u.origin);
  } catch {
    return false;
  }
}

export const ZERO_ADDRESS = ZERO_ADDRESS_VALUE as Address;
export const ZERO_BYTES32 =
  '0x0000000000000000000000000000000000000000000000000000000000000000' as Hex;

/** Demo identifiers — valid-shaped but obviously fake; only ever used by the demo adapter. */
export const DEMO_POLICY_ID =
  '0x1111111111111111111111111111111111111111111111111111111111111111' as Hex;
export const DEMO_USER =
  '0x1111111111111111111111111111111111111111' as Address;
export const DEMO_STREAM_ID =
  '0x2222222222222222222222222222222222222222222222222222222222222222' as Hex;
