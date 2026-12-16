/**
 * chainIdentity.ts — fail-closed chain/contract identity verification
 * for the standalone write paths (improve2 S1).
 *
 * The residual this closes: `GasPassReservationClient` and
 * `checkpointLinkedStream` are exported standalone, but unlike the
 * main `GasPass` client (whose `init()` verifies `eth_chainId` and
 * code existence — client.ts `verifyOnChain`), they trusted the
 * caller's wiring completely. A publicClient pointed at the wrong
 * chain, a wallet on a different chain than the RPC, a codeless or
 * wrong-contract address, or a reservation ledger the paymaster is
 * not actually wired to would all "work" until a transaction was
 * sent to the wrong place — or worse, a reservation was reported
 * committed in a ledger paymaster validation never reads.
 *
 * Policy (secure default, additive opt-in):
 * - The expected chain defaults to Pharos Atlantic (688689), the
 *   chain this SDK sponsors on. Deployments on any other chain
 *   (local anvil, a future Pharos network) must say so explicitly
 *   via `expectedChainId` — passing a `chain` object for another
 *   chain is NOT enough, because a chain object is exactly the
 *   caller-supplied identity this module exists to check. The main
 *   `GasPass` client passes its configured `chainId` through, so
 *   its consumers see no change.
 * - Before any write, the LIVE chain id is read from both clients
 *   (`getChainId()` = `eth_chainId`) and must equal the expected
 *   chain; any declared chain object (config / wallet / public)
 *   must agree too. A client that cannot report its chain id
 *   refuses the write — real viem clients always can.
 * - Contract addresses that a write targets (or whose wiring the
 *   write relies on) must hold code, and identity getters
 *   (`registry()`, `paymaster()`, `reservation()`,
 *   `streamController()`) must read back as a coherent unit. The
 *   per-module binding rules live in reservation.ts / stream.ts.
 *
 * Honest limit: this detects miswiring, wrong-chain endpoints and
 * codeless/wrong addresses. It cannot detect a Byzantine RPC that
 * fabricates consistent answers to every read — no client-side
 * check can; the on-chain contracts remain the enforcement point.
 */
import { zeroAddress, type Address, type Chain, type PublicClient, type WalletClient } from 'viem';
import { PHAROS_ATLANTIC_CHAIN_ID, pharosAtlanticChain } from './config.js';
import { ConfigurationError, decodeSponsorshipError, sanitizeErrorValue } from './errors.js';
import { assertAddress } from './validation.js';

/** Validate an `expectedChainId` config value (positive safe integer). */
export function assertExpectedChainId(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new ConfigurationError(
      `${what} expectedChainId must be a positive integer chain ID, got: ${typeof value === 'number' ? String(value) : typeof value}.`,
      { details: { expectedChainId: typeof value === 'number' ? value : typeof value } },
    );
  }
  return value;
}

export interface ChainIdentityConfig {
  publicClient: PublicClient;
  walletClient: WalletClient;
  /** Explicit chain object for writes, when the caller supplied one. */
  chain?: Chain | undefined;
  /** Explicit expected chain id; undefined = Pharos Atlantic default. */
  expectedChainId?: number | undefined;
  /** Human label for error messages, e.g. 'GasPassReservationClient'. */
  what: string;
}

/**
 * Resolve the expected chain id and check every DECLARED chain
 * object against it (synchronous; no RPC). Throws the migration
 * error when a non-Atlantic chain is declared without an explicit
 * `expectedChainId`.
 */
export function resolveExpectedChainId(config: ChainIdentityConfig): number {
  const { what } = config;
  const expected =
    config.expectedChainId === undefined
      ? PHAROS_ATLANTIC_CHAIN_ID
      : assertExpectedChainId(config.expectedChainId, what);
  const declared: Array<{ source: string; id: unknown }> = [
    { source: 'chain', id: config.chain?.id },
    { source: 'walletClient.chain', id: config.walletClient.chain?.id },
    { source: 'publicClient.chain', id: config.publicClient.chain?.id },
  ];
  for (const { source, id } of declared) {
    if (id === undefined) continue;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
      throw new ConfigurationError(
        `${what}: ${source}.id is not a valid chain ID; refusing to write with a malformed chain identity.`,
        { details: { source, expectedChainId: expected } },
      );
    }
    if (id !== expected) {
      throw new ConfigurationError(
        config.expectedChainId === undefined
          ? `${what}: ${source} declares chain ${id}, but no expectedChainId was configured, so the SDK default (Pharos Atlantic, ${PHAROS_ATLANTIC_CHAIN_ID}) applies and this write would target the wrong chain. If this deployment really is on chain ${id} (e.g. local anvil), pass expectedChainId: ${id} explicitly to opt in.`
          : `${what}: ${source} declares chain ${id}, but expectedChainId is ${expected}. Refusing to write with inconsistent chain identity — fix the client/chain wiring.`,
        { details: { source, declaredChainId: id, expectedChainId: expected } },
      );
    }
  }
  return expected;
}

/**
 * The chain object a write must be sent with: the caller's chain,
 * else the wallet's, else the Atlantic chain object when Atlantic
 * is expected. For a non-Atlantic expected chain with no chain
 * object anywhere there is nothing truthful to sign with, so the
 * write refuses instead of letting the wallet pick a chain.
 */
