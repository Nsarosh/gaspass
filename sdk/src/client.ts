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
} from './errors.js';
import { executeSponsoredCall, buildSignedUserOp, type ExecuteResult, type SignedUserOperation, type PreReservationHooks } from './userOp.js';
import { GasPassReservationClient, resolveReservationAddress } from './reservation.js';
import { checkpointLinkedStream, type LinkedStreamCheckpoint } from './stream.js';
import { assertAddress, assertExpiry } from './validation.js';
import { zeroAddress } from 'viem';

export interface ExecuteOptions {
  /**
   * Pre-reserve worst-case quota before submitting (ERC-7562 R8, the
   * default). Set to false to submit unreserved for this one call
   * (the op then races, bounded by (N−1) × maxSpendPerTx). Ignored when
   * `reservation.enabled` is false or no reservation contract is wired.
   */
  reserve?: boolean;
}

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

export class GasPass {
  private readonly cfg: ResolvedGasPassConfig;
  private readonly publicClient: PublicClient;
  private readonly walletClient: WalletClient;
  private readonly bundler: BundlerClient;
  /** Cached reservation client: undefined = not yet resolved. A null
      (no-layer) result is deliberately NOT cached: the paymaster's
      reservation wiring can change at runtime (owner
      `setReservation`), and a cached null would keep refusing
      pre-reservation forever after a re-wire (found by the Phase 8.4
      mandatory-reservation SDK tests: unwire -> rewire -> execute
      still threw). Only a resolved client is cached. */
  private reservationClientCache: GasPassReservationClient | undefined;

  private constructor(cfg: ResolvedGasPassConfig) {
    this.cfg = cfg;
    this.publicClient = cfg.publicClient;
    this.walletClient = cfg.walletClient;
    this.bundler = new BundlerClient(cfg.bundlerUrl);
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
    const user = options?.user === undefined ? this.cfg.accountAddress : assertAddress(options.user, 'user');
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

    let receipt: TransactionReceipt;
    try {
      receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    if (receipt.status === 'reverted') {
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
   * Resolve (once, then cached) the reservation client for this
   * instance, or null when no reservation layer is wired: the config
   * override wins, otherwise the paymaster's own `reservation()`
   * address is the source of truth, and address(0) there means "no
   * reservation layer" (the paymaster's own semantics — execute()
   * then proceeds unreserved). A configured-but-unreachable paymaster
   * read throws instead of silently disabling the protection.
   */
  async getReservationClient(): Promise<GasPassReservationClient | null> {
    if (this.reservationClientCache !== undefined) return this.reservationClientCache;
    const address =
      this.cfg.reservation.address ??
      (await resolveReservationAddress(this.publicClient, this.cfg.paymasterAddress));
    if (address === zeroAddress) {
      // No layer wired right now — do NOT cache this: the owner may
      // wire one later (see the field comment).
      return null;
    }
    this.reservationClientCache = new GasPassReservationClient({
      publicClient: this.publicClient,
      walletClient: this.walletClient,
      reservationAddress: address,
      policyId: this.cfg.policyId,
      accountAddress: this.cfg.accountAddress,
      paymasterAddress: this.cfg.paymasterAddress,
      defaultTtlSeconds: this.cfg.reservation.ttlSeconds,
      chain: this.cfg.chain,
    });
    return this.reservationClientCache;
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
      requiresReservation = policy.requiresReservation === true;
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
    // F-STREAM-1: checkpoint the linked stream (if any) BEFORE
    // building the op — the reservation availability read in
    // executeSponsoredCall and the bundler's send-time simulation
    // must both see the materialised accrual. Fail-closed: a failed
    // checkpoint throws here and nothing is built or submitted.
    await this.checkpointStream();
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
        `Could not reach the RPC at ${this.cfg.rpcUrl} to verify the chain. Check the URL and network access.`,
        { cause: err },
      );
    }
    if (chainId !== this.cfg.chainId) {
      throw new ConfigurationError(
        `RPC at ${this.cfg.rpcUrl} reports chain ID ${chainId}, but the config expects ${this.cfg.chainId}. Refusing to continue on the wrong chain.`,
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
        throw new ConfigurationError(`Could not read code at ${name} address ${address}.`, { cause: err });
      }
      if (code === undefined || code === '0x') {
        throw new ConfigurationError(
          `${name} address ${address} holds no code on chain ${this.cfg.chainId}. Deploy the contract first, or fix sponsorshipProvider.${name === 'EntryPoint v0.7.0' ? 'entryPointAddress' : name === 'GasPassRegistry' ? 'registryAddress' : 'paymasterAddress'}. (EntryPoint default is the canonical Atlantic address ${ENTRYPOINT_V07_ADDRESS}.)`,
        );
      }
    }
  }
}
