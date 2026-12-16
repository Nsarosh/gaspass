/**
 * client.ts — the `GasPass` core client: `init` / `activate` / `execute`.
 *
 * This is the whole public surface of the core SDK. The inspection
 * surface (policy / quota / entitlement reads) is NOT here — it belongs
 * to a separate module. No example integration, no README, no unit tests
 * live in this file either.
 *
 * Flow:
 * 1. `GasPass.init({...})` — validates the config, resolves the
 *    registry/paymaster addresses from it (Atlantic defaults only for
 *    the chain, RPC, and EntryPoint — never for deployments), and, unless
 *    disabled, verifies on-chain that the configured chain matches and
 *    that the registry, paymaster, and EntryPoint addresses hold code.
 * 2. `activate({ user?, expiry? })` — sends the on-chain
 *    `registry.authorizeUser(policyId, user, expiry)` transaction. The
 *    caller (the wallet) must be the policy sponsor or an admin, or the
 *    registry reverts `NotSponsorOrAdmin`. Defaults: `user` is the smart
 *    account address, `expiry` is 0 (never expires).
 * 3. `execute({ to, data, value? })` — builds a SimpleAccount-style
 *    `execute` UserOp, sponsors it through the GasPassPaymaster
 *    (`paymasterData = abi.encode(policyId, validUntil)`, 116-byte
 *    format — Phase 8.3, R1), submits it to the
 *    configured (self-hosted) bundler, and waits for the receipt.
 *    Before building, a stream linked to (policyId, accountAddress)
 *    is checkpointed on-chain (F-STREAM-1 — otherwise validation
 *    sees 0 stream quota); a failed checkpoint aborts the submission.
 *    By default (ERC-7562 R8) the op's worst-case cost is pre-reserved
 *    on-chain against its userOpHash before submission, so concurrent
 *    ops cannot both be admitted against the same quota; pass
 *    `{ reserve: false }` or set `reservation.enabled: false` to opt
 *    out explicitly. If the paymaster has no reservation contract
 *    wired (address 0), execute() proceeds unreserved — the paymaster's
 *    own "no reservation layer" semantics.
 *
 * Every public method validates its inputs first and throws typed errors
 * (see errors.ts) — a malformed call never reaches the chain or bundler.
 * Local development only: this SDK never deploys contracts, never holds
 * a private key, and never asks for one.
 */
import {
  type Address,
  type Hash,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
  type WalletClient,
} from 'viem';
import { getCode } from 'viem/actions';
import { gasPassRegistryAbi } from './abis.generated.js';
import { BundlerClient } from './bundler.js';
import {
  ENTRYPOINT_V07_ADDRESS,
  resolveConfig,
  type GasPassInitConfig,
  type ResolvedGasPassConfig,
} from './config.js';
import {
  ConfigurationError,
  decodeSponsorshipError,
  GasPassError,
  ReservationRequiredError,
  UserOpRevertedError,
  sanitizeErrorValue,
} from './errors.js';
import { executeSponsoredCall, buildSignedUserOp, type ExecuteResult, type SignedUserOperation, type PreReservationHooks } from './userOp.js';
import { GasPassReservationClient, resolveReservationAddress } from './reservation.js';
import { checkpointLinkedStream, type LinkedStreamCheckpoint } from './stream.js';
import {
  assertExecuteCall,
  assertExpiry,
  assertMinedReceipt,
  assertNoUnknownKeys,
  assertNonZeroAddress,
  assertTransactionHash,
  redactUrlForDisplay,
} from './validation.js';
import { zeroAddress } from 'viem';

/** Options for `GasPass.execute()`. */
export interface ExecuteOptions {
  /**
   * Pre-reserve worst-case quota before submitting (ERC-7562 R8, the
   * default). Set to false to submit unreserved for this one call
   * (the op then races, bounded by (N−1) × maxSpendPerTx). Ignored when
   * `reservation.enabled` is false or no reservation contract is wired.
   */
  reserve?: boolean;
}

/** Options for `GasPass.activate()` — who to authorize, and until when. */
export interface ActivateOptions {
  /**
   * Who to authorize under the policy. Defaults to the smart account
   * address (`accountAddress` from init) — the address the paymaster
   * checks at validation time (`userOp.sender`).
   */
  user?: Address;
  /**
   * Authorization expiry as a unix timestamp in seconds; 0 (the
   * default) means the authorization never expires. A past timestamp is
   * rejected client-side (the registry would revert
   * `AuthorizationExpiryInPast`).
   */
  expiry?: bigint;
}

