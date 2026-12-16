/**
 * reservation.ts — SDK reservation client (ERC-7562 R8).
 *
 * Pre-validation reservation, per `SponsorshipReservation.sol`:
 * `reserve()` commits worst-case sponsorship quota for one UserOp hash
 * BEFORE the bundler simulates/submits it, so two reserved ops cannot
 * both be admitted against the same quota; `settle()` (paymaster-only,
 * called from `postOp`) reconciles against the actual settled cost.
 * The SDK never calls `settle()` — that is the paymaster's job.
 *
 * What this client does:
 * - Creation + inspection: `reserve()`, `getReservation()`,
 *   `hasReservation()`, `isActive()`, `reservedFor()`,
 *   `reservedForExcluding()`.
 * - Lifecycle: `markValidated()` (Pending → Reserved, after bundler
 *   simulation succeeds), `release()` (manual free),
 *   `releaseExpired()` (permissionless sweep of one expired
 *   reservation), `markFailed()` (op abandoned pre-inclusion),
 *   `sweepExpired()` (best-effort batch sweep).
 * - Protection: client-side duplicate check before any transaction
 *   (a userOpHash can hold a reservation at most once, ever — terminal
 *   states are permanent replay protection on-chain too); a per-user
 *   async mutex serializes concurrent `reserve()` calls so two
 *   in-flight reserves for the same hash cannot both reach the chain;
 *   expiry is validated client-side against chain time before sending.
 * - Typed errors: every contract revert decodes via errors.ts
 *   (ReservationAlreadyExists, InvalidReservationStatus,
 *   InsufficientQuotaForReservation, ReservationExceedsMaxSpend, ...).
 *
 * Authorization (contract-defined, NOT an SDK invention):
 * `reserve()` / `markValidated()` / `markFailed()` may be called by an
 * owner-authorized reserver OR by the user themself — where "the user"
 * means the transaction sender IS the `user` address. The SDK sends
 * from `walletClient.account`, which is normally an EOA while `user`
 * is the smart account, so in practice the deployment owner must grant
 * that account the reserver role (`setReserver`) before the SDK can
 * pre-reserve; otherwise the contract reverts `CallerNotReserver`
 * (decoded to `ReservationCallerNotAuthorizedError`). `release()` also
 * allows the reservation's own user. `releaseExpired()` is
 * permissionless. `settle()` is paymaster-only.
 *
 * Costs (honest): `reserve()` is a separate on-chain transaction paid
 * by the wallet account (NOT sponsored) — pre-reservation costs gas
 * and needs a funded wallet. A reservation that is never settled stays
 * committed until it is released, marked failed, or expires (TTL ≤
 * 3600 s) and is swept; until then it understates available quota
 * (fail-closed direction).
 *
 * R6 note: the contract side (Phase 8.3, parallel work) stores an
 * hour-bucket `expiresEpoch` (`expiresAt / 1 hours`) alongside the
 * absolute `expiresAt`, and the validation-path read
 * `reservedForExcluding` compares the registry's STORED hour epoch
 * against it instead of `block.timestamp` — so it executes no
 * TIMESTAMP. This client only reads the contract's own view functions
 * (`getReservation`, `isActive`, `reservedForExcluding`), so it needs
 * no change for that; the `expiresEpoch` it reports is whatever the
 * contract reports. `isActive` still uses the absolute `expiresAt`,
 * and `releaseExpired` still uses the absolute `expiresAt` — both are
 * execution-phase / off-chain-monitor concerns, not validation.
 *
 * Chain/contract identity (improve2 S1): every write first verifies
 * — against the LIVE endpoints, not caller-supplied objects — that
 * both clients are on the expected chain (default Pharos Atlantic
 * 688689; other deployments opt in via `expectedChainId`), that the
 * ledger and its immutable registry/paymaster bindings hold code,
 * and, for `reserve()`, that the configured paymaster is actually
 * wired to this ledger (`paymaster.reservation() == address`) on
 * the same registry/stream-controller unit. Reserving into a ledger
 * validation never reads would report quota committed when it is
 * not. Lifecycle writes deliberately do NOT require the paymaster
 * binding, so cleanup stays possible after an unwire/rewire. See
 * chainIdentity.ts for the policy and its honest limits.
 *
 * The reservation amount for a UserOp is its worst-case cost — see
 * `computeWorstCaseCost` in userOp.ts (the paymaster's
 * `_checkGasBoundAndCost` figure, exactly replicable off-chain).
 */
