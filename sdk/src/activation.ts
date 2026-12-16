/**
 * activation.ts — Feature 2 (Phase 8.5.78): one-time sponsor activation
 * & reusable integration platform.
 *
 * The workflow this module implements, end to end:
 *
 *   Sponsor activates ONCE  →  Developer integrates ONCE  →  Eligible
 *   users perform REPEATED gasless transactions.
 *
 * 1. One-time sponsor activation (`activateSponsorshipOnce`): create a
 *    policy from a reusable template (or reuse an existing policy),
 *    set the paymaster fee ceiling, derive + configure the defender
 *    funding-gate params, allowlist the policy on the paymaster,
 *    authorize users, fund the EntryPoint deposit through the GATED
 *    `fundPolicy` path, and activate the policy. The step order mirrors
 *    the production deployment procedure exactly
 *    (`scripts/DeployPerPolicyUnit.s.sol` steps 6–11: create → fee
 *    ceiling → defender derivation → allowlist → authorize → fund →
 *    activate). Every step is READ-FIRST and IDEMPOTENT: a step whose
 *    on-chain state already matches is skipped and reported as such, so
 *    re-running activation after a partial run (or on an already-active
 *    sponsorship) is safe and never re-spends. A failed step throws a
 *    typed `ActivationError` and stops — activation never proceeds past
 *    a failed gate, and never silently continues un-funded.
 *
 *    Cost split (the point of the report): the activation report
 *    separates the ONE-TIME activation gas fees (paid by the sponsor's
 *    wallet for the setup transactions) from the FUNDED DEPOSIT (the
 *    sponsor's own funds moved into the EntryPoint deposit — not spent,
 *    still the sponsor's, backing future sponsorship) and from the
 *    SUBSEQUENT per-transaction sponsored costs (charged to the deposit
 *    at settlement, zero to the user). See `ActivationReport`.
 *
 * 2. Reusable policy configuration (`POLICY_TEMPLATES` +
 *    `buildPolicyFromTemplate`): named, versioned cap presets so a
 *    sponsor configures a policy once and reuses it across applications
 *    instead of hand-rolling caps per deployment. Templates carry ONLY
 *    the numeric caps + flags; the bindings (sponsor, paymaster,
 *    allowlisted targets/selectors) are always caller-supplied, so a
 *    template can never silently point sponsorship at the wrong
 *    contracts.
 *
 * 3. Application registration (`registerApplication`): a validated,
 *    JSON-serializable record binding an application (name, chain,
 *    policy, paymaster, account, allowlist) to its on-chain state at
 *    registration time. Registration is OFF-CHAIN configuration — there
 *    is no on-chain app registry contract, and this module never claims
 *    otherwise. It validates the policy is ACTIVE and the paymaster is
 *    live before issuing the record, so a registration can never be
 *    created for a dead sponsorship.
 *
 * 4. Sponsorship eligibility discovery (`listPolicyIds` +
 *    `discoverEligiblePolicies`): enumerate every policy in the
 *    registry (policy IDs are `keccak256(abi.encode(registry, nonce))`
 *    with dense nonces from 1 — see `GasPassRegistry.createPolicy` —
 *    so enumeration is a sequential probe that stops at the first
 *    missing nonce) and evaluate each one for a given user/target/
 *    selector, returning only the eligible ones. Bounded by
 *    `maxPolicies` (default 100); hitting the bound throws rather than
 *    silently truncating the discovery.
 *
 * 5. Quota-aware sponsorship requests (`requestSponsorship`): evaluate
 *    eligibility (quota, budget, caps, allowlist, liveness) BEFORE
 *    submitting anything, and submit only when eligible. An ineligible
 *    request throws the evaluation's typed rejection with the full
 *    evaluation in `details` — no UserOp is built, no bundler is
 *    contacted, no quota is consumed. The paymaster remains the
 *    enforcement point: an evaluation is advisory and a concurrent
 *    spend can still make validation reject at inclusion time.
 *
 * Safety: this module SENDS transactions (activation only) from the
 * sponsor's wallet — it never holds a private key, never deploys
 * contracts, never touches the live Atlantic deployment, and never
 * withdraws or transfers funds anywhere except the sponsor's own
 * paymaster (funding) and the EntryPoint deposit (via the paymaster's
 * gated `fundPolicy`). Funding NEVER uses a direct EntryPoint
 * `depositTo` (which would leave `fundedTotal` at 0 and trip
 * `UnaccountedSurplus` on every validation — Phase 8.5.8, U-7 §7).
 */
import {
  encodeAbiParameters,
  keccak256,
  parseEventLogs,
  zeroAddress,
  type Address,
  type Chain,
  type Hash,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
  type WalletClient,
} from 'viem';
import { gasPassRegistryAbi } from './abis.generated.js';
import {
  gasPassPaymasterAbi,
  selfDefendingControllerAbi,
} from './inspection-abis.generated.js';
import { GasPass } from './client.js';
import type { ExecuteOptions } from './client.js';
import {
  ActivationError,
  ConfigurationError,
  decodeSponsorshipError,
  GasPassError,
  GasPassErrorCode,
} from './errors.js';
import { GasPassInspector } from './inspection.js';
import type { SponsorshipEvaluation } from './types.js';
import type { ExecuteResult } from './userOp.js';
import {
  MAX_UINT256,
  assertAddress,
  assertBytes32,
  assertExecuteCall,
  assertExpiry,
  assertHex,
  assertMinedReceipt,
  assertNoUnknownKeys,
  assertNonNegativeBigint,
  assertNonZeroAddress,
  assertNonZeroBytes32,
  assertPositiveBigint,
  assertTransactionHash,
  assertUint256Amount,
} from './validation.js';

// ---------------------------------------------------------------------------
// Policy templates (reusable policy configuration)
// ---------------------------------------------------------------------------

/** Names of the built-in reusable policy templates. */
export type PolicyTemplateName = 'demo' | 'conservative' | 'daily-allowance';

/**
 * The numeric caps + flags of a policy template. All amounts are wei of
 * PHRS. Zero means UNLIMITED for the spend/count caps (registry
 * semantics) and "no window" for `windowSeconds`. `maxGasPerTx` must
 * be > 0 — it is the hard bound the paymaster enforces.
 */
export interface PolicyTemplateCaps {
  maxGasPerTx: bigint;
  maxCallGasLimit: bigint;
  maxVerificationGasLimit: bigint;
  maxPreVerificationGas: bigint;
  maxSpendPerTx: bigint;
  perUserCap: bigint;
  sponsorBudget: bigint;
  txCountCap: bigint;
  dailyTxLimit: bigint;
  dailySpendLimit: bigint;
  windowSeconds: bigint;
  maxTxPerWindow: bigint;
  /** Phase 8.4: when true, every UserOp needs a valid pre-reservation. */
  requiresReservation: boolean;
  /** Policy expiry as a unix timestamp (0 = no expiry). */
  expiry: bigint;
}

export interface PolicyTemplate {
  name: PolicyTemplateName;
  /** What this template is for (shown in guides / UIs). */
  description: string;
  caps: PolicyTemplateCaps;
}

const ETH = 10n ** 18n;

/**
 * Built-in reusable policy templates. Caps only — bindings (sponsor,
 * paymaster, allowlisted targets/selectors) are always supplied by the
 * caller to `buildPolicyFromTemplate`, so a template can never silently
 * point sponsorship at the wrong contracts.
 *
 * - `demo`: loose local-development caps, mirroring the SDK's own
 *   local fixture (`sdk/examples/local-deploy.ts` step 6). Never use
 *   on a live network: a 1-ether per-tx cap with a 100-ether budget is
 *   a demo, not a policy.
 * - `conservative`: tight caps for a first live sponsorship — small
 *   per-tx spend, per-user and daily limits, mandatory pre-reservation
 *   (requiresReservation) so the (N−1) × maxSpendPerTx unreserved race
 *   cannot apply.
 * - `daily-allowance`: a recurring daily allowance with no lifetime
 *   tx-count cap — a user may transact every day up to the daily
 *   spend/tx limits, with a per-window cap as the burst guard.
 */