/** Result of a mined `GasPass.activate()` authorization. */
export interface ActivateResult {
  /** The activation transaction hash. */
  hash: Hash;
  /** The mined transaction receipt (status 'success' — otherwise an error is thrown). */
  receipt: TransactionReceipt;
  /** The user that was authorized. */
  user: Address;
  /** The expiry that was set (0 = never expires). */
  expiry: bigint;
  /** The policy the user was authorized under. */
  policyId: Hex;
}

/**
 * GasPass client: `GasPass.init(...)` once, `activate()` to authorize a
 * user under a sponsor policy, then `execute()` for sponsored calls.
 * Never takes a raw private key; signing stays with the caller's wallet.
 */
export class GasPass {
  private readonly cfg: ResolvedGasPassConfig;
  private readonly publicClient: PublicClient;
  private readonly walletClient: WalletClient;
  private readonly bundler: BundlerClient;
  /** Cached reservation client + the paymaster `reservation()`
      address it was resolved for: undefined = not yet resolved. A
      null (no-layer) result is deliberately NOT cached: the
      paymaster's reservation wiring can change at runtime (owner
      `setReservation`), and a cached null would keep refusing
      pre-reservation forever after a re-wire (found by the Phase 8.4
      mandatory-reservation SDK tests: unwire -> rewire -> execute
      still threw). Phase 8.5 (8.5-LOW-3): a RESOLVED client is now
      cached ONLY against its address — `getReservationClient()`
      re-reads `paymaster.reservation()` on every call and rebuilds
      the client when the address changed (or returns null when the
      layer was unwired). The old code cached a resolved client
      forever, so after an owner re-wire the SDK kept reserving
      against the DEAD ledger: a mandatory op then failed validation
      with a confusing error (and a stale reservation lingered in
      the dead ledger), and a non-mandatory op proceeded UNRESERVED
      while the caller believed it reserved. */
  private reservationClientCache:
    | { address: Address; client: GasPassReservationClient }
    | undefined;
  /**
   * Tail of the per-instance execute() queue (Phase 8.5.84, S2).
   * Concurrent execute() calls on one instance used to fetch the
   * same EntryPoint nonce (the first op is not yet included), so
   * all but one were doomed to AA25 — after each had paid for a
   * pre-reservation. Serializing per instance makes concurrent
   * calls correct-by-default; parallelism across DIFFERENT accounts
   * still works via separate instances. (A signUserOp callback must
   * not call execute() on the same instance — it would queue behind
   * itself.)
   */
  private executeQueue: Promise<unknown> = Promise.resolve();

  /**
   * Drop the cached reservation client, if any, forcing the next
   * `getReservationClient()` call to re-resolve the paymaster's
   * current `reservation()` address. Phase 8.5 (8.5-LOW-3):
   * explicit invalidation for callers that know a re-wire just
   * happened (e.g. right after an owner `setReservation`
   * transaction confirms). Re-resolution also happens
   * automatically on every `getReservationClient()` call, so this
   * is a hint, not a requirement.
   */
  invalidateReservationClient(): void {
    this.reservationClientCache = undefined;
  }

  private constructor(cfg: ResolvedGasPassConfig) {
    this.cfg = cfg;
    this.publicClient = cfg.publicClient;
    this.walletClient = cfg.walletClient;
    this.bundler = new BundlerClient(cfg.bundlerUrl, {
      requestTimeoutMs: cfg.bundlerRequestTimeoutMs,
    });
  }

  /**
   * Create a client. Validates the config, then (unless
   * `verifyContracts: false`) checks on-chain that the public client is
   * on the configured chain and that the registry, paymaster, and
   * EntryPoint addresses hold code — failing fast on a wrong network or
   * an undeployed contract instead of at first use.
   */
  static async init(config: GasPassInitConfig): Promise<GasPass> {
    const cfg = resolveConfig(config);
    const client = new GasPass(cfg);
    if (cfg.verifyContracts) {
      await client.verifyOnChain();
    }
    return client;
  }

