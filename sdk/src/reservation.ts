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
  ReservationCallerNotAuthorizedError,
  ReservationError,
  ReservationExpiryError,
  ReservationInvalidStatusError,
  ReservationNotConfiguredError,
  ReservationNotFoundError,
  decodeSponsorshipError,
  GasPassErrorCode,
} from './errors.js';
import {
  MAX_UINT256,
  assertAddress,
  assertBytes32,
  assertMinedReceipt,
  assertNonZeroAddress,
  assertPositiveBigint,
  assertTransactionHash,
} from './validation.js';

/** Contract maximum reservation lifetime (SponsorshipReservation.sol:190). */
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

export const RESERVATION_STATUS_NAMES = ['None', 'Pending', 'Reserved', 'Settled', 'Released', 'Failed'] as const;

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
    if (typeof v === 'bigint' && v >= 0n) return v;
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
  if (!Number.isInteger(status) || status < 0 || status > 5) throw malformed('status');
  let user: Address;
  try {
    user = getAddress(String(r.user));
  } catch {
    throw malformed('user');
  }
  return {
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
}

export class GasPassReservationClient {
  private readonly publicClient: PublicClient;
  private readonly walletClient: WalletClient;
  private readonly reservationAddress: Address;
  private readonly policyId: Hex;
  private readonly accountAddress: Address;
  private readonly paymasterAddress: Address | undefined;
  private readonly defaultTtlSeconds: number;
  private readonly chain: Chain | undefined;
  /** Per-user write mutex: chains concurrent writes so same-hash reserves serialize. */
  private readonly writeQueues = new Map<string, Promise<unknown>>();

  constructor(config: ReservationClientConfig) {
    if (config === null || typeof config !== 'object') {
      throw new ConfigurationError('GasPassReservationClient expects a config object.');
    }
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
    this.policyId = assertBytes32(config.policyId, 'policyId');
    this.accountAddress = assertNonZeroAddress(config.accountAddress, 'accountAddress');
    this.paymasterAddress =
      config.paymasterAddress === undefined ? undefined : assertNonZeroAddress(config.paymasterAddress, 'paymasterAddress');
    const ttl = config.defaultTtlSeconds ?? DEFAULT_RESERVATION_TTL_SECONDS;
    if (!Number.isInteger(ttl) || ttl <= 0 || ttl > MAX_RESERVATION_TTL_SECONDS) {
      throw new ConfigurationError(
        `defaultTtlSeconds must be an integer in 1..${MAX_RESERVATION_TTL_SECONDS} (contract MAX_RESERVATION_TTL), got: ${String(ttl)}.`,
      );
    }
    this.defaultTtlSeconds = ttl;
    this.chain = config.chain ?? (config.walletClient.chain as Chain | undefined);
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
    const block = await this.publicClient.getBlock({ blockTag: 'latest' });
    return block.timestamp;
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
        // viem requires an explicit chain (or null = use the wallet client's chain).
        chain: this.chain ?? (this.walletClient.chain as Chain | undefined) ?? null,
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
    const hash = assertBytes32(userOpHash, 'userOpHash');
    const value = assertPositiveBigint(amount, 'amount');
    if (value > MAX_UINT256) {
      throw new ReservationAmountError(`Reservation amount ${value.toString()} exceeds uint256.`, GasPassErrorCode.RESERVATION_INVALID_AMOUNT, {
        details: { amount: value.toString() },
      });
    }
    const ttlSeconds = options?.ttlSeconds ?? this.defaultTtlSeconds;
    if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0 || ttlSeconds > MAX_RESERVATION_TTL_SECONDS) {
      throw new ReservationExpiryError(
        `ttlSeconds must be an integer in 1..${MAX_RESERVATION_TTL_SECONDS} (contract MAX_RESERVATION_TTL), got: ${String(ttlSeconds)}.`,
      );
    }
    const streamId =
      options?.streamId === undefined
        ? this.paymasterAddress === undefined
          ? (`0x${'00'.repeat(32)}` as Hex)
          : await readLinkedStreamId(this.publicClient, this.paymasterAddress, this.policyId, this.accountAddress)
        : assertBytes32(options.streamId, 'streamId');