export const POLICY_TEMPLATES: Record<PolicyTemplateName, PolicyTemplate> = {
  demo: {
    name: 'demo',
    description:
      'Loose local-development caps (mirrors the SDK local fixture). Never use on a live network. NOTE: requiresReservation is false, so this template CANNOT be funded through the gated fundPolicy path — the funding gate (FG-8) requires a mandatory-reservation policy. Use the conservative template for funded activations.',
    caps: {
      maxGasPerTx: 1_000_000n,
      maxCallGasLimit: 300_000n,
      maxVerificationGasLimit: 500_000n,
      maxPreVerificationGas: 100_000n,
      maxSpendPerTx: 1n * ETH,
      perUserCap: 10n * ETH,
      sponsorBudget: 100n * ETH,
      txCountCap: 0n,
      dailyTxLimit: 0n,
      dailySpendLimit: 0n,
      windowSeconds: 0n,
      maxTxPerWindow: 0n,
      requiresReservation: false,
      expiry: 0n,
    },
  },
  conservative: {
    name: 'conservative',
    description:
      'Tight first-live-sponsorship caps: small per-tx spend, per-user + daily limits, mandatory pre-reservation. The gas bound (1,000,000) still accommodates the SDK\'s standard UserOp gas limits (200k call + 500k verification + 100k preVerification = 800k) — the conservatism is in the SPEND caps, not a gas bound the SDK cannot meet.',
    caps: {
      maxGasPerTx: 1_000_000n,
      maxCallGasLimit: 300_000n,
      maxVerificationGasLimit: 500_000n,
      maxPreVerificationGas: 100_000n,
      maxSpendPerTx: ETH / 100n,
      perUserCap: ETH / 10n,
      sponsorBudget: 1n * ETH,
      txCountCap: 1000n,
      dailyTxLimit: 10n,
      dailySpendLimit: ETH / 100n,
      windowSeconds: 3600n,
      maxTxPerWindow: 5n,
      requiresReservation: true,
      expiry: 0n,
    },
  },
  'daily-allowance': {
    name: 'daily-allowance',
    description:
      'Recurring daily allowance: no lifetime tx-count cap, daily spend/tx limits with a per-window burst guard.',
    caps: {
      maxGasPerTx: 800_000n,
      maxCallGasLimit: 300_000n,
      maxVerificationGasLimit: 400_000n,
      maxPreVerificationGas: 100_000n,
      maxSpendPerTx: ETH / 20n,
      perUserCap: 1n * ETH,
      sponsorBudget: 10n * ETH,
      txCountCap: 0n,
      dailyTxLimit: 50n,
      dailySpendLimit: ETH / 20n,
      windowSeconds: 86400n,
      maxTxPerWindow: 50n,
      requiresReservation: false,
      expiry: 0n,
    },
  },
};

/**
 * The `createPolicy` struct argument, field-for-field as the registry
 * ABI declares it (same shape as the SDK's local fixture). `policyId`
 * MUST be zero — the registry assigns the real ID
 * (`keccak256(abi.encode(address(this), ++_policyNonce))`).
 */
export interface CreatePolicyInput {
  policyId: Hex;
  sponsor: Address;
  paymaster: Address;
  entitlementTokenId: bigint;
  entitlementToken: Address;
  maxGasPerTx: bigint;
  maxCallGasLimit: bigint;
  maxVerificationGasLimit: bigint;
  maxPreVerificationGas: bigint;
  maxSpendPerTx: bigint;
  perUserCap: bigint;
  sponsorBudget: bigint;
  txCountCap: bigint;
  dailyTxLimit: bigint;
  dailySpendLimit: bigint;
  windowSeconds: bigint;
  maxTxPerWindow: bigint;
  allowedTargets: readonly Address[];
  allowedSelectors: readonly Hex[];
  expiry: bigint;
  /** 0 = DRAFT — createPolicy forces DRAFT regardless of this value. */
  status: number;
  requiresReservation: boolean;
}

/** Bindings a template needs to become a complete `createPolicy` input. */
export interface PolicyBindings {
  sponsor: Address;
  paymaster: Address;
  allowedTargets: readonly Address[];
  allowedSelectors: readonly Hex[];
  /** Required entitlement token ID (0 = no entitlement required). Default 0. */
  entitlementTokenId?: bigint;
  /** Per-template cap overrides (any numeric cap, requiresReservation, expiry). */
  overrides?: Partial<PolicyTemplateCaps>;
}

// Frozen (Phase 8.5.84, S2): templates are shared global state; a
// caller mutating POLICY_TEMPLATES.conservative.caps must not change
// what later activations build.
for (const template of Object.values(POLICY_TEMPLATES)) {
  Object.freeze(template.caps);
  Object.freeze(template);
}
Object.freeze(POLICY_TEMPLATES);

/**
 * Build a complete `createPolicy` input from a named template plus the
 * caller-supplied bindings. Throws `ConfigurationError` on an unknown
 * template name, a non-positive `maxGasPerTx`, a per-component cap
 * above `maxGasPerTx`, or a malformed address/selector.
 */
export function buildPolicyFromTemplate(
  templateName: PolicyTemplateName,
  bindings: PolicyBindings,
): CreatePolicyInput {
  if (bindings === null || typeof bindings !== 'object') {
    throw new ConfigurationError('buildPolicyFromTemplate expects a bindings object.');
  }
  // Typo guards (S2 hunt): a misspelled bindings/overrides key was
  // silently dropped — `maxSpendPerTxx: 1n` left the template's
  // looser cap in place while the sponsor believed theirs applied.
  assertNoUnknownKeys(bindings, 'buildPolicyFromTemplate bindings', [
    'sponsor', 'paymaster', 'allowedTargets', 'allowedSelectors',
    'entitlementTokenId', 'overrides',
  ]);
  if (!Array.isArray(bindings.allowedTargets) || !Array.isArray(bindings.allowedSelectors)) {
    throw new ConfigurationError('bindings.allowedTargets / allowedSelectors must be arrays.');
  }
  if (
    bindings.overrides !== undefined &&
    (bindings.overrides === null || typeof bindings.overrides !== 'object' || Array.isArray(bindings.overrides))
  ) {
    throw new ConfigurationError('bindings.overrides must be an object of cap overrides.');
  }
  const template = Object.hasOwn(POLICY_TEMPLATES, templateName)
    ? POLICY_TEMPLATES[templateName]
    : undefined;
  if (template === undefined) {
    throw new ConfigurationError(
      `Unknown policy template (known templates: ${Object.keys(POLICY_TEMPLATES).join(', ')}).`,
    );
  }
  if (bindings.overrides !== undefined) {
    assertNoUnknownKeys(bindings.overrides, 'buildPolicyFromTemplate overrides', [
      'maxGasPerTx', 'maxCallGasLimit', 'maxVerificationGasLimit',
      'maxPreVerificationGas', 'maxSpendPerTx', 'perUserCap',
      'sponsorBudget', 'txCountCap', 'dailyTxLimit', 'dailySpendLimit',
      'windowSeconds', 'maxTxPerWindow', 'requiresReservation', 'expiry',
    ]);
  }
  const caps: PolicyTemplateCaps = { ...template.caps, ...(bindings.overrides ?? {}) };
  const sponsor = assertNonZeroAddress(bindings.sponsor, 'bindings.sponsor');
  const paymaster = assertNonZeroAddress(bindings.paymaster, 'bindings.paymaster');
  // Registry bounds (SponsorshipPolicy._validateAllowlist): at most
  // 64 entries each, no zero selector — fail here, not on-chain.
  if (bindings.allowedTargets.length > 64 || bindings.allowedSelectors.length > 64) {
    throw new ConfigurationError(
      'bindings.allowedTargets / allowedSelectors hold at most 64 entries each (registry MAX_ALLOWED_TARGETS / MAX_ALLOWED_SELECTORS).',
    );
  }
  const seenTargets = new Set<string>();
  const allowedTargets: Address[] = [];
  for (const [i, target] of bindings.allowedTargets.entries()) {
    const checked = assertNonZeroAddress(target, `bindings.allowedTargets[${i}]`);
    if (seenTargets.has(checked.toLowerCase())) {
      throw new ConfigurationError(`bindings.allowedTargets contains duplicate ${checked}.`);
    }
    seenTargets.add(checked.toLowerCase());
    allowedTargets.push(checked);
  }
  const seenSelectors = new Set<string>();
  const allowedSelectors: Hex[] = [];
  for (const [i, selector] of bindings.allowedSelectors.entries()) {
    assertHex(selector, `bindings.allowedSelectors[${i}]`);
    if (selector.length !== 10) {
      throw new ConfigurationError(
        `bindings.allowedSelectors[${i}] ${selector} is not a 4-byte selector (expected 0x + 8 hex chars).`,
      );
    }
    if (selector.toLowerCase() === '0x00000000') {
      throw new ConfigurationError(
        `bindings.allowedSelectors[${i}] must not be the zero selector (registry ZeroAllowedSelector).`,
      );
    }
    if (seenSelectors.has(selector.toLowerCase())) {
      throw new ConfigurationError(`bindings.allowedSelectors contains duplicate ${selector}.`);
    }
    seenSelectors.add(selector.toLowerCase());
    allowedSelectors.push(selector.toLowerCase() as Hex);
  }
  assertPositiveBigint(caps.maxGasPerTx, 'maxGasPerTx');
  for (const field of ['maxCallGasLimit', 'maxVerificationGasLimit', 'maxPreVerificationGas'] as const) {
    assertNonNegativeBigint(caps[field], field);
    if (caps[field] !== 0n && caps[field] > caps.maxGasPerTx) {
      throw new ConfigurationError(
        `Policy template ${templateName}: ${field} (${caps[field]}) exceeds maxGasPerTx (${caps.maxGasPerTx}) — the paymaster enforces maxGasPerTx as the hard bound, so a larger component cap can never be used.`,
      );
    }
  }
  for (const field of [
    'maxSpendPerTx',
    'perUserCap',
    'sponsorBudget',
    'txCountCap',
    'dailyTxLimit',
    'dailySpendLimit',
    'windowSeconds',
    'maxTxPerWindow',
  ] as const) {
    assertNonNegativeBigint(caps[field], field);
  }
  // Expiry 0 (never) or a future timestamp — a past expiry creates a
  // policy that is dead on arrival (Phase 8.5.84, S2).
  assertExpiry(caps.expiry, 'expiry');
  if (typeof caps.requiresReservation !== 'boolean') {
    throw new ConfigurationError('requiresReservation must be a boolean.');
  }
  for (const field of [
    'maxGasPerTx',
    'maxCallGasLimit',
    'maxVerificationGasLimit',
    'maxPreVerificationGas',
    'maxSpendPerTx',
    'perUserCap',
    'sponsorBudget',
    'txCountCap',
    'dailyTxLimit',
    'dailySpendLimit',
    'windowSeconds',
    'maxTxPerWindow',
  ] as const) {
    if (caps[field] > MAX_UINT256) {
      throw new ConfigurationError(`${field} exceeds uint256, got: ${caps[field].toString()}.`);
    }
  }
  const entitlementTokenId =
    bindings.entitlementTokenId === undefined
      ? 0n
      : assertUint256Amount(bindings.entitlementTokenId, 'bindings.entitlementTokenId');
  return {
    policyId: `0x${'00'.repeat(32)}` as Hex,
    sponsor,
    paymaster,
    entitlementTokenId,
    entitlementToken: zeroAddress,
    maxGasPerTx: caps.maxGasPerTx,
    maxCallGasLimit: caps.maxCallGasLimit,
    maxVerificationGasLimit: caps.maxVerificationGasLimit,
    maxPreVerificationGas: caps.maxPreVerificationGas,
    maxSpendPerTx: caps.maxSpendPerTx,
    perUserCap: caps.perUserCap,
    sponsorBudget: caps.sponsorBudget,
    txCountCap: caps.txCountCap,
    dailyTxLimit: caps.dailyTxLimit,
    dailySpendLimit: caps.dailySpendLimit,
    windowSeconds: caps.windowSeconds,
    maxTxPerWindow: caps.maxTxPerWindow,
    // Copies of the validated/normalized lists (S2 hunt): returning
    // the caller's arrays let a post-build mutation rewrite the
    // allowlist that was actually validated.
    allowedTargets,
    allowedSelectors,
    expiry: caps.expiry,
    status: 0,
    requiresReservation: caps.requiresReservation,
  };
}