  /** Read-only access to the resolved config (addresses, policy, bundler URL, ...). */
  get config(): Readonly<ResolvedGasPassConfig> {
    return this.cfg;
  }

  /** The policy this client sponsors under. */
  get policyId(): Hex {
    return this.cfg.policyId;
  }

  /** The user's smart account address (the UserOp sender). */
  get accountAddress(): Address {
    return this.cfg.accountAddress;
  }

  /** The registry address resolved from config. */
  get registryAddress(): Address {
    return this.cfg.registryAddress;
  }

  /** The paymaster address resolved from config. */
  get paymasterAddress(): Address {
    return this.cfg.paymasterAddress;
  }

  /** The EntryPoint address resolved from config. */
  get entryPointAddress(): Address {
    return this.cfg.entryPointAddress;
  }

  /** The bundler URL resolved from config. */
  get bundlerUrl(): string {
    return this.cfg.bundlerUrl;
  }

  /**
   * Authorize the user against the registry (`authorizeUser`) and wait
   * for confirmation. The wallet must belong to the policy sponsor or an
   * admin — anyone else gets a typed `NotAuthorizedCallerError`
   * (registry `NotSponsorOrAdmin`). Authorization is re-checked by the
   * paymaster at every validation, so revoking later takes effect on the
   * next UserOp.
   */
  async activate(options?: ActivateOptions): Promise<ActivateResult> {
    if (options !== undefined && (options === null || typeof options !== 'object' || Array.isArray(options))) {
      throw new ConfigurationError('activate() expects an options object { user?, expiry? }.');
    }
    // Typo guard (S2 hunt): { expiryy } silently defaulted expiry to
    // 0 = authorization NEVER expires.
    if (options !== undefined) assertNoUnknownKeys(options, 'activate() options', ['user', 'expiry']);
    const user = options?.user === undefined ? this.cfg.accountAddress : assertNonZeroAddress(options.user, 'user');
    const expiry = options?.expiry === undefined ? 0n : assertExpiry(options.expiry, 'expiry');

    const walletAccount = this.walletClient.account;
    if (!walletAccount) {
      throw new ConfigurationError(
        'walletClient has no account set. activate() sends a transaction, so the WalletClient needs an account (the sponsor/admin signer).',
      );
    }

    let hash: Hash;
    try {
      hash = await this.walletClient.writeContract({
        address: this.cfg.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'authorizeUser',
        args: [this.cfg.policyId, user, expiry],
        account: walletAccount,
        chain: this.cfg.chain,
      });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    hash = assertTransactionHash(hash, 'activate() transaction hash');

    let receipt: TransactionReceipt;
    try {
      receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    if (
      assertMinedReceipt(receipt, { hash, to: this.cfg.registryAddress, label: 'activate()' }) ===
      'reverted'
    ) {
      throw new UserOpRevertedError(
        `activate() transaction ${hash} was included but reverted (registry.authorizeUser).`,
        { details: { hash, user, expiry: expiry.toString(), policyId: this.cfg.policyId } },
      );
    }
    return { hash, receipt, user, expiry, policyId: this.cfg.policyId };
  }

  /**
   * Build and sign a sponsored UserOp for one call WITHOUT submitting it.
   * The caller submits it — normally via the configured bundler (see
   * {@link execute}), or, for local development only, via a direct
   * EntryPoint `handleOps` call (see `sdk/examples/` and
   * `packUserOperation`). No bundler is contacted here; a bundler is
   * only needed when gas limits must be estimated (i.e. the config does
   * not set explicit `gasLimits` plus the two paymaster gas limits).
   */
  async buildUserOp(call: { to: Address; data: Hex; value?: bigint }): Promise<SignedUserOperation> {
    return buildSignedUserOp(this.cfg, this.publicClient, this.walletClient, call);
  }

  /**
   * Resolve the reservation client for this instance, or null when
   * no reservation layer is wired: the config override wins,
   * otherwise the paymaster's own `reservation()` address is the
   * source of truth, and address(0) there means "no reservation
   * layer" (the paymaster's own semantics — execute() then proceeds
   * unreserved). A configured-but-unreachable paymaster read throws
   * instead of silently disabling the protection. Phase 8.5
   * (8.5-LOW-3): the paymaster address is re-read on EVERY call
   * and the cached client is returned only when it still matches
   * the live wiring — a re-wire (new address, or unwire to 0)
   * takes effect at the next call, never after a restart.
   */
  async getReservationClient(): Promise<GasPassReservationClient | null> {
    const address =
      this.cfg.reservation.address ??
      (await resolveReservationAddress(this.publicClient, this.cfg.paymasterAddress));
    if (address === zeroAddress) {
      // No layer wired right now — do NOT cache this: the owner may
      // wire one later (see the field comment).
      this.reservationClientCache = undefined;
      return null;
    }
    if (
      this.reservationClientCache !== undefined &&
      this.reservationClientCache.address.toLowerCase() === address.toLowerCase()
    ) {
      return this.reservationClientCache.client;
    }
    const client = new GasPassReservationClient({
      publicClient: this.publicClient,
      walletClient: this.walletClient,
      reservationAddress: address,
      policyId: this.cfg.policyId,
      accountAddress: this.cfg.accountAddress,
      paymasterAddress: this.cfg.paymasterAddress,
      defaultTtlSeconds: this.cfg.reservation.ttlSeconds,
      chain: this.cfg.chain,
      // Standalone write paths default to Atlantic; the main client
      // explicitly passes its configured chain so custom-chain
      // deployments keep working while identity is still verified live.
      expectedChainId: this.cfg.chainId,
    });
    this.reservationClientCache = { address, client };
    return client;
  }

  /**
   * Phase 8.4 — mandatory-reservation opt-out guard. Called whenever
   * `execute()` would proceed WITHOUT a pre-reservation (explicit
   * `{ reserve: false }`, `reservation.enabled: false`, or no
   * reservation layer wired). Reads the stored policy from the
   * registry and throws `ReservationRequiredError` when the policy
   * requires a mandatory reservation — the opt-out is refused
   * client-side instead of submitting an op the paymaster will
   * reject (check 10b, `ReservationRequired`). A policy read failure
   * also throws (fail-closed): an opt-out must never proceed on an
   * unverified policy. This guard is defence-in-depth only — the
   * CONTRACT is the enforcement point, so a direct `buildUserOp` +
   * manual submission bypassing this client still fails at
   * validation.
   */
  private async assertReservationOptOutAllowed(): Promise<void> {
    let requiresReservation: boolean;
    try {
      const policy = (await this.publicClient.readContract({
        address: this.cfg.registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'getPolicy',
        args: [this.cfg.policyId],
      })) as { requiresReservation?: unknown };
      // Fail closed on a malformed policy read (Phase 8.5.84, S2):
      // anything but a real boolean means the policy could not be
      // verified, and an opt-out must never proceed unverified.
      if (typeof policy.requiresReservation !== 'boolean') {
        throw new ConfigurationError(
          `Could not verify requiresReservation for policy ${this.cfg.policyId} (registry getPolicy returned ${typeof policy.requiresReservation}); refusing an unreserved execution against an unverified policy.`,
        );
      }
      requiresReservation = policy.requiresReservation;
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    if (requiresReservation) {
      throw new ReservationRequiredError(
        `Policy ${this.cfg.policyId} requires a mandatory pre-reservation (requiresReservation == true), so this execution cannot proceed unreserved. Remove the { reserve: false } opt-out (or re-enable reservation.enabled) so the SDK pre-reserves the worst-case cost, or have the policy sponsor turn the requirement off (a loosening update — the policy must be PAUSED first).`,
        { details: { policyId: this.cfg.policyId } },
      );
    }
  }

  /**
   * Checkpoint the stream linked to (policyId, accountAddress) on the
   * paymaster, and wait for confirmation — the F-STREAM-1 production
   * caller. No-op when no stream is linked or no stream controller is
   * wired. Throws (fail-closed) when the checkpoint transaction fails:
   * a stream-backed op must not be submitted against a stale
   * checkpoint. See `sdk/src/stream.ts` for the safety argument
   * (permissionless, absolute recomputation, zero over-admission).
   * `execute()` calls this automatically before building the op; call
   * it directly before refreshing a quota display (the inspection
   * reads show the CHECKPOINTED accrual — live accrual is invisible
   * until a checkpoint lands) or before a `buildUserOp` + manual
   * submission flow.
   */
  async checkpointStream(): Promise<LinkedStreamCheckpoint> {
    return checkpointLinkedStream({
      publicClient: this.publicClient,
      walletClient: this.walletClient,
      paymasterAddress: this.cfg.paymasterAddress,
      policyId: this.cfg.policyId,
      accountAddress: this.cfg.accountAddress,
      chain: this.cfg.chain,
      expectedChainId: this.cfg.chainId,
    });
  }

  /**
   * Execute one sponsored call through the user's smart account.
   * Builds the UserOp, signs it, submits it to the configured bundler,
   * and waits for the receipt. Throws a typed error on any rejection —
   * see errors.ts for the full list (policy inactive, unauthorized user,
   * quota/budget exceeded, gas bound exceeded, rate limited, stream
   * cancelled, circuit breaker tripped, ...).
   *
   * Stream checkpoint (F-STREAM-1): when a stream is linked to
   * (policyId, accountAddress), the linked stream is checkpointed
   * on-chain (and confirmation awaited) BEFORE the op is built, so
   * the pre-reservation availability read and the bundler's
   * simulation both see the materialised accrual. Without this step
   * the paymaster's validation would see 0 stream quota (checkpoint
   * accrual is fail-closed: uncheckpointed accrual is invisible).
   * A failed checkpoint aborts the submission (fail-closed) — the op
   * is never submitted against a stale checkpoint.
   *
   * Pre-reservation (R8, default): unless `options.reserve` is false
   * or `reservation.enabled` is false, the op's worst-case cost is
   * reserved on-chain against its userOpHash before signing/submission,
   * and the reservation is marked validated after the bundler accepts
   * it (or marked failed if submission fails before inclusion). A
   * reservation failure aborts the submission — it never silently
   * falls back to an unreserved op. The wallet account must be an
   * authorized reserver (owner `setReserver`) or the reserve reverts
   * `CallerNotReserver`; that is contract access control, and the
   * error names the fix.
   */
  async execute(
    call: { to: Address; data: Hex; value?: bigint },
    options?: ExecuteOptions,
  ): Promise<ExecuteResult> {
    if (options !== undefined && (options === null || typeof options !== 'object' || Array.isArray(options))) {
      throw new ConfigurationError('execute() options must be an object { reserve? }.');
    }
    if (options !== undefined) assertNoUnknownKeys(options, 'execute() options', ['reserve']);
    if (options?.reserve !== undefined && typeof options.reserve !== 'boolean') {
      throw new ConfigurationError('execute() options.reserve must be a boolean.');
    }
    // Validate the call BEFORE queueing (bug-hunt 2026-12-16):
    // executeOnce checkpoints the linked stream and may reserve
    // on-chain before buildUnsignedUserOp validates the call, so a
    // malformed call used to burn a checkpoint transaction and only
    // then throw — breaking the "a malformed call never reaches the
    // chain" promise above. assertExecuteCall also normalises
    // value to 0n, so the snapshot is the validated call itself.
    const callSnapshot = assertExecuteCall(call);
    const optionsSnapshot = options === undefined ? undefined : { ...options };
    // Serialize per instance (see executeQueue): nonce safety.
    const run = this.executeQueue.then(
      () => this.executeOnce(callSnapshot, optionsSnapshot),
      () => this.executeOnce(callSnapshot, optionsSnapshot),
    );
    this.executeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async executeOnce(
    call: { to: Address; data: Hex; value?: bigint },
    options?: ExecuteOptions,
  ): Promise<ExecuteResult> {
    // Phase 8.5 (8.5-INFO-5): resolve the reservation client AND run
    // the mandatory-policy opt-out guard BEFORE checkpointing. The
    // guard is a read-only policy check; a doomed op (mandatory
    // policy with no layer wired, or an explicit opt-out under one)
    // used to pay for a checkpoint transaction first and only then
    // throw — wasted gas for an op that can never submit. The
    // checkpoint still runs before the op is built (below), so the
    // reservation availability read and the bundler's send-time
    // simulation still see the materialised accrual. NOTE: the
    // pre-sign cap check (`assertWithinPolicyCaps`, inside
    // `executeSponsoredCall`) still runs AFTER the checkpoint — it
    // needs the built op's final gas limits, and building the op
    // before checkpointing would break the checkpoint-before-build
    // ordering the reservation read depends on. A doomed over-cap
    // op can still waste one checkpoint; checkpointing is
    // idempotent/monotone and fail-closed, so this is wasted gas
    // only, and it is recorded here rather than hidden.
    let preReservation: PreReservationHooks | undefined;
    if (options?.reserve !== false && this.cfg.reservation.enabled) {
      const client = await this.getReservationClient();
      if (client !== null) {
        preReservation = {
          reserve: async ({ userOpHash, worstCaseCost }) => {
            await client.reserve(userOpHash, worstCaseCost);
          },
          markValidated: async (userOpHash) => {
            await client.markValidated(userOpHash);
          },
          markFailed: async (userOpHash, reason) => {
            await client.markFailed(userOpHash, reason);
          },
        };
      }
      // client === null: no reservation layer wired — proceed unreserved
      // ONLY when the policy allows it (Phase 8.4: a mandatory policy
      // refuses here instead of submitting a doomed op).
      else {
        await this.assertReservationOptOutAllowed();
      }
    } else {
      // Explicit opt-out ({ reserve: false } or reservation.enabled
      // false) — allowed only for non-mandatory policies.
      await this.assertReservationOptOutAllowed();
    }
    // F-STREAM-1: checkpoint the linked stream (if any) BEFORE
    // building the op — the reservation availability read in
    // executeSponsoredCall and the bundler's send-time simulation
    // must both see the materialised accrual. Fail-closed: a failed
    // checkpoint throws here and nothing is built or submitted.
    await this.checkpointStream();
    try {
      return await executeSponsoredCall(
        this.cfg,
        this.publicClient,
        this.walletClient,
        this.bundler,
        call,
        preReservation,
      );
    } catch (err) {
      if (err instanceof GasPassError) throw err;
      throw decodeSponsorshipError(err);
    }
  }

  /**
   * On-chain verification run by init(): chain ID matches the config,
   * and the registry, paymaster, and EntryPoint addresses hold code.
   * Read-only. Throws {@link ConfigurationError} on any mismatch.
   */
  private async verifyOnChain(): Promise<void> {
    let chainId: number;
    try {
      chainId = await this.publicClient.getChainId();
    } catch (err) {
      throw new ConfigurationError(
        `Could not reach the RPC at ${redactUrlForDisplay(this.cfg.rpcUrl)} to verify the chain. Check the URL and network access.`,
        { cause: sanitizeErrorValue(err) },
      );
    }
    if (chainId !== this.cfg.chainId) {
      throw new ConfigurationError(
        `RPC at ${redactUrlForDisplay(this.cfg.rpcUrl)} reports chain ID ${chainId}, but the config expects ${this.cfg.chainId}. Refusing to continue on the wrong chain.`,
        { details: { reported: chainId, expected: this.cfg.chainId } },
      );
    }
    const checks: Array<{ name: string; address: Address }> = [
      { name: 'GasPassRegistry', address: this.cfg.registryAddress },
      { name: 'GasPassPaymaster', address: this.cfg.paymasterAddress },
      { name: 'EntryPoint v0.7.0', address: this.cfg.entryPointAddress },
    ];
    for (const { name, address } of checks) {
      let code: Hex | undefined;
      try {
        code = await getCode(this.publicClient, { address });
      } catch (err) {
        throw new ConfigurationError(`Could not read code at ${name} address ${address}.`, { cause: sanitizeErrorValue(err) });
      }
      // Non-hex code (bug-hunt 2026-12-16 10:30): a malformed RPC
      // answer like '0xZZ' has even length and used to pass as
      // deployed bytecode. Same strict pattern as chainIdentity's
      // assertContractCode.
      if (code === undefined || !/^0x(?:[0-9a-fA-F]{2})+$/.test(code)) {
        throw new ConfigurationError(
          `${name} address ${address} holds no code on chain ${this.cfg.chainId}. Deploy the contract first, or fix sponsorshipProvider.${name === 'EntryPoint v0.7.0' ? 'entryPointAddress' : name === 'GasPassRegistry' ? 'registryAddress' : 'paymasterAddress'}. (EntryPoint default is the canonical Atlantic address ${ENTRYPOINT_V07_ADDRESS}.)`,
        );
      }
    }
  }
}