import {
  getAddress,
  zeroAddress,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { gasPassReservationAbi } from './reservation-abi.generated.js';
import { gasPassPaymasterAbi } from './inspection-abis.generated.js';
import {
  ConfigurationError,
  ReservationAlreadyExistsError,
  ReservationAmountError,
  ReservationError,
  ReservationExpiryError,
  ReservationInvalidStatusError,
  ReservationNotConfiguredError,
  ReservationNotFoundError,
  sanitizeErrorText,
  decodeSponsorshipError,
  GasPassErrorCode,
} from './errors.js';
import {
  assertContractCode,
  assertExpectedChainId,
  assertSameAddress,
  readIdentityAddress,
  resolveExpectedChainId,
  resolveWriteChain,
  verifyChainIdentity,
} from './chainIdentity.js';
import { PHAROS_ATLANTIC_CHAIN_ID } from './config.js';
import {
  MAX_UINT256,
  assertAddress,
  assertBytes32,
  assertMinedReceipt,
  assertNoUnknownKeys,
  assertNonZeroAddress,
  assertNonZeroBytes32,
  assertPositiveBigint,
  assertTransactionHash,
} from './validation.js';

/** Contract maximum reservation lifetime (SponsorshipReservation.sol). */
export const MAX_RESERVATION_TTL_SECONDS = 3600;
/** Default reservation lifetime: matches the paymaster's default validityWindow (900 s). */
export const DEFAULT_RESERVATION_TTL_SECONDS = 900;

/** Reservation lifecycle (SponsorshipReservation.sol ReservationStatus). */
export const ReservationStatus = {
  None: 0,
  Pending: 1,
  Reserved: 2,
  Settled: 3,
  Released: 4,
  Failed: 5,
} as const;
export type ReservationStatus = (typeof ReservationStatus)[keyof typeof ReservationStatus];
// Frozen (bughunt-s1): status comparisons throughout this module read
// these values; a runtime mutation rewrote the lifecycle mapping.
Object.freeze(ReservationStatus);

export const RESERVATION_STATUS_NAMES = Object.freeze(['None', 'Pending', 'Reserved', 'Settled', 'Released', 'Failed'] as const);

/** One reservation record, as the contract stores it. */
export interface Reservation {
  userOpHash: Hex;
  policyId: Hex;
  user: Address;
  reservedAmount: bigint;
  settledAmount: bigint;
  releasedAmount: bigint;
  shortfall: bigint;
  createdAt: bigint;
  expiresAt: bigint;
  /** Hour-bucket of `expiresAt` (Phase 8.3, R6): `expiresAt / 1 hours`. The validation-path exclusion check compares the registry's stored hour epoch against this, not `block.timestamp`. */
  expiresEpoch: bigint;
  streamId: Hex;
  status: ReservationStatus;
}

/** Options for a single `reserve()` call (overrides the client defaults). */
export interface ReserveOptions {
  /** Stream the op's quota draws on (bytes32(0) = base only). Default: the paymaster's linked stream for (policyId, user), or 0 if none. */
  streamId?: Hex;
  /** Reservation lifetime in seconds (1..3600). Default: the client's default TTL (900). */
  ttlSeconds?: number;
}

export interface ReservationClientConfig {
  publicClient: PublicClient;
  walletClient: WalletClient;
  /** SponsorshipReservation deployment address. address(0) = not configured: writes throw ReservationNotConfiguredError. */
  reservationAddress: Address;
  policyId: Hex;
  /** The UserOp sender (smart account) the reservations are created for. */
  accountAddress: Address;
  /** Paymaster address — needed to read the linked stream (`streamOf`) and to resolve the reservation address. */
  paymasterAddress?: Address;
  /** Default reservation TTL in seconds (1..3600). Default: 900. */
  defaultTtlSeconds?: number;
  /** Chain for `writeContract` (defaults to the wallet client's chain). Explicit `undefined` is accepted (e.g. `publicClient.chain` on a chain-less client). */
  chain?: Chain | undefined;
  /**
   * Chain ID writes must land on, verified live (`eth_chainId` on
   * both clients) before every write. Default: Pharos Atlantic
   * (688689). A deployment on any other chain (local anvil, a
   * future Pharos network) MUST set this explicitly — passing a
   * `chain` object for another chain without it refuses, so chain
   * identity is never silently caller-supplied. The main `GasPass`
   * client passes its configured chainId through automatically.
   */
  expectedChainId?: number | undefined;
}

export interface SweepResult {
  userOpHash: Hex;
  /** True when an expired reservation was released by this sweep. */
  swept: boolean;
  /** Why nothing was swept (e.g. 'not-expired', 'not-found', 'already-terminal'). */
  reason?: string;
}

/** Read the reservation contract address the paymaster is wired to (address(0) = none configured). */
export async function resolveReservationAddress(
  publicClient: PublicClient,
  paymasterAddress: Address,
): Promise<Address> {
  let raw: unknown;
  try {
    raw = await publicClient.readContract({
      address: assertNonZeroAddress(paymasterAddress, 'paymasterAddress'),
      abi: gasPassPaymasterAbi,
      functionName: 'reservation',
    });
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  // Validate the returned value (Phase 8.5.84, S2): a cast alone
  // would let a malformed RPC answer flow into address comparisons.
  return assertAddress(raw, 'paymaster.reservation()');
}

/** Read the stream linked to (policyId, user) on the paymaster (bytes32(0) = base only). */
export async function readLinkedStreamId(
  publicClient: PublicClient,
  paymasterAddress: Address,
  policyId: Hex,
  user: Address,
): Promise<Hex> {
  let raw: unknown;
  try {
    raw = await publicClient.readContract({
      address: assertNonZeroAddress(paymasterAddress, 'paymasterAddress'),
      abi: gasPassPaymasterAbi,
      functionName: 'streamOf',
      args: [assertBytes32(policyId, 'policyId'), assertAddress(user, 'user')],
    });
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  return assertBytes32(raw, 'paymaster.streamOf()');
}

// Reservation read integrity (aro-improve S1): every read that drives
// a quota decision or a lifecycle transition is validated fail-closed,
// mirroring activation.ts (Round 23). Previously hasReservation /
// isActive / reservedFor / reservedForExcluding were cast-trusted: a
// truthy non-boolean ("false", 1, {}) read as "exists/active", a falsy
// one (0, "", null) read as "no reservation / not committed" and let
// reserve() spend gas on a duplicate the contract then reverts, and a
// string/negative reservedFor fed quota arithmetic that understates
// committed quota — the fail-open direction. A malformed or lying RPC
// must stop the client, never steer it.
function assertBooleanRead(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') {
    throw new ReservationError(
      `${what} returned a non-boolean (${typeof value}); refusing to drive reservation decisions from a malformed read.`,
      GasPassErrorCode.RESERVATION_ERROR,
      { details: { what } },
    );
  }
  return value;
}

function assertUint256Read(value: unknown, what: string): bigint {
  if (typeof value !== 'bigint' || value < 0n || value > MAX_UINT256) {
    throw new ReservationError(
      `${what} returned ${typeof value === 'bigint' ? value.toString() : `a ${typeof value}`}, not a uint256; refusing to drive reservation decisions from a malformed read.`,
      GasPassErrorCode.RESERVATION_ERROR,
      { details: { what } },
    );
  }
  return value;
}

function parseReservation(userOpHash: Hex, raw: unknown): Reservation {
  // Strict shape validation (Phase 8.5.84, S2): the old parser let
  // raw SyntaxErrors / viem errors escape and accepted negative
  // amounts, boolean status, and malformed policy/stream IDs.
  const malformed = (field: string): ReservationError =>
    new ReservationError(
      `Reservation ${userOpHash} returned a malformed ${field}.`,
      GasPassErrorCode.RESERVATION_ERROR,
      { details: { userOpHash, field } },
    );
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw malformed('record');
  const r = raw as Record<string, unknown>;
  const asBig = (v: unknown, field: string): bigint => {
    if (typeof v === 'bigint' && v >= 0n && v <= MAX_UINT256) return v;
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
    throw malformed(field);
  };
  const asBytes32 = (v: unknown, field: string): Hex => {
    try {
      return assertBytes32(v, field);
    } catch {
      throw malformed(field);
    }
  };
  if (typeof r.status !== 'number' && typeof r.status !== 'bigint') throw malformed('status');
  const status = Number(r.status);
  // Status None cannot be returned: getReservation reverts
  // ReservationNotFound for it on-chain, so a None record is a
  // fabricated/zeroed answer, not a reservation (aro-improve S1).
  if (!Number.isInteger(status) || status < 1 || status > 5) throw malformed('status');
  let user: Address;
  try {
    user = getAddress(String(r.user));
  } catch {
    throw malformed('user');
  }
  const record: Reservation = {
    userOpHash,
    policyId: asBytes32(r.policyId, 'policyId'),
    user,
    reservedAmount: asBig(r.reservedAmount, 'reservedAmount'),
    settledAmount: asBig(r.settledAmount, 'settledAmount'),
    releasedAmount: asBig(r.releasedAmount, 'releasedAmount'),
    shortfall: asBig(r.shortfall, 'shortfall'),
    createdAt: asBig(r.createdAt, 'createdAt'),
    expiresAt: asBig(r.expiresAt, 'expiresAt'),
    expiresEpoch: asBig(r.expiresEpoch, 'expiresEpoch'),
    streamId: asBytes32(r.streamId, 'streamId'),
    status: status as ReservationStatus,
  };
  // Contract invariants (SponsorshipReservation.sol reserve/settle/
  // _release/markFailed; aro-improve S1): a record violating them
  // cannot exist on-chain, so it must not drive quota decisions —
  // e.g. a Settled record whose settled+released exceeds
  // reserved+shortfall fabricates freed quota, and an expiry window
  // longer than MAX_RESERVATION_TTL fabricates commitment duration.
  const zeroBytes32 = `0x${'00'.repeat(32)}`;
  if (record.policyId.toLowerCase() === zeroBytes32) throw malformed('policyId (zero)');
  if (record.user === zeroAddress) throw malformed('user (zero)');
  if (record.reservedAmount === 0n) throw malformed('reservedAmount (zero)');
  if (record.createdAt === 0n) throw malformed('createdAt (zero)');
  if (
    record.expiresAt <= record.createdAt ||
    record.expiresAt - record.createdAt > BigInt(MAX_RESERVATION_TTL_SECONDS)
  ) {
    throw malformed('expiresAt (outside createdAt..createdAt+MAX_RESERVATION_TTL)');
  }
  if (record.expiresEpoch !== record.expiresAt / 3600n) throw malformed('expiresEpoch');
  switch (record.status) {
    case ReservationStatus.Pending:
    case ReservationStatus.Reserved:
    case ReservationStatus.Failed:
      if (record.settledAmount !== 0n || record.releasedAmount !== 0n || record.shortfall !== 0n) {
        throw malformed('settled/released/shortfall (must be 0 before settle/release)');
      }
      break;
    case ReservationStatus.Released:
      if (
        record.settledAmount !== 0n ||
        record.shortfall !== 0n ||
        record.releasedAmount !== record.reservedAmount
      ) {
        throw malformed('releasedAmount (release frees exactly reservedAmount)');
      }
      break;
    case ReservationStatus.Settled: {
      const expectedReleased =
        record.reservedAmount > record.settledAmount
          ? record.reservedAmount - record.settledAmount
          : 0n;
      const expectedShortfall =
        record.settledAmount > record.reservedAmount
          ? record.settledAmount - record.reservedAmount
          : 0n;
      if (record.releasedAmount !== expectedReleased || record.shortfall !== expectedShortfall) {
        throw malformed('settled accounting (released/shortfall do not reconcile)');
      }
      break;
    }
  }
  return record;
}

/** Client for the SponsorshipReservation ledger: reserve, validate, release and inspect per-UserOp reservations for one policy, with contract-identity checks before every write. */
export class GasPassReservationClient {
  private readonly publicClient: PublicClient;
  private readonly walletClient: WalletClient;
  private readonly reservationAddress: Address;
  private readonly policyId: Hex;
  private readonly accountAddress: Address;
  private readonly paymasterAddress: Address | undefined;
  private readonly defaultTtlSeconds: number;
  private readonly chain: Chain | undefined;
  private readonly expectedChainIdConfig: number | undefined;
  /** Chain object from the last successful identity verification. */
  private verifiedWriteChain: Chain | undefined;
  /**
   * Cached contract-identity verification per strictness mode. The
   * ledger's registry/paymaster/streamController bindings are
   * immutable, so they are verified once per client; the LIVE chain
   * ids and (for reserve) the mutable paymaster wiring are
   * re-verified on every write regardless of this cache.
   */
  private identityCache: Partial<
    Record<'reserve' | 'lifecycle', Promise<{ streamController: Address }>>
  > = {};
  /** Per-user write mutex: chains concurrent writes so same-hash reserves serialize. */
  private readonly writeQueues = new Map<string, Promise<unknown>>();

  constructor(config: ReservationClientConfig) {
    if (config === null || typeof config !== 'object') {
      throw new ConfigurationError('GasPassReservationClient expects a config object.');
    }
    // Unknown keys are a typo, not a feature (aro-improve S1; same
    // rule as Rounds 15/18/25): a misspelled `paymasterAddress`
    // would silently drop the linked-stream read and reserve
    // base-only, and a misspelled `defaultTtlSeconds` would silently
    // change the commitment window.
    assertNoUnknownKeys(config, 'GasPassReservationClient config', [
      'publicClient', 'walletClient', 'reservationAddress', 'policyId',
      'accountAddress', 'paymasterAddress', 'defaultTtlSeconds', 'chain',
      'expectedChainId',
    ]);
    if (
      config.publicClient === null ||
      typeof config.publicClient !== 'object' ||
      typeof (config.publicClient as PublicClient).readContract !== 'function'
    ) {
      throw new ConfigurationError('publicClient must be a viem PublicClient (with readContract).');
    }
    if (
      config.walletClient === null ||
      typeof config.walletClient !== 'object' ||
      typeof (config.walletClient as WalletClient).writeContract !== 'function'
    ) {
      throw new ConfigurationError('walletClient must be a viem WalletClient (with writeContract).');
    }
    this.publicClient = config.publicClient;
    this.walletClient = config.walletClient;
    this.reservationAddress = assertAddress(config.reservationAddress, 'reservationAddress');
    this.policyId = assertNonZeroBytes32(config.policyId, 'policyId');
    this.accountAddress = assertNonZeroAddress(config.accountAddress, 'accountAddress');
    this.paymasterAddress =
      config.paymasterAddress === undefined ? undefined : assertNonZeroAddress(config.paymasterAddress, 'paymasterAddress');
    const ttl = config.defaultTtlSeconds === undefined ? DEFAULT_RESERVATION_TTL_SECONDS : config.defaultTtlSeconds;
    if (!Number.isInteger(ttl) || ttl <= 0 || ttl > MAX_RESERVATION_TTL_SECONDS) {
      throw new ConfigurationError(
        `defaultTtlSeconds must be an integer in 1..${MAX_RESERVATION_TTL_SECONDS} (contract MAX_RESERVATION_TTL), got: ${typeof ttl === 'number' ? String(ttl) : typeof ttl}.`,
      );
    }
    this.defaultTtlSeconds = ttl;
    this.chain = config.chain ?? (config.walletClient.chain as Chain | undefined);
    this.expectedChainIdConfig =
      config.expectedChainId === undefined
        ? undefined
        : assertExpectedChainId(config.expectedChainId, 'GasPassReservationClient');
    if (this.expectedChainIdConfig !== undefined) {
      // An explicitly configured expectation must already agree with
      // every declared chain object — that inconsistency is a wiring
      // bug, refused at construction. (With no explicit expectation
      // the Atlantic default is enforced at write time instead, so
      // read-only use of the client is unaffected.)
      resolveExpectedChainId(this.chainIdentityConfig());
    }
  }

  private chainIdentityConfig() {
    return {
      publicClient: this.publicClient,
      walletClient: this.walletClient,
      chain: this.chain,
      expectedChainId: this.expectedChainIdConfig,
      what: 'GasPassReservationClient',
    };
  }

  /** Chain ID writes must land on (default Pharos Atlantic 688689). */
  get expectedChainId(): number {
    return this.expectedChainIdConfig ?? PHAROS_ATLANTIC_CHAIN_ID;
  }

  /**
   * Fail-closed identity verification before a write (improve2 S1).
   * Live chain ids are checked on EVERY call; contract identity
   * (code existence + immutable bindings, plus the paymaster unit
   * binding for `reserve`) is verified once per client and cached.
   * `reserve` additionally re-reads the mutable
   * `paymaster.reservation()` wiring on every call: creating a
   * commitment in a ledger the paymaster no longer reads must
   * refuse, while lifecycle cleanup after an unwire must not.
   */
  private async verifyWriteIdentity(
    mode: 'reserve' | 'lifecycle',
  ): Promise<{ streamController: Address }> {
    this.requireConfigured();
    const { writeChain } = await verifyChainIdentity(this.chainIdentityConfig());
    this.verifiedWriteChain = writeChain;
    const cached = this.identityCache[mode] ?? (mode === 'lifecycle' ? this.identityCache.reserve : undefined);
    let identity: { streamController: Address };
    if (cached !== undefined) {
      identity = await cached;
    } else {
      const pending = this.verifyContractIdentity(mode);
      this.identityCache[mode] = pending;
      try {
        identity = await pending;
      } catch (err) {
        // Do not cache failures: fixing the wiring and retrying on
        // the same client must be possible.
        if (this.identityCache[mode] === pending) delete this.identityCache[mode];
        throw err;
      }
    }
    if (mode === 'reserve' && this.paymasterAddress !== undefined) {
      const wired = await readIdentityAddress(
        this.publicClient,
        this.paymasterAddress,
        gasPassPaymasterAbi,
        'reservation',
        'paymaster.reservation()',
        { allowZero: true },
      );
      assertSameAddress(
        wired,
        this.reservationAddress,
        `Paymaster ${this.paymasterAddress} is wired to reservation ledger ${wired}, not ${this.reservationAddress}. Reserving here would commit quota in a ledger paymaster validation never reads; refusing to reserve. Wire the paymaster to this ledger (paymaster.setReservation) or pass the ledger it is wired to.`,
        { paymasterAddress: this.paymasterAddress },
      );
    }
    return identity;
  }

  /** One-time contract identity: code + immutable bindings (+ unit binding for reserve). */
  private async verifyContractIdentity(
    mode: 'reserve' | 'lifecycle',
  ): Promise<{ streamController: Address }> {
    const what = 'GasPassReservationClient';
    await assertContractCode(this.publicClient, this.reservationAddress, 'SponsorshipReservation', what);
    const registry = await readIdentityAddress(
      this.publicClient, this.reservationAddress, gasPassReservationAbi, 'registry', 'reservation.registry()',
    );
    await assertContractCode(this.publicClient, registry, 'GasPassRegistry (reservation.registry())', what);
    const storedPaymaster = await readIdentityAddress(
      this.publicClient, this.reservationAddress, gasPassReservationAbi, 'paymaster', 'reservation.paymaster()',
    );
    await assertContractCode(this.publicClient, storedPaymaster, 'GasPassPaymaster (reservation.paymaster())', what);
    const streamController = await readIdentityAddress(
      this.publicClient, this.reservationAddress, gasPassReservationAbi, 'streamController',
      'reservation.streamController()', { allowZero: true },
    );
    if (streamController !== zeroAddress) {
      await assertContractCode(this.publicClient, streamController, 'GasStreamController (reservation.streamController())', what);
    }
    if (this.paymasterAddress !== undefined) {
      await assertContractCode(this.publicClient, this.paymasterAddress, 'GasPassPaymaster', what);
      if (mode === 'reserve') {
        // Same-unit binding: the paymaster that will validate/settle
        // must share this ledger's registry and stream controller.
        // (reservation.paymaster() is the deploy-time settle leg and
        // is deliberately NOT required to equal paymasterAddress: a
        // paymaster wired to this ledger settles via the policy leg.
        // The live wiring itself is re-read on every reserve above.)
        const paymasterRegistry = await readIdentityAddress(
          this.publicClient, this.paymasterAddress, gasPassPaymasterAbi, 'registry', 'paymaster.registry()',
        );
        assertSameAddress(
          paymasterRegistry, registry,
          `Paymaster ${this.paymasterAddress} is on registry ${paymasterRegistry}, but reservation ledger ${this.reservationAddress} is bound to registry ${registry}. They are not the same GasPass unit; refusing to reserve.`,
          { paymasterAddress: this.paymasterAddress, reservationAddress: this.reservationAddress },
        );
        const paymasterController = await readIdentityAddress(
          this.publicClient, this.paymasterAddress, gasPassPaymasterAbi, 'streamController',
          'paymaster.streamController()', { allowZero: true },
        );
        assertSameAddress(
          paymasterController, streamController,
          `Paymaster ${this.paymasterAddress} uses stream controller ${paymasterController}, but reservation ledger ${this.reservationAddress} is bound to ${streamController}. Stream quota would be read from a different controller than the reservation checks; refusing to reserve.`,
          { paymasterAddress: this.paymasterAddress, reservationAddress: this.reservationAddress },
        );
      }
    }
    return { streamController };
  }

  get address(): Address {
    return this.reservationAddress;
  }

  get configured(): boolean {
    return this.reservationAddress !== zeroAddress;
  }

  /** Serialize writes for one user: the previous write's promise, then this one. */
  private async withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
    const key = `${this.policyId}:${this.accountAddress.toLowerCase()}`;
    const prev = this.writeQueues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => current);
    this.writeQueues.set(key, tail);
    // A previous write's rejection must not block the queue.
    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      // Drop the queue entry when this write is the tail (Phase
      // 8.5.84, S2): otherwise the map retains a promise chain that
      // grows by one link per write for the client's lifetime.
      if (this.writeQueues.get(key) === tail) this.writeQueues.delete(key);
    }
  }

  /** Chain time (latest block timestamp) — reservations expire against chain time, not the local clock. */
  private async chainNowSeconds(): Promise<bigint> {
    let block: unknown;
    try {
      block = await this.publicClient.getBlock({ blockTag: 'latest' });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    // The expiry sent on-chain is derived from this read: a string /
    // float / negative / zero timestamp would build an expiresAt the
    // contract reverts (gas spent) or, worse, a commitment window
    // the caller never asked for. Fail before sending (aro-improve S1).
    const timestamp =
      block !== null && typeof block === 'object'
        ? (block as Record<string, unknown>).timestamp
        : undefined;
    if (typeof timestamp !== 'bigint' || timestamp <= 0n || timestamp > MAX_UINT256) {
      throw new ReservationError(
        `Latest block timestamp is malformed (${typeof timestamp}); refusing to derive a reservation expiry from it.`,
        GasPassErrorCode.RESERVATION_ERROR,
        { details: { timestamp: typeof timestamp } },
      );
    }
    return timestamp;
  }

  private requireConfigured(): void {
    if (!this.configured) {
      throw new ReservationNotConfiguredError(
        'No reservation contract is configured (reservation address is 0x0). The paymaster treats address(0) as "no reservation layer"; wire one via paymaster.setReservation() or pass an explicit reservation address.',
      );
    }
  }

  private requireWalletAccount(): NonNullable<WalletClient['account']> {
    const account = this.walletClient.account;
    if (!account) {
      throw new ConfigurationError(
        'walletClient has no account set. Reservation writes are transactions sent from the wallet account.',
      );
    }
    return account;
  }

  private async writeReservation(
    functionName: 'reserve' | 'markValidated' | 'release' | 'releaseExpired' | 'markFailed',
    args: readonly unknown[],
  ): Promise<Hex> {
    this.requireConfigured();
    const account = this.requireWalletAccount();
    let hash: Hex;
    try {
      hash = await this.walletClient.writeContract({
        address: this.reservationAddress,
        abi: gasPassReservationAbi,
        functionName,
        args: args as never,
        account,
        // Bind the transaction to the identity-verified chain object.
        // `null` (wallet-chosen chain) is never used: the wallet
        // switching chains between verification and signing must
        // surface as a viem chain-mismatch, not a wrong-chain write.
        chain:
          this.verifiedWriteChain ??
          resolveWriteChain(this.chainIdentityConfig(), resolveExpectedChainId(this.chainIdentityConfig())),
      });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    hash = assertTransactionHash(hash, `reservation ${functionName} transaction hash`);
    let receipt;
    try {
      receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    if (
      assertMinedReceipt(receipt, {
        hash,
        to: this.reservationAddress,
        label: `reservation ${functionName}`,
      }) === 'reverted'
    ) {
      throw new ReservationError(
        `Reservation ${functionName} transaction ${hash} was included but reverted.`,
        GasPassErrorCode.RESERVATION_ERROR,
        { details: { hash, functionName } },
      );
    }
    return hash;
  }

  /**
   * Commit `amount` of quota for one UserOp hash.
   * Fail-closed checks, in order: configured, amount > 0, TTL in range,
   * no existing reservation for this hash (client-side duplicate check —
   * no transaction is sent for a duplicate), linked stream resolved,
   * expiry from chain time. The contract re-checks everything on-chain
   * (duplicate hash incl. terminal states, maxSpendPerTx, quota
   * availability, stream cancellation) — the client checks exist to
   * fail fast without spending gas, never to replace the on-chain ones.
   * Returns the created reservation (read back after mining).
   */
  async reserve(userOpHash: Hex, amount: bigint, options?: ReserveOptions): Promise<Reservation> {
    if (options !== undefined) {
      if (options === null || typeof options !== 'object' || Array.isArray(options)) {
        throw new ConfigurationError('reserve options must be an object when given.');
      }
      // A typo'd `ttlSecond`/`streamID` must not silently fall back
      // to the default TTL / linked stream (aro-improve S1).
      assertNoUnknownKeys(options, 'reserve options', ['streamId', 'ttlSeconds']);
    }
    const hash = assertBytes32(userOpHash, 'userOpHash');
    const value = assertPositiveBigint(amount, 'amount');
    if (value > MAX_UINT256) {
      throw new ReservationAmountError(`Reservation amount ${value.toString()} exceeds uint256.`, GasPassErrorCode.RESERVATION_INVALID_AMOUNT, {
        details: { amount: value.toString() },
      });
    }
    const ttlSeconds = options?.ttlSeconds === undefined ? this.defaultTtlSeconds : options.ttlSeconds;
    if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0 || ttlSeconds > MAX_RESERVATION_TTL_SECONDS) {
      throw new ReservationExpiryError(
        `ttlSeconds must be an integer in 1..${MAX_RESERVATION_TTL_SECONDS} (contract MAX_RESERVATION_TTL), got: ${typeof ttlSeconds === 'number' ? String(ttlSeconds) : typeof ttlSeconds}.`,
      );
    }
    // Identity before any read that drives the write (improve2 S1):
    // configured, live chain ids, contract code/bindings, and the
    // paymaster's live wiring to this ledger.
    this.requireConfigured();
    const identity = await this.verifyWriteIdentity('reserve');
    const streamId =
      options?.streamId === undefined
        ? this.paymasterAddress === undefined
          ? (`0x${'00'.repeat(32)}` as Hex)
          : await readLinkedStreamId(this.publicClient, this.paymasterAddress, this.policyId, this.accountAddress)
        : assertBytes32(options.streamId, 'streamId');
    if (streamId !== (`0x${'00'.repeat(32)}` as Hex) && identity.streamController === zeroAddress) {
      throw new ReservationError(
        `Reservation names stream ${streamId}, but ledger ${this.reservationAddress} has no stream controller wired (reservation.streamController() is address(0)); the contract would revert ReservationStreamNotConfigured. Refusing before sending.`,
        GasPassErrorCode.RESERVATION_ERROR,
        { details: { streamId, reservationAddress: this.reservationAddress } },
      );
    }

    return this.withWriteLock(async () => {
      // Duplicate / replay protection (client-side): re-checked inside
      // the lock so two concurrent reserves for the same hash cannot
      // both pass. The contract enforces the same rule on-chain.
      if (await this.hasReservation(hash)) {
        throw new ReservationAlreadyExistsError(
          `A reservation already exists for userOpHash ${hash} (any status, including terminal ones). A userOpHash can hold a reservation at most once, ever — use a fresh UserOp (new nonce).`,
          { details: { userOpHash: hash } },
        );
      }
      const now = await this.chainNowSeconds();
      const expiresAt = now + BigInt(ttlSeconds);
      await this.writeReservation('reserve', [hash, this.policyId, this.accountAddress, value, streamId, expiresAt]);
      const created = await this.getReservation(hash);
      if (created === null) {
        throw new ReservationNotFoundError(
          `Reservation ${hash} was mined but cannot be read back.`,
          { details: { userOpHash: hash } },
        );
      }
      // Read-back identity (aro-improve S1): a mined receipt proves
      // *a* call succeeded, not that the record now read is the
      // commitment this caller asked for. A wrong-ledger wiring or
      // malformed RPC returning another policy/user/amount/expiry —
      // or an already-terminal record — would let the caller submit
      // the UserOp believing quota is committed when it is not.
      // Pending or Reserved both mean committed (a concurrent
      // markValidated may legitimately land first); terminal does not.
      if (
        created.policyId.toLowerCase() !== this.policyId.toLowerCase() ||
        created.user.toLowerCase() !== this.accountAddress.toLowerCase() ||
        created.reservedAmount !== value ||
        created.streamId.toLowerCase() !== streamId.toLowerCase() ||
        created.expiresAt !== expiresAt ||
        (created.status !== ReservationStatus.Pending &&
          created.status !== ReservationStatus.Reserved)
      ) {
        throw new ReservationError(
          `Reservation ${hash} read back after mining does not match the requested commitment (policy/user/amount/stream/expiry/status); refusing to treat quota as committed.`,
          GasPassErrorCode.RESERVATION_ERROR,
          { details: { userOpHash: hash, status: created.status } },
        );
      }
      // Wiring continuity (improve2 S1): if the paymaster was
      // unwired/rewired while the reserve mined, the commitment now
      // sits in a ledger validation does not read — report failure,
      // never a committed reservation.
      if (this.paymasterAddress !== undefined) {
        const wired = await readIdentityAddress(
          this.publicClient, this.paymasterAddress, gasPassPaymasterAbi, 'reservation',
          'paymaster.reservation()', { allowZero: true },
        );
        assertSameAddress(
          wired, this.reservationAddress,
          `Reservation ${hash} mined, but paymaster ${this.paymasterAddress} is now wired to ledger ${wired}, not ${this.reservationAddress}; the commitment is invisible to validation. Refusing to report quota as committed.`,
          { userOpHash: hash, paymasterAddress: this.paymasterAddress },
        );
      }
      return created;
    });
  }

  /** Foreign-reservation guard (deep hunt): this client is bound to
   * one (policyId, account); lifecycle writes on another policy/user
   * reservation must refuse locally instead of freeing quota the
   * caller does not own. releaseExpired stays permissionless. */
  private assertOwnReservation(existing: Reservation, hash: Hex): void {
    if (
      existing.policyId.toLowerCase() !== this.policyId.toLowerCase() ||
      existing.user.toLowerCase() !== this.accountAddress.toLowerCase()
    ) {
      throw new ConfigurationError(
        `Reservation ${hash} belongs to policy ${existing.policyId} / user ${existing.user}, not this client's policy ${this.policyId} / account ${this.accountAddress}; refusing a foreign lifecycle write.`,
        { details: { userOpHash: hash } },
      );
    }
  }

  /**
   * Record that the reserved UserOp passed bundler simulation
   * (Pending → Reserved). Pure bookkeeping: it does not change the
   * committed amount, and an op that settles without this step still
   * settles — the step exists so the monitor can tell "reserved before
   * validation" apart from "reserved but never validated".
   */
  async markValidated(userOpHash: Hex): Promise<Reservation> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    return this.withWriteLock(async () => {
      // Chain/contract identity before the read that drives this
      // write; skipped when unconfigured so the existing
      // not-found semantics for address(0) are preserved.
      if (this.configured) await this.verifyWriteIdentity('lifecycle');
      const existing = await this.getReservation(hash);
      if (existing === null) {
        throw new ReservationNotFoundError(`No reservation exists for userOpHash ${hash}.`, {
          details: { userOpHash: hash },
        });
      }
      this.assertOwnReservation(existing, hash);
      if (existing.status !== ReservationStatus.Pending) {
        throw new ReservationInvalidStatusError(
          `Reservation ${hash} is ${RESERVATION_STATUS_NAMES[existing.status]} — markValidated needs Pending.`,
          { details: { userOpHash: hash, status: existing.status } },
        );
      }
      await this.writeReservation('markValidated', [hash]);
      // Settled is also accepted: the op may legitimately settle
      // (postOp) between the markValidated receipt and this read.
      return this.requireReservation(hash, {
        before: existing,
        statuses: [ReservationStatus.Reserved, ReservationStatus.Settled],
      });
    });
  }

  /**
   * Free a Pending/Reserved reservation without settling (op abandoned
   * before inclusion). Callable by a reserver or by the reservation's
   * own user.
   */
  async release(userOpHash: Hex): Promise<Reservation> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    return this.withWriteLock(async () => {
      // Chain/contract identity before the read that drives this
      // write; skipped when unconfigured so the existing
      // not-found semantics for address(0) are preserved.
      if (this.configured) await this.verifyWriteIdentity('lifecycle');
      const existing = await this.getReservation(hash);
      if (existing === null) {
        throw new ReservationNotFoundError(`No reservation exists for userOpHash ${hash}.`, {
          details: { userOpHash: hash },
        });
      }
      this.assertOwnReservation(existing, hash);
      if (existing.status !== ReservationStatus.Pending && existing.status !== ReservationStatus.Reserved) {
        throw new ReservationInvalidStatusError(
          `Reservation ${hash} is ${RESERVATION_STATUS_NAMES[existing.status]} — release needs Pending or Reserved.`,
          { details: { userOpHash: hash, status: existing.status } },
        );
      }
      await this.writeReservation('release', [hash]);
      return this.requireReservation(hash, { before: existing, statuses: [ReservationStatus.Released] });
    });
  }

  /**
   * Free an EXPIRED Pending/Reserved reservation. Permissionless: anyone
   * can sweep. Client-side expiry check first (against chain time) so
   * an unexpired release attempt fails fast with a typed error instead
   * of a reverting transaction.
   */
  async releaseExpired(userOpHash: Hex): Promise<Reservation> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    return this.withWriteLock(async () => {
      // Chain/contract identity before the read that drives this
      // write; skipped when unconfigured so the existing
      // not-found semantics for address(0) are preserved.
      if (this.configured) await this.verifyWriteIdentity('lifecycle');
      const existing = await this.getReservation(hash);
      if (existing === null) {
        throw new ReservationNotFoundError(`No reservation exists for userOpHash ${hash}.`, {
          details: { userOpHash: hash },
        });
      }
      if (existing.status !== ReservationStatus.Pending && existing.status !== ReservationStatus.Reserved) {
        throw new ReservationInvalidStatusError(
          `Reservation ${hash} is ${RESERVATION_STATUS_NAMES[existing.status]} — releaseExpired needs Pending or Reserved.`,
          { details: { userOpHash: hash, status: existing.status } },
        );
      }
      const now = await this.chainNowSeconds();
      if (now <= existing.expiresAt) {
        throw new ReservationExpiryError(
          `Reservation ${hash} has not expired yet (expiresAt ${existing.expiresAt}, chain time ${now}). releaseExpired reverts until expiry; use release() for an early manual free.`,
          GasPassErrorCode.RESERVATION_NOT_EXPIRED,
          { details: { userOpHash: hash, expiresAt: existing.expiresAt, now } },
        );
      }
      await this.writeReservation('releaseExpired', [hash]);
      return this.requireReservation(hash, { before: existing, statuses: [ReservationStatus.Released] });
    });
  }

  /**
   * Mark a Pending/Reserved reservation as failed (the op was rejected
   * preflight / dropped by the bundler and will never be included).
   * Frees the committed amount. Called by the reserver, which observes
   * the failure off-chain.
   */
  async markFailed(userOpHash: Hex, reason: string): Promise<Reservation> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    if (typeof reason !== 'string' || reason.length === 0 || reason.length > 256) {
      throw new ConfigurationError('markFailed requires a non-empty reason string of at most 256 characters (it is stored on-chain).');
    }
    // Stored/emitted on-chain forever (deep hunt): refuse credential
    // shaped or control-character reasons instead of publishing them.
    if (/[\u0000-\u001f\u007f]/.test(reason) || sanitizeErrorText(reason) !== reason) {
      throw new ConfigurationError('markFailed reason must not contain credentials or control characters (it is stored on-chain).');
    }
    return this.withWriteLock(async () => {
      // Chain/contract identity before the read that drives this
      // write; skipped when unconfigured so the existing
      // not-found semantics for address(0) are preserved.
      if (this.configured) await this.verifyWriteIdentity('lifecycle');
      const existing = await this.getReservation(hash);
      if (existing === null) {
        throw new ReservationNotFoundError(`No reservation exists for userOpHash ${hash}.`, {
          details: { userOpHash: hash },
        });
      }
      this.assertOwnReservation(existing, hash);
      if (existing.status !== ReservationStatus.Pending && existing.status !== ReservationStatus.Reserved) {
        throw new ReservationInvalidStatusError(
          `Reservation ${hash} is ${RESERVATION_STATUS_NAMES[existing.status]} — markFailed needs Pending or Reserved.`,
          { details: { userOpHash: hash, status: existing.status } },
        );
      }
      await this.writeReservation('markFailed', [hash, reason]);
      return this.requireReservation(hash, { before: existing, statuses: [ReservationStatus.Failed] });
    });
  }

  /**
   * Read back a reservation that must exist (post-write); null is an
   * inconsistency, not a result. When `expected` is given, the
   * read-back must also show the transition actually landed and the
   * immutable fields unchanged (aro-improve S1): returning a record
   * still Pending/Reserved after release/markFailed would tell the
   * caller quota is freed when it is still committed, and a record
   * for a different policy/user/amount is not this reservation.
   */
  private async requireReservation(
    hash: Hex,
    expected?: { before: Reservation; statuses: readonly ReservationStatus[] },
  ): Promise<Reservation> {
    const found = await this.getReservation(hash);
    if (found === null) {
      throw new ReservationNotFoundError(
        `Reservation ${hash} was mined but cannot be read back.`,
        { details: { userOpHash: hash } },
      );
    }
    if (expected !== undefined) {
      const b = expected.before;
      if (
        !expected.statuses.includes(found.status) ||
        found.policyId.toLowerCase() !== b.policyId.toLowerCase() ||
        found.user.toLowerCase() !== b.user.toLowerCase() ||
        found.reservedAmount !== b.reservedAmount ||
        found.streamId.toLowerCase() !== b.streamId.toLowerCase() ||
        found.createdAt !== b.createdAt ||
        found.expiresAt !== b.expiresAt
      ) {
        throw new ReservationError(
          `Reservation ${hash} read back after mining does not show the expected transition (status ${RESERVATION_STATUS_NAMES[found.status]}, expected ${expected.statuses.map((st) => RESERVATION_STATUS_NAMES[st]).join(' or ')}) or its immutable fields changed; refusing to report the transition as done.`,
          GasPassErrorCode.RESERVATION_ERROR,
          { details: { userOpHash: hash, status: found.status } },
        );
      }
    }
    return found;
  }

  /** Full reservation record, or null when no reservation exists for the hash. */
  async getReservation(userOpHash: Hex): Promise<Reservation | null> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    if (!this.configured) return null;
    try {
      const raw = await this.publicClient.readContract({
        address: this.reservationAddress,
        abi: gasPassReservationAbi,
        functionName: 'getReservation',
        args: [hash],
      });
      return parseReservation(hash, raw);
    } catch (err) {
      const decoded = decodeSponsorshipError(err);
      if (decoded instanceof ReservationNotFoundError) return null;
      throw decoded;
    }
  }

  /** True when a reservation exists for this hash (any status, including terminal ones). */
  async hasReservation(userOpHash: Hex): Promise<boolean> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    if (!this.configured) return false;
    try {
      return assertBooleanRead(
        await this.publicClient.readContract({
          address: this.reservationAddress,
          abi: gasPassReservationAbi,
          functionName: 'hasReservation',
          args: [hash],
        }),
        'reservation.hasReservation()',
      );
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }

  /** True when a reservation exists and is still active (Pending/Reserved) and unexpired. */
  async isActive(userOpHash: Hex): Promise<boolean> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    if (!this.configured) return false;
    try {
      return assertBooleanRead(
        await this.publicClient.readContract({
          address: this.reservationAddress,
          abi: gasPassReservationAbi,
          functionName: 'isActive',
          args: [hash],
        }),
        'reservation.isActive()',
      );
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }

  /** Total amount currently committed by Pending/Reserved reservations for (policyId, user). */
  async reservedFor(policyId?: Hex, user?: Address): Promise<bigint> {
    if (!this.configured) return 0n;
    try {
      return assertUint256Read(
        await this.publicClient.readContract({
          address: this.reservationAddress,
          abi: gasPassReservationAbi,
          functionName: 'reservedFor',
          args: [
            policyId === undefined ? this.policyId : assertBytes32(policyId, 'policyId'),
            user === undefined ? this.accountAddress : assertAddress(user, 'user'),
          ],
        }),
        'reservation.reservedFor()',
      );
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }

  /** Like `reservedFor`, but excluding the caller's OWN active, unexpired reservation for this hash. */
  async reservedForExcluding(userOpHash: Hex, policyId?: Hex, user?: Address): Promise<bigint> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    if (!this.configured) return 0n;
    try {
      return assertUint256Read(
        await this.publicClient.readContract({
          address: this.reservationAddress,
          abi: gasPassReservationAbi,
          functionName: 'reservedForExcluding',
          args: [
            policyId === undefined ? this.policyId : assertBytes32(policyId, 'policyId'),
            user === undefined ? this.accountAddress : assertAddress(user, 'user'),
            hash,
          ],
        }),
        'reservation.reservedForExcluding()',
      );
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }

  /**
   * Best-effort sweep of expired reservations from a candidate list.
   * Never throws for an individual hash: each outcome is reported, so
   * one stale or already-terminal hash cannot block the sweep of the
   * rest. Returns one entry per input hash.
   */
  async sweepExpired(userOpHashes: Hex[]): Promise<SweepResult[]> {
    if (!Array.isArray(userOpHashes)) {
      throw new ConfigurationError('sweepExpired expects an array of userOpHashes.');
    }
    // Snapshot (deep hunt): appending during the async sweep must
    // not extend it past the checked bound.
    const hashes = userOpHashes.slice();
    if (hashes.length > 1000) {
      throw new ConfigurationError(
        `sweepExpired accepts at most 1000 hashes per call (got ${hashes.length}); each sweep is a transaction — batch deliberately.`,
      );
    }
    if (this.configured) {
      // A wrong-chain/wrong-contract sweep must refuse outright, not
      // report every hash as an individual failure (improve2 S1).
      // Each releaseExpired below re-verifies the live chain ids.
      await this.verifyWriteIdentity('lifecycle');
    }
    const results: SweepResult[] = [];
    const seen = new Set<string>();
    for (const rawHash of hashes) {
      // Per-hash validation INSIDE the try (Phase 8.5.84, S2): one
      // malformed hash used to abort the whole sweep, contradicting
      // the never-throws-per-hash contract above.
      let hash: Hex;
      try {
        hash = assertBytes32(rawHash, 'userOpHash');
      } catch (err) {
        results.push({
          userOpHash: rawHash,
          swept: false,
          reason: err instanceof Error ? err.message : String(err),
        });
        continue;
      }
      if (seen.has(hash.toLowerCase())) {
        results.push({ userOpHash: hash, swept: false, reason: 'duplicate-in-input' });
        continue;
      }
      seen.add(hash.toLowerCase());
      try {
        const existing = await this.getReservation(hash);
        if (existing === null) {
          results.push({ userOpHash: hash, swept: false, reason: 'not-found' });
          continue;
        }
        if (existing.status !== ReservationStatus.Pending && existing.status !== ReservationStatus.Reserved) {
          results.push({
            userOpHash: hash,
            swept: false,
            reason: `already-terminal (${RESERVATION_STATUS_NAMES[existing.status]})`,
          });
          continue;
        }
        const now = await this.chainNowSeconds();
        if (now <= existing.expiresAt) {
          results.push({ userOpHash: hash, swept: false, reason: 'not-expired' });
          continue;
        }
        await this.releaseExpired(hash);
        results.push({ userOpHash: hash, swept: true });
      } catch (err) {
        const decoded = decodeSponsorshipError(err);
        results.push({ userOpHash: hash, swept: false, reason: decoded.message });
      }
    }
    return results;
  }
}