// ---------------------------------------------------------------------------
// Eligibility discovery (enumerate + evaluate every policy)
// ---------------------------------------------------------------------------

/** Upper bound for policy enumeration (fail-closed: hitting it throws). */
export const DEFAULT_MAX_POLICIES = 100;

/**
 * Enumerate every policy ID in the registry. Policy IDs are
 * `keccak256(abi.encode(registry, nonce))` with dense nonces from 1
 * (`GasPassRegistry.createPolicy` increments `_policyNonce` per
 * policy and never deletes one), so a sequential probe that stops at
 * the first missing nonce enumerates exactly the live set. Throws
 * `ConfigurationError` when the registry holds more than
 * `maxPolicies` policies — discovery refuses to silently truncate.
 */
export async function listPolicyIds(
  publicClient: PublicClient,
  registryAddress: Address,
  opts?: { maxPolicies?: number },
): Promise<Hex[]> {
  const registry = assertNonZeroAddress(registryAddress, 'registryAddress');
  const maxPolicies = opts?.maxPolicies === undefined ? DEFAULT_MAX_POLICIES : opts.maxPolicies;
  if (!Number.isSafeInteger(maxPolicies) || maxPolicies <= 0 || maxPolicies > 10_000) {
    throw new ConfigurationError(`maxPolicies must be an integer in 1..10000, got: ${typeof maxPolicies === 'number' ? String(maxPolicies) : typeof maxPolicies}.`);
  }
  const ids: Hex[] = [];
  for (let nonce = 1; nonce <= maxPolicies; nonce++) {
    const id = keccak256(
      encodeAbiParameters(
        [{ type: 'address' }, { type: 'uint256' }],
        [registry, BigInt(nonce)],
      ),
    );
    let exists: boolean;
    try {
      exists = await publicClient.readContract({
        address: registry,
        abi: gasPassRegistryAbi,
        functionName: 'policyExists',
        args: [id],
      });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    if (typeof exists !== 'boolean') {
      throw new ConfigurationError('Registry policyExists returned a non-boolean; refusing to enumerate against a malformed read.');
    }
    if (!exists) break;
    ids.push(id);
  }
  if (ids.length === maxPolicies) {
    throw new ConfigurationError(
      `Registry holds at least ${maxPolicies} policies (enumeration cap). Discovery refuses to silently truncate — re-run with a larger maxPolicies.`,
    );
  }
  return ids;
}

export interface DiscoveredPolicy {
  policyId: Hex;
  evaluation: SponsorshipEvaluation;
}

/**
 * Sponsorship eligibility discovery: evaluate EVERY policy in the
 * registry for one user/target/selector/gas limit and return only the
 * eligible ones, each with its full evaluation (worst-case cost,
 * per-check breakdown, quota/budget remaining). The inspector is bound
 * to ONE paymaster, so a policy bound to a different paymaster
 * evaluates ineligible (paymaster-mismatch check) — discovery answers
 * "which policies can sponsor THIS user through THIS paymaster".
 * Advisory only: an evaluation never substitutes for paymaster
 * validation at inclusion time.
 */
export async function discoverEligiblePolicies(
  inspector: GasPassInspector,
  args: {
    user: Address;
    target: Address;
    selector: Hex;
    maxGasLimit: bigint;
    gasPrice?: bigint;
    maxPolicies?: number;
  },
): Promise<DiscoveredPolicy[]> {
  if (args === null || typeof args !== 'object') {
    throw new ConfigurationError('discoverEligiblePolicies expects an args object.');
  }
  const user = assertAddress(args.user, 'user');
  const target = assertAddress(args.target, 'target');
  const selector = assertHex(args.selector, 'selector');
  if (selector.length !== 10) {
    throw new ConfigurationError(`selector ${selector} is not a 4-byte selector (expected 0x + 8 hex chars).`);
  }
  assertPositiveBigint(args.maxGasLimit, 'maxGasLimit');
  if (args.gasPrice !== undefined) assertNonNegativeBigint(args.gasPrice, 'gasPrice');
  const ids = await listPolicyIds(inspector.client, inspector.config.registryAddress, {
    ...(args.maxPolicies !== undefined ? { maxPolicies: args.maxPolicies } : {}),
  });
  const eligible: DiscoveredPolicy[] = [];
  for (const policyId of ids) {
    const evaluation = await inspector.evaluateSponsorship({
      policyId,
      user,
      target,
      selector,
      maxGasLimit: args.maxGasLimit,
      ...(args.gasPrice !== undefined ? { gasPrice: args.gasPrice } : {}),
    });
    if (evaluation.eligible) eligible.push({ policyId, evaluation });
  }
  return eligible;
}

// ---------------------------------------------------------------------------
// One-time sponsor activation
// ---------------------------------------------------------------------------

export type ActivationStepStatus =
  | 'executed'
  | 'skipped-already-done'
  | 'skipped-not-requested';

export interface ActivationStep {
  /** Step name, in execution order (mirrors DeployPerPolicyUnit steps 6–11). */
  name:
    | 'create-policy'
    | 'set-fee-ceiling'
    | 'configure-defender'
    | 'allowlist-policy'
    | 'authorize-users'
    | 'fund-deposit'
    | 'activate-policy';
  status: ActivationStepStatus;
  /** Transaction hash, when the step executed a transaction. */
  hash?: Hash;
  /** Human-readable note (what was found / done / skipped and why). */
  note: string;
}

/**
 * The activation report — and the cost split the sponsor needs:
 * - `activationGasFeesWei`: ONE-TIME gas fees the sponsor's wallet
 *   paid for the setup transactions. Paid once, never again.
 * - `fundedDepositWei`: funds moved into the EntryPoint deposit by
 *   this run. NOT a cost: still the sponsor's funds, backing future
 *   sponsorship, withdrawable by the owner — no timelock governs the current deployment (single-operator interim).
 * - `depositAfterWei`: the paymaster's EntryPoint deposit after
 *   activation — the budget subsequent sponsored transactions draw on.
 * - Subsequent per-transaction sponsored costs are NOT in this report:
 *   they are charged to the deposit at settlement (see
 *   `waitForUserOperation` / `getSpendSettlement`) and are zero to the
 *   user. A sponsored transaction never costs the user gas.
 */
export interface ActivationReport {
  policyId: Hex;
  registryAddress: Address;
  paymasterAddress: Address;
  defenderAddress: Address;
  steps: ActivationStep[];
  activationGasFeesWei: bigint;
  fundedDepositWei: bigint;
  depositAfterWei: bigint;
  /** True when every requested step either executed or was already done. */
  complete: boolean;
}

export interface SponsorActivationConfig {
  publicClient: PublicClient;
  /** Sponsor wallet: must be the registry admin/sponsor AND the paymaster + defender owner. */
  walletClient: WalletClient;
  chain: Chain;
  registryAddress: Address;
  paymasterAddress: Address;
  /** Default: read from the paymaster's `defender()` view. */
  defenderAddress?: Address;
  /**
   * Existing policy to activate. When omitted, a policy is CREATED
   * from `template` + `policyBindings` (both required then).
   */
  policyId?: Hex;
  /** Template for a created policy. Default 'demo'. */
  template?: PolicyTemplateName;
  /** Bindings for a created policy (required when creating). */
  policyBindings?: PolicyBindings;
  /**
   * Fee ceiling (wei per gas) to set when the paymaster's current
   * ceiling differs. REQUIRED when funding is requested and the
   * current ceiling is 0 — the funding derivation cannot price a
   * zero ceiling, so activation fails closed instead of guessing.
   */
  feeCeiling?: bigint;
  /**
   * Target EntryPoint deposit (wei) for the paymaster. When the
   * current deposit already meets it, funding is skipped. Omit to
   * skip funding entirely (the policy activates unfunded — every
   * sponsored op then fails validation with AA31 until funded).
   */
  fundingAmount?: bigint;
  /**
   * Defender spend-rate window (seconds) used by the funding
   * derivation. The derivation reads the defender's window and
   * derives (cap, threshold) FROM it, so the window is an
   * operator-chosen input, set before deriving. Default 3600 (1 h).
   * Only used when funding is requested.
   */
  defenderWindowSeconds?: number;
  /** Users to authorize under the policy (skipped when omitted/empty). */
  users?: readonly Address[];
}

const POLICY_STATUS_NAMES = ['DRAFT', 'ACTIVE', 'PAUSED', 'REVOKED'] as const;

// Round 23: every read that drives an activation decision (skip a
// step, send a transaction, move funding, report complete) is
// validated fail-closed. Previously these were cast-trusted: a
// truthy non-boolean `isAuthorized`/`allowedPolicies`/
// `isPolicyActive` skipped authorization/allowlisting and still
// reported complete, a garbage `defender()` address became the
// target of defender-configuration transactions, and string/
// negative fee-ceiling/deposit/balance reads fed funding
// arithmetic. A lying or malformed RPC must stop activation,
// never steer it.
function assertBooleanRead(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') {
    throw new ActivationError(
      `${what} returned a non-boolean (${typeof value}); refusing to drive activation from a malformed read.`,
    );
  }
  return value;
}