export function resolveWriteChain(config: ChainIdentityConfig, expectedChainId: number): Chain {
  const chain = config.chain ?? config.walletClient.chain;
  if (chain !== undefined) return chain;
  if (expectedChainId === PHAROS_ATLANTIC_CHAIN_ID) return pharosAtlanticChain;
  throw new ConfigurationError(
    `${config.what}: expectedChainId is ${expectedChainId} but no chain object was supplied (config chain / walletClient.chain), so the write cannot be bound to that chain. Pass the viem Chain for chain ${expectedChainId} as \`chain\`.`,
    { details: { expectedChainId } },
  );
}

async function liveChainId(
  client: PublicClient | WalletClient,
  source: string,
  what: string,
): Promise<number> {
  const getChainId = (client as { getChainId?: unknown }).getChainId;
  if (typeof getChainId !== 'function') {
    throw new ConfigurationError(
      `${what}: ${source} cannot report its chain ID (no getChainId); refusing to write without verifiable chain identity. Use a real viem client.`,
      { details: { source } },
    );
  }
  let raw: unknown;
  try {
    raw = await (getChainId as () => Promise<unknown>).call(client);
  } catch (err) {
    throw new ConfigurationError(
      `${what}: could not read the live chain ID from ${source} (eth_chainId failed); refusing to write on an unverified chain.`,
      { details: { source }, cause: sanitizeErrorValue(err) },
    );
  }
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw <= 0) {
    throw new ConfigurationError(
      `${what}: ${source} reported a malformed chain ID; refusing to write.`,
      { details: { source } },
    );
  }
  return raw;
}

/**
 * Verify, against the LIVE endpoints, that both clients are on the
 * expected chain. Returns the expected chain id and the chain
 * object writes must use. Call before any read that drives a write
 * and before the write itself.
 */
export async function verifyChainIdentity(
  config: ChainIdentityConfig,
): Promise<{ expectedChainId: number; writeChain: Chain }> {
  const expectedChainId = resolveExpectedChainId(config);
  const writeChain = resolveWriteChain(config, expectedChainId);
  const [publicChainId, walletChainId] = await Promise.all([
    liveChainId(config.publicClient, 'publicClient', config.what),
    liveChainId(config.walletClient, 'walletClient', config.what),
  ]);
  for (const [source, reported] of [
    ['publicClient', publicChainId],
    ['walletClient', walletChainId],
  ] as const) {
    if (reported !== expectedChainId) {
      throw new ConfigurationError(
        `${config.what}: ${source} is on chain ${reported} (live eth_chainId), but the expected chain is ${expectedChainId}${config.expectedChainId === undefined ? ` (Pharos Atlantic default — pass expectedChainId: ${reported} only if this deployment really is on chain ${reported})` : ''}. Refusing to write on the wrong chain.`,
        { details: { source, reportedChainId: reported, expectedChainId } },
      );
    }
  }
  return { expectedChainId, writeChain };
}

/** Require non-empty, well-formed bytecode at `address` on the public client's chain. */
export async function assertContractCode(
  publicClient: PublicClient,
  address: Address,
  label: string,
  what: string,
): Promise<void> {
  const getCode = (publicClient as { getCode?: unknown }).getCode;
  if (typeof getCode !== 'function') {
    throw new ConfigurationError(
      `${what}: publicClient cannot read contract code (no getCode); refusing to write to an unverifiable ${label} address ${address}. Use a real viem client.`,
      { details: { label, address } },
    );
  }
  let raw: unknown;
  try {
    raw = await (getCode as (args: { address: Address }) => Promise<unknown>).call(publicClient, {
      address,
    });
  } catch (err) {
    throw new ConfigurationError(
      `${what}: could not read code at ${label} address ${address}; refusing to write.`,
      { details: { label, address }, cause: sanitizeErrorValue(err) },
    );
  }
  if (
    typeof raw !== 'string' ||
    raw === '0x' ||
    !/^0x(?:[0-9a-fA-F]{2})+$/.test(raw)
  ) {
    throw new ConfigurationError(
      `${what}: ${label} address ${address} holds no code on the expected chain (eth_getCode returned ${typeof raw === 'string' ? `${raw.length} chars` : typeof raw}). It is the wrong address, the wrong chain, or the contract is not deployed there; refusing to write.`,
      { details: { label, address } },
    );
  }
}

/**
 * Read an address-valued identity getter (`registry()`, `paymaster()`,
 * ...) and validate it strictly. `allowZero` is for getters whose
 * zero value is a legitimate "not wired" state the caller handles.
 */
export async function readIdentityAddress(
  publicClient: PublicClient,
  address: Address,
  abi: readonly unknown[],
  functionName: string,
  label: string,
  options?: { allowZero?: boolean },
): Promise<Address> {
  let raw: unknown;
  try {
    raw = await publicClient.readContract({
      address,
      abi: abi as never,
      functionName: functionName as never,
    });
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  let value: Address;
  try {
    value = assertAddress(raw, label);
  } catch (err) {
    throw new ConfigurationError(
      `${label} returned a malformed address (${typeof raw === 'string' ? raw : typeof raw}); refusing to write against a fabricated identity read.`,
      { details: { label, address }, cause: sanitizeErrorValue(err) },
    );
  }
  if (options?.allowZero !== true && value === zeroAddress) {
    throw new ConfigurationError(
      `${label} returned address(0): the contract at ${address} is not wired as a GasPass unit (or is not the contract it claims to be); refusing to write.`,
      { details: { label, address } },
    );
  }
  return value;
}

/** Require two identity addresses to be the same contract (case-insensitive). */
export function assertSameAddress(
  actual: Address,
  expected: Address,
  message: string,
  details: Record<string, unknown>,
): void {
  if (actual.toLowerCase() !== expected.toLowerCase()) {
    throw new ConfigurationError(message, { details: { ...details, actual, expected } });
  }
}