    return this.withWriteLock(async () => {
      this.requireConfigured();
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
      return created;
    });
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
      const existing = await this.getReservation(hash);
      if (existing === null) {
        throw new ReservationNotFoundError(`No reservation exists for userOpHash ${hash}.`, {
          details: { userOpHash: hash },
        });
      }
      if (existing.status !== ReservationStatus.Pending) {
        throw new ReservationInvalidStatusError(
          `Reservation ${hash} is ${RESERVATION_STATUS_NAMES[existing.status]} — markValidated needs Pending.`,
          { details: { userOpHash: hash, status: existing.status } },
        );
      }
      await this.writeReservation('markValidated', [hash]);
      return this.requireReservation(hash);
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
      const existing = await this.getReservation(hash);
      if (existing === null) {
        throw new ReservationNotFoundError(`No reservation exists for userOpHash ${hash}.`, {
          details: { userOpHash: hash },
        });
      }
      if (existing.status !== ReservationStatus.Pending && existing.status !== ReservationStatus.Reserved) {
        throw new ReservationInvalidStatusError(
          `Reservation ${hash} is ${RESERVATION_STATUS_NAMES[existing.status]} — release needs Pending or Reserved.`,
          { details: { userOpHash: hash, status: existing.status } },
        );
      }
      await this.writeReservation('release', [hash]);
      return this.requireReservation(hash);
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
      return this.requireReservation(hash);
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
    return this.withWriteLock(async () => {
      const existing = await this.getReservation(hash);
      if (existing === null) {
        throw new ReservationNotFoundError(`No reservation exists for userOpHash ${hash}.`, {
          details: { userOpHash: hash },
        });
      }
      if (existing.status !== ReservationStatus.Pending && existing.status !== ReservationStatus.Reserved) {
        throw new ReservationInvalidStatusError(
          `Reservation ${hash} is ${RESERVATION_STATUS_NAMES[existing.status]} — markFailed needs Pending or Reserved.`,
          { details: { userOpHash: hash, status: existing.status } },
        );
      }
      await this.writeReservation('markFailed', [hash, reason]);
      return this.requireReservation(hash);
    });
  }

  /** Read back a reservation that must exist (post-write); null is an inconsistency, not a result. */
  private async requireReservation(hash: Hex): Promise<Reservation> {
    const found = await this.getReservation(hash);
    if (found === null) {
      throw new ReservationNotFoundError(
        `Reservation ${hash} was mined but cannot be read back.`,
        { details: { userOpHash: hash } },
      );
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
      return (await this.publicClient.readContract({
        address: this.reservationAddress,
        abi: gasPassReservationAbi,
        functionName: 'hasReservation',
        args: [hash],
      })) as boolean;
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }

  /** True when a reservation exists and is still active (Pending/Reserved) and unexpired. */
  async isActive(userOpHash: Hex): Promise<boolean> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    if (!this.configured) return false;
    try {
      return (await this.publicClient.readContract({
        address: this.reservationAddress,
        abi: gasPassReservationAbi,
        functionName: 'isActive',
        args: [hash],
      })) as boolean;
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }

  /** Total amount currently committed by Pending/Reserved reservations for (policyId, user). */
  async reservedFor(policyId?: Hex, user?: Address): Promise<bigint> {
    if (!this.configured) return 0n;
    try {
      return (await this.publicClient.readContract({
        address: this.reservationAddress,
        abi: gasPassReservationAbi,
        functionName: 'reservedFor',
        args: [
          policyId === undefined ? this.policyId : assertBytes32(policyId, 'policyId'),
          user === undefined ? this.accountAddress : assertAddress(user, 'user'),
        ],
      })) as bigint;
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }

  /** Like `reservedFor`, but excluding the caller's OWN active, unexpired reservation for this hash. */
  async reservedForExcluding(userOpHash: Hex, policyId?: Hex, user?: Address): Promise<bigint> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    if (!this.configured) return 0n;
    try {
      return (await this.publicClient.readContract({
        address: this.reservationAddress,
        abi: gasPassReservationAbi,
        functionName: 'reservedForExcluding',
        args: [
          policyId === undefined ? this.policyId : assertBytes32(policyId, 'policyId'),
          user === undefined ? this.accountAddress : assertAddress(user, 'user'),
          hash,
        ],
      })) as bigint;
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
    if (userOpHashes.length > 1000) {
      throw new ConfigurationError(
        `sweepExpired accepts at most 1000 hashes per call (got ${userOpHashes.length}); each sweep is a transaction — batch deliberately.`,
      );
    }
    const results: SweepResult[] = [];
    const seen = new Set<string>();
    for (const rawHash of userOpHashes) {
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