function assertUint256Read(value: unknown, what: string): bigint {
  if (typeof value !== 'bigint' || value < 0n || value > MAX_UINT256) {
    throw new ActivationError(
      `${what} returned ${typeof value === 'bigint' ? value.toString() : `a ${typeof value}`}, not a uint256; refusing to drive activation from a malformed read.`,
    );
  }
  return value;
}

interface PolicyRead {
  status: number;
  sponsor: Address;
  paymaster: Address;
  requiresReservation: boolean;
}

/** Read the stored policy struct (status/sponsor/paymaster only). */
async function readPolicy(
  publicClient: PublicClient,
  registryAddress: Address,
  policyId: Hex,
): Promise<PolicyRead> {
  try {
    const policy = (await publicClient.readContract({
      address: registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'getPolicy',
      args: [policyId],
    })) as unknown as PolicyRead;
    // Strict shape (Phase 8.5.84, S2): activation decisions (funding
    // gate, cross-binding) must not rest on cast-trusted fields.
    if (
      policy === null ||
      typeof policy !== 'object' ||
      typeof policy.status !== 'number' ||
      !Number.isInteger(policy.status) ||
      policy.status < 0 ||
      policy.status >= POLICY_STATUS_NAMES.length ||
      typeof policy.requiresReservation !== 'boolean'
    ) {
      throw new ActivationError(`Registry getPolicy(${policyId}) returned a malformed policy record.`, {
        details: { policyId },
      });
    }
    return {
      status: policy.status,
      sponsor: assertAddress(policy.sponsor, 'policy.sponsor'),
      paymaster: assertAddress(policy.paymaster, 'policy.paymaster'),
      requiresReservation: policy.requiresReservation,
    };
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
}

/**
 * Convert a funding-gate revert into a clear ActivationError. The
 * gate reverts `FundingGateRejected(policyId, ruleId)`; the SDK's
 * error decoder has no typed mapping for it, so without this the
 * caller would see only "unmapped error FundingGateRejected" with the
 * rule id lost. The sizing rules live in
 * `GasPassPaymasterLib._derive` — this message names them so the
 * operator knows what to fix.
 */
function toFundingGateActivationError(err: unknown, context: string): Error {
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('FundingGateRejected')) {
    return new ActivationError(
      `${context}: the funding gate rejected the operation (FundingGateRejected). Sizing rules (GasPassPaymasterLib._derive): requiresReservation must be true; the deposit must cover holdback + worstPrime (maxSpendPerTx + 90,600 x feeCeiling + 0.0603 ether masking bound, then doubled); feeCeiling must exceed the base fee; the defender window must be 1 s..1 day.`,
      { details: { context } },
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}

/**
 * One-time sponsor activation. Mirrors the production deployment
 * procedure (`scripts/DeployPerPolicyUnit.s.sol` steps 6–11) and is
 * idempotent: re-running it after a partial run, or on an already
 * active sponsorship, skips every step whose on-chain state already
 * matches. Throws `ActivationError` (fail-closed) on any step that
 * cannot complete — including a funding-gate rejection, which names
 * the failing rule instead of guessing at defender params.
 */
export async function activateSponsorshipOnce(
  config: SponsorActivationConfig,
): Promise<ActivationReport> {
  if (config === null || typeof config !== 'object') {
    throw new ConfigurationError('activateSponsorshipOnce() expects a config object.');
  }
  const registryAddress = assertNonZeroAddress(config.registryAddress, 'registryAddress');
  const paymasterAddress = assertNonZeroAddress(config.paymasterAddress, 'paymasterAddress');
  const { publicClient, walletClient, chain } = config;
  if (
    publicClient === null ||
    typeof publicClient !== 'object' ||
    typeof publicClient.readContract !== 'function' ||
    walletClient === null ||
    typeof walletClient !== 'object' ||
    typeof walletClient.writeContract !== 'function' ||
    chain === null ||
    typeof chain !== 'object' ||
    !Number.isSafeInteger(chain.id) ||
    chain.id <= 0
  ) {
    throw new ConfigurationError('activateSponsorshipOnce expects viem publicClient + walletClient and a chain object.');
  }
  if (config.users !== undefined && !Array.isArray(config.users)) {
    throw new ConfigurationError('users must be an array of addresses.');
  }
  if (config.feeCeiling !== undefined) {
    assertNonNegativeBigint(config.feeCeiling, 'feeCeiling');
    if (config.feeCeiling > MAX_UINT256) {
      throw new ConfigurationError('feeCeiling exceeds uint256 (the paymaster fee-ceiling field).');
    }
  }
  if (config.fundingAmount !== undefined) {
    assertNonNegativeBigint(config.fundingAmount, 'fundingAmount');
    if (config.fundingAmount > MAX_UINT256) {
      throw new ConfigurationError('fundingAmount exceeds uint256 (the EntryPoint deposit field).');
    }
  }
  if (walletClient.account === undefined || walletClient.account === null) {
    throw new ConfigurationError(
      'walletClient has no account set. activateSponsorshipOnce() sends transactions, so the WalletClient needs an account (the sponsor/owner signer).',
    );
  }
  const account = walletClient.account;
  assertNonZeroAddress(
    (account as { address?: unknown }).address,
    'walletClient.account.address',
  );

  const steps: ActivationStep[] = [];
  let activationGasFeesWei = 0n;
  let fundedDepositWei = 0n;

  /** Send one write, wait for inclusion, fail on revert, accumulate the gas fee. */
  const send = async (
    to: Address,
    abi: readonly unknown[],
    functionName: string,
    args: readonly unknown[],
    value?: bigint,
  ): Promise<{ hash: Hash; receipt: TransactionReceipt }> => {
    let hash: Hash;
    try {
      hash = await walletClient.writeContract({
        address: to,
        abi: abi as never,
        functionName: functionName as never,
        args: args as never,
        account,
        chain,
        ...(value !== undefined ? { value } : {}),
      });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    hash = assertTransactionHash(hash, `${functionName} transaction hash`);
    let receipt: TransactionReceipt;
    try {
      receipt = await publicClient.waitForTransactionReceipt({ hash });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    if (assertMinedReceipt(receipt, { hash, to, label: functionName }) === 'reverted') {
      throw new ActivationError(
        `Activation transaction ${functionName} (${hash}) was included but reverted.`,
        { details: { functionName, hash } },
      );
    }
    activationGasFeesWei +=
      assertUint256Read(receipt.gasUsed, `${functionName} receipt.gasUsed`) *
      (receipt.effectiveGasPrice ?? 0n);
    return { hash, receipt };
  };

  // --- Step 1: policy — create from template, or reuse the given one. ---
  let policyId: Hex;
  if (config.policyId !== undefined) {
    // S2 integrity: zero policyId refused locally, before any RPC
    // read — a lying RPC answering policyExists(zero)=true must not
    // bind activation/funding to a policy that cannot exist (R18 class).
    policyId = assertNonZeroBytes32(config.policyId, 'policyId');
    let exists: boolean;
    try {
      exists = await publicClient.readContract({
        address: registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'policyExists',
        args: [policyId],
      });
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    exists = assertBooleanRead(exists, 'Registry policyExists');
    if (!exists) {
      throw new ActivationError(
        `Policy ${policyId} does not exist in the registry. Pass policyBindings (+ template) to create it, or fix the ID.`,
        { details: { policyId } },
      );
    }
    steps.push({
      name: 'create-policy',
      status: 'skipped-already-done',
      note: `Policy ${policyId} already exists; reusing it.`,
    });
  } else {
    if (config.policyBindings === undefined) {
      throw new ConfigurationError(
        'No policyId given: pass policyBindings (+ optional template) to create the policy, or pass an existing policyId.',
      );
    }
    // Only `undefined` defaults (bug-hunt integration 2026-12-16):
    // `template: null` used to fall through `??` and silently create
    // a policy from the demo template; now it reaches
    // buildPolicyFromTemplate and is refused as an unknown template.
    // (`users: null` is already refused by the array check above.)
    const input = buildPolicyFromTemplate(config.template === undefined ? 'demo' : config.template, config.policyBindings);
    const { hash, receipt } = await send(
      registryAddress,
      gasPassRegistryAbi,
      'createPolicy',
      [input],
    );
    const created = parseEventLogs({
      abi: gasPassRegistryAbi,
      eventName: 'PolicyCreated',
      logs: receipt.logs,
    });
    // Round 23: the created ID is taken only from a PolicyCreated
    // log emitted by THIS registry, naming THIS paymaster, with a
    // non-zero bytes32 ID; conflicting distinct IDs refuse rather
    // than first-wins. A foreign-emitter log in a lying receipt
    // must not bind activation (and its funding) to another policy.
    const createdIds = new Set<string>();
    for (const log of created) {
      const emitter = (log as { address?: unknown }).address;
      if (
        typeof emitter !== 'string' ||
        emitter.toLowerCase() !== registryAddress.toLowerCase()
      ) {
        continue;
      }
      const args = log.args as { policyId?: unknown; paymaster?: unknown };
      if (
        typeof args.paymaster !== 'string' ||
        args.paymaster.toLowerCase() !== paymasterAddress.toLowerCase()
      ) {
        throw new ActivationError(
          `createPolicy transaction ${hash} emitted PolicyCreated for paymaster ${String(args.paymaster)}, not the configured paymaster ${paymasterAddress}; refusing to bind activation to it.`,
          { details: { hash } },
        );
      }
      createdIds.add(assertNonZeroBytes32(args.policyId, 'PolicyCreated.policyId').toLowerCase());
    }
    if (createdIds.size !== 1) {
      throw new ActivationError(
        `createPolicy transaction ${hash} mined but ${createdIds.size === 0 ? 'no PolicyCreated event from this registry' : 'conflicting PolicyCreated policy IDs'} was found; refusing to guess the policy ID.`,
        { details: { hash } },
      );
    }
    policyId = [...createdIds][0] as Hex;
    steps.push({
      name: 'create-policy',
      status: 'executed',
      hash,
      note: `Created policy ${policyId} from template '${config.template === undefined ? 'demo' : config.template}'.`,
    });
  }

  const policy = await readPolicy(publicClient, registryAddress, policyId);
  if (policy.paymaster.toLowerCase() !== paymasterAddress.toLowerCase()) {
    throw new ActivationError(
      `Policy ${policyId} is bound to paymaster ${policy.paymaster}, not the configured paymaster ${paymasterAddress}. Activation refuses to cross-bind a policy.`,
      { details: { policyId, expected: paymasterAddress, actual: policy.paymaster } },
    );
  }

  // Round 23: a PAUSED/REVOKED policy can never be activated by
  // this flow, so refuse BEFORE any write or funding. Previously
  // the status was only checked at the final step — after the
  // fee ceiling, defender, allowlist, authorization and gated
  // funding had already been sent against a dead policy.
  if (policy.status !== 0 && policy.status !== 1) {
    const name = POLICY_STATUS_NAMES[policy.status] ?? `UNKNOWN(${policy.status})`;
    throw new ActivationError(
      `Policy ${policyId} is ${name} and cannot be activated (${name === 'REVOKED' ? 'revocation is terminal' : 'unpause it via the registry first'}); refusing before any activation write or funding.`,
      { details: { policyId, status: name } },
    );
  }

  // Defender address: explicit config wins, else the paymaster's own view.
  let defenderAddress: Address;
  if (config.defenderAddress !== undefined) {
    defenderAddress = assertNonZeroAddress(config.defenderAddress, 'defenderAddress');
  } else {
    try {
      defenderAddress = assertAddress(
        await publicClient.readContract({
          address: paymasterAddress,
          abi: gasPassPaymasterAbi,
          functionName: 'defender',
          args: [],
        }),
        'paymaster.defender()',
      );
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }

  // --- Step 2: fee ceiling (must precede the funding derivation, and
  //      is frozen once the unit is bound+funded — so set it now). ---
  let feeCeiling: bigint;
  try {
    feeCeiling = assertUint256Read(
      await publicClient.readContract({
        address: paymasterAddress,
        abi: gasPassPaymasterAbi,
        functionName: 'feeCeiling',
        args: [],
      }),
      'paymaster.feeCeiling()',
    );
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  if (config.feeCeiling !== undefined && config.feeCeiling !== feeCeiling) {
    assertNonNegativeBigint(config.feeCeiling, 'feeCeiling');
    const { hash } = await send(
      paymasterAddress,
      gasPassPaymasterAbi,
      'setFeeCeiling',
      [config.feeCeiling],
    );
    feeCeiling = config.feeCeiling;
    steps.push({
      name: 'set-fee-ceiling',
      status: 'executed',
      hash,
      note: `Fee ceiling set to ${feeCeiling.toString()} wei/gas.`,
    });
  } else if (config.feeCeiling !== undefined) {
    steps.push({
      name: 'set-fee-ceiling',
      status: 'skipped-already-done',
      note: `Fee ceiling already ${feeCeiling.toString()} wei/gas.`,
    });
  } else {
    steps.push({
      name: 'set-fee-ceiling',
      status: 'skipped-not-requested',
      note: `No feeCeiling requested; current ceiling is ${feeCeiling.toString()} wei/gas.`,
    });
  }

  // --- Step 3: defender funding-gate params (derived, never guessed).
  //      Required before ANY funding: the gate rejects a zero or
  //      mismatched cap/threshold outright. Skipped when no funding is
  //      requested — an unfunded activation needs no gate params yet. ---
  const fundingAmount =
    config.fundingAmount === undefined
      ? undefined
      : assertNonNegativeBigint(config.fundingAmount, 'fundingAmount');
  let depositBefore = 0n;
  try {
    depositBefore = assertUint256Read(
      await publicClient.readContract({
        address: paymasterAddress,
        abi: gasPassPaymasterAbi,
        functionName: 'getDeposit',
        args: [],
      }),
      'paymaster.getDeposit()',
    );
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  const needsFunding = fundingAmount !== undefined && fundingAmount > 0n && depositBefore < fundingAmount;
  if (needsFunding && fundingAmount !== undefined) {
    if (feeCeiling === 0n) {
      throw new ActivationError(
        'Cannot fund: the paymaster fee ceiling is 0 and no feeCeiling was provided. The funding derivation cannot price a zero ceiling — pass feeCeiling (e.g. 5 gwei, the live deployment value) and re-run.',
        { details: { policyId, fundingAmount: fundingAmount.toString() } },
      );
    }
    // FG-8: the funding gate REQUIRES a mandatory-reservation policy
    // (`requiresReservation == true`). Fail closed with a clear error
    // instead of letting `fundingDerivation` revert `FundingGateRejected`
    // with the opaque rule id 'requiresReservation-false'.
    if (!policy.requiresReservation) {
      throw new ActivationError(
        `Cannot fund policy ${policyId}: the funding gate (FG-8) requires a mandatory-reservation policy (requiresReservation == true), but this policy has it false. Re-create the policy from a template with requiresReservation (e.g. 'conservative'), or fund through the deployment procedure instead.`,
        { details: { policyId } },
      );
    }
    // The derivation reads the defender's spend-rate window and
    // derives (cap, threshold) FROM it — so the window is an
    // operator-chosen input, set BEFORE deriving (same order as
    // DeployPerPolicyUnit steps 6–7). Default 3600 s.
    const windowSeconds = config.defenderWindowSeconds === undefined ? 3600 : config.defenderWindowSeconds;
    if (!Number.isInteger(windowSeconds) || windowSeconds <= 0 || windowSeconds > 86_400) {
      throw new ConfigurationError(
        `defenderWindowSeconds must be an integer in 1..86400 (the funding derivation window bound), got: ${typeof windowSeconds === 'number' ? String(windowSeconds) : typeof windowSeconds}.`,
      );
    }
    if (defenderAddress === zeroAddress) {
      throw new ActivationError('Cannot fund: no defender is wired on the paymaster (defender() is the zero address).', {
        details: { policyId },
      });
    }
    const readDefender = async (
      functionName: 'globalSpendCap' | 'spendRateThreshold' | 'spendRateWindow',
    ): Promise<bigint> => {
      try {
        return assertUint256Read(
          await publicClient.readContract({
            address: defenderAddress,
            abi: selfDefendingControllerAbi,
            functionName,
            args: [],
          }),
          `defender.${functionName}()`,
        );
      } catch (err) {
        throw decodeSponsorshipError(err);
      }
    };
    const curWindow = await readDefender('spendRateWindow');
    if (curWindow !== BigInt(windowSeconds)) {
      const { hash } = await send(
        defenderAddress,
        selfDefendingControllerAbi,
        'setSpendRateWindow',
        [BigInt(windowSeconds)],
      );
      steps.push({
        name: 'configure-defender',
        status: 'executed',
        hash,
        note: `setSpendRateWindow ${curWindow.toString()} → ${windowSeconds} (operator-chosen input to the funding derivation).`,
      });
    }
    let derivation: readonly [bigint, bigint, bigint, bigint, bigint, bigint];
    try {
      derivation = (await publicClient.readContract({
        address: paymasterAddress,
        abi: gasPassPaymasterAbi,
        functionName: 'fundingDerivation',
        args: [policyId, fundingAmount],
      })) as unknown as readonly [bigint, bigint, bigint, bigint, bigint, bigint];
    } catch (err) {
      throw toFundingGateActivationError(
        decodeSponsorshipError(err),
        `fundingDerivation for policy ${policyId} at ${fundingAmount.toString()} wei`,
      );
    }
    if (
      !Array.isArray(derivation) ||
      derivation.length < 6 ||
      derivation.some((v) => typeof v !== 'bigint' || v < 0n || v > MAX_UINT256)
    ) {
      throw new ActivationError('fundingDerivation returned a malformed tuple; refusing to configure the defender from it.', {
        details: { policyId },
      });
    }
    const [, , , cap, threshold, window] = derivation;
    const [curCap, curThreshold] = await Promise.all([
      readDefender('globalSpendCap'),
      readDefender('spendRateThreshold'),
    ]);
    if (window !== BigInt(windowSeconds)) {
      throw new ActivationError(
        `Funding derivation returned window ${window.toString()} s, not the configured ${windowSeconds} s; refusing to configure the defender against a derivation that disagrees with its own input.`,
        { details: { policyId, window: window.toString(), configured: windowSeconds } },
      );
    }
    const defenderSets: Array<{ fn: string; want: bigint; cur: bigint }> = [
      { fn: 'setGlobalSpendCap', want: cap, cur: curCap },
      { fn: 'setSpendRateThreshold', want: threshold, cur: curThreshold },
    ];
    let configured = false;
    for (const { fn, want, cur } of defenderSets) {
      if (want !== cur) {
        const { hash } = await send(defenderAddress, selfDefendingControllerAbi, fn, [want]);
        steps.push({
          name: 'configure-defender',
          status: 'executed',
          hash,
          note: `${fn} ${cur.toString()} → ${want.toString()} (derived for a ${fundingAmount.toString()}-wei deposit).`,
        });
        configured = true;
      }
    }
    if (!configured) {
      steps.push({
        name: 'configure-defender',
        status: 'skipped-already-done',
        note: `Defender params already match the derivation (cap ${cap.toString()}, threshold ${threshold.toString()}, window ${window.toString()}).`,
      });
    }
  } else {
    steps.push({
      name: 'configure-defender',
      status: 'skipped-not-requested',
      note:
        fundingAmount === undefined || fundingAmount === 0n
          ? 'No funding requested; defender gate params are not needed until funding.'
          : `Deposit ${depositBefore.toString()} wei already meets the ${fundingAmount.toString()}-wei target.`,
    });
  }

  // --- Step 4: allowlist (binds the policy to this paymaster unit). ---
  let allowed: boolean;
  try {
    allowed = assertBooleanRead(
      await publicClient.readContract({
        address: paymasterAddress,
        abi: gasPassPaymasterAbi,
        functionName: 'allowedPolicies',
        args: [policyId],
      }),
      'paymaster.allowedPolicies()',
    );
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  if (!allowed) {
    const { hash } = await send(paymasterAddress, gasPassPaymasterAbi, 'setPolicyAllowed', [
      policyId,
      true,
    ]);
    steps.push({
      name: 'allowlist-policy',
      status: 'executed',
      hash,
      note: `Policy ${policyId} allowlisted on the paymaster.`,
    });
  } else {
    steps.push({
      name: 'allowlist-policy',
      status: 'skipped-already-done',
      note: `Policy ${policyId} is already allowlisted.`,
    });
  }
  // Verify the binding landed (fail-closed: a mis-bound unit must never be funded).
  let boundPolicyId: Hex;
  try {
    boundPolicyId = assertBytes32(
      await publicClient.readContract({
        address: paymasterAddress,
        abi: gasPassPaymasterAbi,
        functionName: 'boundPolicyId',
        args: [],
      }),
      'paymaster.boundPolicyId()',
    );
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  if (boundPolicyId.toLowerCase() !== policyId.toLowerCase()) {
    throw new ActivationError(
      `Paymaster boundPolicyId ${boundPolicyId} != policy ${policyId} after allowlisting; refusing to fund a mis-bound unit.`,
      { details: { policyId, boundPolicyId } },
    );
  }

  // --- Step 5: authorize users. ---
  const users = config.users ?? [];
  if (users.length === 0) {
    steps.push({
      name: 'authorize-users',
      status: 'skipped-not-requested',
      note: 'No users given; nobody is authorized by this run (authorize later via GasPass.activate or the registry).',
    });
  } else {
    const seenUsers = new Set<string>();
    for (const rawUser of users) {
      const user = assertNonZeroAddress(rawUser, 'users[]');
      if (seenUsers.has(user.toLowerCase())) continue;
      seenUsers.add(user.toLowerCase());
      let authorized: boolean;
      try {
        authorized = assertBooleanRead(
          await publicClient.readContract({
            address: registryAddress,
            abi: gasPassRegistryAbi,
            functionName: 'isAuthorized',
            args: [policyId, user],
          }),
          'registry.isAuthorized()',
        );
      } catch (err) {
        throw decodeSponsorshipError(err);
      }
      if (authorized) {
        steps.push({
          name: 'authorize-users',
          status: 'skipped-already-done',
          note: `User ${user} is already authorized under ${policyId}.`,
        });
      } else {
        const { hash } = await send(registryAddress, gasPassRegistryAbi, 'authorizeUser', [
          policyId,
          user,
          0n,
        ]);
        steps.push({
          name: 'authorize-users',
          status: 'executed',
          hash,
          note: `Authorized user ${user} under ${policyId} (no expiry).`,
        });
      }
    }
  }

  // --- Step 6: fund the EntryPoint deposit through the GATED path. ---
  //      The paymaster must already hold the funds (fundPolicy forwards
  //      from its own balance — it is NOT payable), so the shortfall is
  //      transferred to the paymaster first. A direct EntryPoint
  //      depositTo is never used: it would leave fundedTotal at 0 and
  //      trip UnaccountedSurplus on every validation (Phase 8.5.8).
  if (needsFunding && fundingAmount !== undefined) {
    const shortfall = fundingAmount - depositBefore;
    let paymasterBalance: bigint;
    try {
      paymasterBalance = assertUint256Read(
        await publicClient.getBalance({ address: paymasterAddress }),
        'paymaster balance',
      );
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    if (paymasterBalance < shortfall) {
      let transferHash: Hash;
      try {
        transferHash = await walletClient.sendTransaction({
          to: paymasterAddress,
          value: shortfall - paymasterBalance,
          account,
          chain,
        });
      } catch (err) {
        throw decodeSponsorshipError(err);
      }
      transferHash = assertTransactionHash(transferHash, 'funding transfer transaction hash');
      let transferReceipt: TransactionReceipt;
      try {
        transferReceipt = await publicClient.waitForTransactionReceipt({ hash: transferHash });
      } catch (err) {
        throw decodeSponsorshipError(err);
      }
      if (
        assertMinedReceipt(transferReceipt, {
          hash: transferHash,
          to: paymasterAddress,
          label: 'funding transfer',
        }) === 'reverted'
      ) {
        throw new ActivationError(
          `Funding transfer of ${(shortfall - paymasterBalance).toString()} wei to the paymaster (${transferHash}) reverted.`,
          { details: { hash: transferHash } },
        );
      }
      activationGasFeesWei +=
        assertUint256Read(transferReceipt.gasUsed, 'funding transfer receipt.gasUsed') *
        (transferReceipt.effectiveGasPrice ?? 0n);
      steps.push({
        name: 'fund-deposit',
        status: 'executed',
        hash: transferHash,
        note: `Transferred ${(shortfall - paymasterBalance).toString()} wei to the paymaster (its balance was ${paymasterBalance.toString()} wei).`,
      });
    }
    // The gate is the authority: re-read it at the exact new total.
    let gate: readonly [boolean, string];
    try {
      gate = (await publicClient.readContract({
        address: paymasterAddress,
        abi: gasPassPaymasterAbi,
        functionName: 'checkFundingGate',
        args: [policyId, shortfall],
      })) as unknown as readonly [boolean, string];
    } catch (err) {
      throw toFundingGateActivationError(
        decodeSponsorshipError(err),
        `checkFundingGate for policy ${policyId}`,
      );
    }
    if (!Array.isArray(gate) || gate.length < 2 || typeof gate[0] !== 'boolean' || typeof gate[1] !== 'string') {
      throw new ActivationError('checkFundingGate returned a malformed result; refusing to fund ungated.', {
        details: { policyId },
      });
    }
    if (!gate[0]) {
      throw new ActivationError(
        `Funding gate rejected funding ${shortfall.toString()} wei for policy ${policyId}: rule '${gate[1]}'. Fix the defender params / fee ceiling and re-run; activation stops here rather than funding ungated.`,
        { details: { policyId, rule: gate[1], shortfall: shortfall.toString() } },
      );
    }
    let fundHash: Hash;
    try {
      ({ hash: fundHash } = await send(paymasterAddress, gasPassPaymasterAbi, 'fundPolicy', [
        policyId,
        shortfall,
      ]));
    } catch (err) {
      throw toFundingGateActivationError(err, `fundPolicy for ${policyId}`);
    }
    const hash = fundHash;
    fundedDepositWei = shortfall;
    steps.push({
      name: 'fund-deposit',
      status: 'executed',
      hash,
      note: `fundPolicy(${shortfall.toString()} wei) — gated funding; deposit now ${fundingAmount.toString()} wei.`,
    });
  } else {
    steps.push({
      name: 'fund-deposit',
      status:
        fundingAmount === undefined || fundingAmount === 0n
          ? 'skipped-not-requested'
          : 'skipped-already-done',
      note:
        fundingAmount === undefined || fundingAmount === 0n
          ? 'No fundingAmount given; the paymaster is left unfunded (sponsorship fails AA31 until funded).'
          : `Deposit ${depositBefore.toString()} wei already meets the ${fundingAmount.toString()}-wei target.`,
    });
  }

  // --- Step 7: activate the policy (DRAFT → ACTIVE). ---
  const statusNow = (await readPolicy(publicClient, registryAddress, policyId)).status;
  const statusName = POLICY_STATUS_NAMES[statusNow] ?? `UNKNOWN(${statusNow})`;
  if (statusName === 'ACTIVE') {
    steps.push({
      name: 'activate-policy',
      status: 'skipped-already-done',
      note: `Policy ${policyId} is already ACTIVE.`,
    });
  } else if (statusName === 'DRAFT') {
    const { hash } = await send(registryAddress, gasPassRegistryAbi, 'activatePolicy', [policyId]);
    steps.push({
      name: 'activate-policy',
      status: 'executed',
      hash,
      note: `Policy ${policyId} activated (DRAFT → ACTIVE).`,
    });
  } else {
    throw new ActivationError(
      `Policy ${policyId} is ${statusName} and cannot be activated (${statusName === 'REVOKED' ? 'revocation is terminal' : 'pause first, then re-activate via the registry'}).`,
      { details: { policyId, status: statusName } },
    );
  }

  // Final verification: the policy must be ACTIVE and the deposit read back.
  let active: boolean;
  try {
    active = assertBooleanRead(
      await publicClient.readContract({
        address: registryAddress,
        abi: gasPassRegistryAbi,
        functionName: 'isPolicyActive',
        args: [policyId],
      }),
      'registry.isPolicyActive()',
    );
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  if (!active) {
    throw new ActivationError(
      `Activation finished but registry.isPolicyActive(${policyId}) is still false; refusing to report success.`,
      { details: { policyId } },
    );
  }
  let depositAfter: bigint;
  try {
    depositAfter = assertUint256Read(
      await publicClient.readContract({
        address: paymasterAddress,
        abi: gasPassPaymasterAbi,
        functionName: 'getDeposit',
        args: [],
      }),
      'paymaster.getDeposit()',
    );
  } catch (err) {
    throw decodeSponsorshipError(err);
  }

  if (fundingAmount !== undefined && fundingAmount > 0n && depositAfter < fundingAmount) {
    throw new ActivationError(
      `Activation finished but the paymaster deposit read back as ${depositAfter.toString()} wei, below the ${fundingAmount.toString()}-wei funding target; refusing to report complete.`,
      { details: { policyId, depositAfter: depositAfter.toString(), fundingAmount: fundingAmount.toString() } },
    );
  }

  return {
    policyId,
    registryAddress,
    paymasterAddress,
    defenderAddress,
    steps,
    activationGasFeesWei,
    fundedDepositWei,
    depositAfterWei: depositAfter,
    complete: true,
  };
}

// ---------------------------------------------------------------------------
// Application registration (off-chain developer record)
// ---------------------------------------------------------------------------

/**
 * A developer's application registration: the off-chain record binding
 * an application to its sponsorship. There is NO on-chain app registry
 * contract — this is validated configuration the developer saves
 * (e.g. `gaspass-app.json`) and loads at startup. `registeredAt` is
 * the wall-clock time of registration; the on-chain facts (policy
 * ACTIVE, paymaster live, allowlist) are verified live at
 * registration time and recorded here for audit.
 */
export interface ApplicationRegistration {
  appName: string;
  description: string;
  chainId: number;
  registryAddress: Address;
  paymasterAddress: Address;
  policyId: Hex;
  sponsor: Address;
  accountAddress: Address;
  allowedTargets: Address[];
  allowedSelectors: Hex[];
  registeredAt: string;
}

export interface RegisterApplicationArgs {
  inspector: GasPassInspector;
  appName: string;
  description?: string;
  policyId: Hex;
  accountAddress: Address;
}

/**
 * Register an application against a live sponsorship. Validates
 * on-chain first: the policy must exist and be ACTIVE and the
 * paymaster must be live — a registration is never issued for a dead
 * sponsorship. The returned record is JSON-serializable (no bigints).
 */
export async function registerApplication(
  args: RegisterApplicationArgs,
): Promise<ApplicationRegistration> {
  if (args === null || typeof args !== 'object') {
    throw new ConfigurationError('registerApplication expects an args object.');
  }
  if (typeof args.appName !== 'string' || args.appName.trim() === '' || args.appName.length > 128) {
    throw new ConfigurationError('appName must be a non-empty string of at most 128 characters.');
  }
  if (args.description !== undefined && (typeof args.description !== 'string' || args.description.length > 1024)) {
    throw new ConfigurationError('description must be a string of at most 1024 characters.');
  }
  if (args.inspector === null || typeof args.inspector !== 'object' || typeof args.inspector.inspectPolicy !== 'function') {
    throw new ConfigurationError('registerApplication expects a GasPassInspector.');
  }
  const policyId = assertNonZeroBytes32(args.policyId, 'policyId');
  const accountAddress = assertNonZeroAddress(args.accountAddress, 'accountAddress');
  const inspector = args.inspector;
  const inspected = await inspector.inspectPolicy(policyId);
  if (!inspected.exists) {
    throw new ActivationError(`Cannot register application: policy ${policyId} does not exist.`, {
      details: { policyId },
    });
  }
  if (!inspected.active) {
    throw new ActivationError(
      `Cannot register application: policy ${policyId} is not ACTIVE (status ${inspected.policy.status}${inspected.expired ? ', expired' : ''}). Activate it first with activateSponsorshipOnce().`,
      { details: { policyId, status: inspected.policy.status } },
    );
  }
  const paymasterInfo = await inspector.getPaymasterInfo();
  if (!paymasterInfo.live) {
    throw new ActivationError(
      `Cannot register application: paymaster ${paymasterInfo.address} is not live (paused=${paymasterInfo.paused}, deposit=${paymasterInfo.deposit.toString()} wei).`,
      { details: { policyId, paymaster: paymasterInfo.address } },
    );
  }
  return {
    appName: args.appName.trim(),
    description: args.description ?? '',
    chainId: inspector.config.chainId,
    registryAddress: inspector.config.registryAddress,
    paymasterAddress: paymasterInfo.address,
    policyId,
    sponsor: inspected.policy.sponsor,
    accountAddress,
    allowedTargets: [...inspected.policy.allowedTargets],
    allowedSelectors: [...inspected.policy.allowedSelectors],
    registeredAt: new Date().toISOString(),
  };
}

/** Serialize a registration (plain JSON — the record holds no bigints). */
export function applicationRegistrationToJson(
  registration: ApplicationRegistration,
): string {
  let json: string;
  try {
    json = JSON.stringify(registration, null, 2);
  } catch (err) {
    throw new ConfigurationError(
      `Application registration is not JSON-serializable: ${err instanceof Error ? err.message : String(err)}.`,
    );
  }
  // Round-trip validation (Phase 8.5.84, S2): never emit a record
  // parseApplicationRegistration would reject.
  parseApplicationRegistration(json);
  return json;
}

/**
 * Parse + validate a registration record (e.g. loaded from
 * `gaspass-app.json`). Throws `ValidationError` on any malformed or
 * missing field — a hand-edited file can never silently change the
 * policy, paymaster, or allowlist the app runs against.
 */
export function parseApplicationRegistration(json: string): ApplicationRegistration {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch (err) {
    throw new ConfigurationError(
      `Application registration is not valid JSON: ${err instanceof Error ? err.message : String(err)}.`,
    );
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ConfigurationError('Application registration must be a JSON object.');
  }
  const r = parsed as Record<string, unknown>;
  const requireString = (field: string): string => {
    if (typeof r[field] !== 'string' || (r[field] as string).trim() === '') {
      throw new ConfigurationError(`Application registration field '${field}' must be a non-empty string.`);
    }
    return r[field] as string;
  };
  const appName = requireString('appName').trim();
  if (appName.length > 128) {
    throw new ConfigurationError("Application registration field 'appName' exceeds 128 characters.");
  }
  if (r['description'] !== undefined && typeof r['description'] !== 'string') {
    throw new ConfigurationError("Application registration field 'description' must be a string.");
  }
  const description = typeof r['description'] === 'string' ? (r['description'] as string) : '';
  if (typeof r['chainId'] !== 'number' || !Number.isSafeInteger(r['chainId']) || r['chainId'] <= 0) {
    throw new ConfigurationError("Application registration field 'chainId' must be a positive integer.");
  }
  const chainId = r['chainId'] as number;
  const registryAddress = assertNonZeroAddress(r['registryAddress'], 'registryAddress');
  const paymasterAddress = assertNonZeroAddress(r['paymasterAddress'], 'paymasterAddress');
  const policyId = assertNonZeroBytes32(r['policyId'], 'policyId');
  const sponsor = assertNonZeroAddress(r['sponsor'], 'sponsor');
  const accountAddress = assertNonZeroAddress(r['accountAddress'], 'accountAddress');
  if (!Array.isArray(r['allowedTargets']) || !Array.isArray(r['allowedSelectors'])) {
    throw new ConfigurationError("Application registration fields 'allowedTargets' / 'allowedSelectors' must be arrays.");
  }
  const allowedTargets = (r['allowedTargets'] as unknown[]).map((t, i) =>
    assertNonZeroAddress(t, `allowedTargets[${i}]`),
  );
  if (new Set(allowedTargets.map((t) => t.toLowerCase())).size !== allowedTargets.length) {
    throw new ConfigurationError("Application registration field 'allowedTargets' contains duplicates.");
  }
  const allowedSelectors = (r['allowedSelectors'] as unknown[]).map((s, i) => {
    const sel = assertHex(s, `allowedSelectors[${i}]`);
    if (sel.length !== 10) {
      throw new ConfigurationError(`allowedSelectors[${i}] ${sel} is not a 4-byte selector.`);
    }
    return sel;
  });
  if (
    new Set(allowedSelectors.map((sel) => sel.toLowerCase())).size !== allowedSelectors.length
  ) {
    throw new ConfigurationError("Application registration field 'allowedSelectors' contains duplicates.");
  }
  const registeredAt = requireString('registeredAt');
  if (Number.isNaN(Date.parse(registeredAt)) || Date.parse(registeredAt) > Date.now() + 300_000) {
    throw new ConfigurationError("Application registration field 'registeredAt' must be an ISO timestamp.");
  }
  return {
    appName,
    description,
    chainId,
    registryAddress,
    paymasterAddress,
    policyId,
    sponsor,
    accountAddress,
    allowedTargets,
    allowedSelectors,
    registeredAt,
  };
}

// ---------------------------------------------------------------------------
// Quota-aware sponsorship requests
// ---------------------------------------------------------------------------

export interface RequestSponsorshipArgs {
  inspector: GasPassInspector;
  gasPass: GasPass;
  /** The call to sponsor (same shape as `GasPass.execute`). */
  call: { to: Address; data: Hex; value?: bigint };
  /** Target contract of the call (for the eligibility evaluation). */
  target: Address;
  /** 4-byte selector of the call (for the eligibility evaluation). */
  selector: Hex;
  /** Proposed total gas limit (call + verification + preVerification). */
  maxGasLimit: bigint;
  /** Override the live gas price used to price the worst-case cost. */
  gasPrice?: bigint;
  /** Options forwarded to `GasPass.execute` (e.g. `{ reserve: false }`). */
  executeOptions?: ExecuteOptions;
  /**
   * Submission function. Default: `gasPass.execute` (the bundler
   * path). Override for local development (e.g. build + direct
   * `handleOps`) or for tests — the eligibility gate runs either way.
   */
  submit?: (
    call: { to: Address; data: Hex; value?: bigint },
    options?: ExecuteOptions,
  ) => Promise<ExecuteResult>;
}

export interface SponsorshipRequestResult {
  /** The eligibility evaluation that admitted this request. */
  evaluation: SponsorshipEvaluation;
  submitted: true;
  result: ExecuteResult;
}

/**
 * Quota-aware sponsorship request: evaluate eligibility (quota,
 * budget, caps, allowlist, liveness) BEFORE submitting anything, and
 * submit only when eligible. An ineligible request throws the
 * evaluation's typed rejection (code + message + full evaluation in
 * `details`) — no UserOp is built, no bundler is contacted, no quota
 * is consumed. The evaluation is advisory: the paymaster remains the
 * enforcement point, so a concurrent spend can still make validation
 * reject at inclusion time.
 */
export async function requestSponsorship(
  args: RequestSponsorshipArgs,
): Promise<SponsorshipRequestResult> {
  if (args === null || typeof args !== 'object') {
    throw new ConfigurationError('requestSponsorship expects an args object.');
  }
  if (args.submit !== undefined && typeof args.submit !== 'function') {
    throw new ConfigurationError('submit must be a function.');
  }
  if (args.gasPrice !== undefined) assertNonNegativeBigint(args.gasPrice, 'gasPrice');
  const target = assertAddress(args.target, 'target');
  const selector = assertHex(args.selector, 'selector');
  if (selector.length !== 10) {
    throw new ConfigurationError(`selector ${selector} is not a 4-byte selector (expected 0x + 8 hex chars).`);
  }
  assertPositiveBigint(args.maxGasLimit, 'maxGasLimit');
  // Bind the evaluation to the actual call (Phase 8.5.84, S2): the
  // old API evaluated caller-supplied target/selector but submitted
  // args.call unchecked, so the quota gate could approve one call
  // and submit another. The paymaster still enforces on-chain, but
  // the SDK gate must evaluate what it submits.
  const validCall = assertExecuteCall(args.call);
  if (validCall.to.toLowerCase() !== target.toLowerCase()) {
    throw new ConfigurationError(
      `requestSponsorship target ${target} does not match call.to ${validCall.to}; refusing to evaluate one call and submit another.`,
    );
  }
  const callSelector = validCall.data.slice(0, 10).toLowerCase();
  if (callSelector !== selector.toLowerCase()) {
    throw new ConfigurationError(
      `requestSponsorship selector ${selector} does not match the call data selector ${callSelector}; refusing to evaluate one call and submit another.`,
    );
  }
  const evaluation = await args.inspector.evaluateSponsorship({
    policyId: args.gasPass.policyId,
    user: args.gasPass.accountAddress,
    target,
    selector,
    maxGasLimit: args.maxGasLimit,
    ...(args.gasPrice !== undefined ? { gasPrice: args.gasPrice } : {}),
  });
  if (!evaluation.eligible) {
    throw new GasPassError(
      evaluation.rejection ?? GasPassErrorCode.UNKNOWN_ERROR,
      `Sponsorship request refused before submission: ${evaluation.rejectionMessage ?? 'not eligible'}`,
      { details: { evaluation } },
    );
  }
  const submit =
    args.submit ??
    ((call: { to: Address; data: Hex; value?: bigint }, options?: ExecuteOptions) =>
      args.gasPass.execute(call, options));
  const result = await submit(args.call, args.executeOptions);
  return { evaluation, submitted: true, result };
}
