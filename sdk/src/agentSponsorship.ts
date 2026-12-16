/**
 * agentSponsorship.ts — agent-scoped sponsorship (Gap 6): the
 * dedicated-policy-per-agent workflow for AI agents.
 *
 * The model, in one paragraph: an AI agent gets its OWN smart account
 * (distinct from the sponsor who pays and from the operator who runs
 * the agent), its OWN sponsorship policy (created through the existing
 * activation templates, `activation.ts`), and a sponsor-signed EIP-712
 * scoped grant (`contracts/ScopedAuthorization.sol`) that narrows that
 * policy to exactly one target + selector, a finite cumulative
 * `maxCost`, a finite expiry, and a single-use nonce. The agent can
 * therefore only ever spend sponsor gas on the one call shape the
 * sponsor signed for, up to a hard cumulative ceiling, until expiry
 * or revocation — and every step leaves an audit record chaining
 * sponsor -> agent -> operation.
 *
 * What this module is: pure, offline workflow helpers. It validates
 * identities, builds the dedicated policy input, builds the exact
 * EIP-712 typed-data payload the sponsor signs, checks that the
 * agent's permissions are a SUBSET of the sponsor's envelope (and of
 * the policy), derives budget/permission view models, plans
 * revoke/expiry actions, and builds audit-trail records. It NEVER
 * holds a key, signs, sends a transaction, or touches the network:
 * signing is the sponsor wallet's job, registration is a transaction
 * the caller submits (`registerAuthorization`), and sponsorship
 * itself runs through the existing client/inspector paths. Call
 * descriptors returned here name the exact contract function and
 * arguments so the caller can execute them through their own wallet —
 * this module does not execute them.
 *
 * On-chain semantics this module mirrors exactly (never widened):
 * - The signed struct is `ScopedSponsorship(sponsor, user, policyId,
 *   target, selector, maxCost, nonce, expiry, entryPoint, paymaster)`
 *   under the EIP-712 domain ("GasPass Scoped Authorization", "1",
 *   chainId, verifyingContract = the ScopedAuthorization deployment).
 *   Chain binding therefore lives in the domain, not the struct.
 * - Registration enforces subset-of-policy: target and selector must
 *   be in the policy allowlists, and a nonzero `maxCost` must be
 *   `<= policy.maxSpendPerTx`. Note the consequence: because
 *   `maxCost` is a CUMULATIVE ceiling (see below) bounded by the
 *   PER-TX cap, a dedicated agent policy must set `maxSpendPerTx >=`
 *   the intended cumulative budget — and a policy with
 *   `maxSpendPerTx == 0` (unlimited) cannot register a capped grant
 *   at all. This module fails closed on both instead of letting the
 *   registration revert on-chain.
 * - `maxCost` bounds the agent's TOTAL settled spend under the policy
 *   (all authorization sources), derived from the registry's
 *   user-spent ledger: remaining grant allowance is
 *   `maxCost - userSpent`, floored at 0. It is not a per-operation
 *   allowance that resets.
 * - Per operation, a scoped-grant-only agent validates only when
 *   EVERY call in the UserOp matches the signed target + selector
 *   (gate reads on `GasPassInspector.getAuthorizationForCalls`).
 * - Revocation is sponsor/admin-only and also blocks relayer
 *   registration of still-unused pre-signed grants for the pair;
 *   `cancelNonce` kills a specific pre-signed grant outright.
 *   Expiry is enforced via the paymaster `validUntil` clamp (valid
 *   through the expiry second; dead after it).
 *
 * Agent-workflow narrowing (stricter than the contracts, by design):
 * an agent grant built here must have a finite `maxCost > 0` and a
 * finite future expiry — the contracts allow 0 = uncapped / never
 * expires, but an autonomous agent must never hold either. A
 * dedicated agent policy must likewise have finite spend caps, a
 * finite expiry, and `requiresReservation: true` so concurrent agent
 * operations reserve worst-case cost instead of racing the budget.
 */
import {
  encodeAbiParameters,
  hashTypedData,
  keccak256,
  type Address,
  type Hex,
} from 'viem';
import {
  buildPolicyFromTemplate,
  type CreatePolicyInput,
  type PolicyTemplateCaps,
  type PolicyTemplateName,
} from './activation.js';
import { ENTRYPOINT_V07_ADDRESS, PHAROS_ATLANTIC_CHAIN_ID } from './config.js';
import { QuotaExceededError, ValidationError } from './errors.js';
import {
  explainGasPassRejection,
  type QuotaExplanation,
} from './explain.js';
import { POLICY_STATUS_NAMES, type Policy } from './types.js';
import {
  MAX_UINT256,
  assertBytes32,
  assertHex,
  assertNoUnknownKeys,
  assertNonNegativeBigint,
  assertNonZeroAddress,
  assertPositiveBigint,
  assertUint256Amount,
} from './validation.js';

// ---------------------------------------------------------------------------
// EIP-712 scoped-grant constants (contracts/ScopedAuthorization.sol)
// ---------------------------------------------------------------------------

/** EIP-712 domain name of the ScopedAuthorization contract. */
export const AGENT_SCOPED_GRANT_DOMAIN_NAME = 'GasPass Scoped Authorization';
/** EIP-712 domain version of the ScopedAuthorization contract. */
export const AGENT_SCOPED_GRANT_DOMAIN_VERSION = '1';
/** The signed struct's type string; field order is part of the typehash. */
export const AGENT_SCOPED_GRANT_TYPE_STRING =
  'ScopedSponsorship(address sponsor,address user,bytes32 policyId,address target,bytes4 selector,uint256 maxCost,uint256 nonce,uint256 expiry,address entryPoint,address paymaster)';

/** viem `signTypedData` types for the scoped grant, field-for-field. */
export const AGENT_SCOPED_GRANT_TYPES = {
  ScopedSponsorship: [
    { name: 'sponsor', type: 'address' },
    { name: 'user', type: 'address' },
    { name: 'policyId', type: 'bytes32' },
    { name: 'target', type: 'address' },
    { name: 'selector', type: 'bytes4' },
    { name: 'maxCost', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'expiry', type: 'uint256' },
    { name: 'entryPoint', type: 'address' },
    { name: 'paymaster', type: 'address' },
  ],
} as const;
// Frozen at runtime (bughunt-s1) without widening the inferred type:
// mutating a field name/type would change the EIP-712 typehash the
// sponsor signs against.
for (const field of AGENT_SCOPED_GRANT_TYPES.ScopedSponsorship) Object.freeze(field);
Object.freeze(AGENT_SCOPED_GRANT_TYPES.ScopedSponsorship);
Object.freeze(AGENT_SCOPED_GRANT_TYPES);

/** The signed grant message, exactly as the contract struct declares it. */
export interface AgentScopedGrantMessage {
  sponsor: Address;
  /** The agent's smart account (the grant's `user`). */
  user: Address;
  policyId: Hex;
  target: Address;
  selector: Hex;
  /** Cumulative spend ceiling in wei. Agent workflow: always > 0. */
  maxCost: bigint;
  /** Single-use sponsor nonce (arbitrary uint256; never reuse). */
  nonce: bigint;
  /** Unix seconds. Agent workflow: always finite and in the future. */
  expiry: bigint;
  entryPoint: Address;
  paymaster: Address;
}

/** EIP-712 domain binding the grant to one chain + one deployment. */
export interface AgentScopedGrantDomain {
  name: typeof AGENT_SCOPED_GRANT_DOMAIN_NAME;
  version: typeof AGENT_SCOPED_GRANT_DOMAIN_VERSION;
  chainId: number;
  /** The ScopedAuthorization deployment the grant registers with. */
  verifyingContract: Address;
}

// ---------------------------------------------------------------------------
// Agent identity / registration
// ---------------------------------------------------------------------------

export interface AgentIdentityInput {
  /** Stable human/agent-readable id, e.g. "research-agent-1". */
  agentId: string;
  /** The agent's own smart account. Must differ from sponsor/operator. */
  agentAddress: Address;
  /** Who pays: the policy sponsor. Must differ from the agent. */
  sponsorAddress: Address;
  /**
   * Who runs the agent (deploys/controls its runtime), when distinct
   * from the sponsor. The agent account must differ from the operator
   * too — key separation is the point of a distinct agent identity.
   */
  operatorAddress?: Address;
  /** Optional display label (<= 128 chars). */
  label?: string;
}

/**
 * A validated agent identity: an off-chain registration record (there
 * is no on-chain agent registry, and this module never claims
 * otherwise). `identityDigest` deterministically binds
 * (agentId, sponsor, agent account) for audit records.
 */
export interface AgentIdentity {
  agentId: string;
  agentAddress: Address;
  sponsorAddress: Address;
  operatorAddress: Address | null;
  label: string;
  identityDigest: Hex;
}

function assertAgentId(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > 128) {
    throw new ValidationError('agentId must be a non-empty string of at most 128 characters.', {
      details: { agentId: value },
    });
  }
  // Control characters would corrupt audit logs / terminal output.
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new ValidationError('agentId must not contain control characters.', {
      details: { agentId: value },
    });
  }
  return value.trim();
}

const sameAddress = (a: Address, b: Address): boolean =>
  a.toLowerCase() === b.toLowerCase();

/**
 * Validate distinct agent identity: the agent account is its own
 * account — never the sponsor's, never the operator's, never zero.
 * Returns the checksummed triple. Throws `ValidationError` otherwise.
 */
export function assertDistinctAgentIdentity(input: AgentIdentityInput): {
  agentAddress: Address;
  sponsorAddress: Address;
  operatorAddress: Address | null;
} {
  if (input === null || typeof input !== 'object') {
    throw new ValidationError('agent identity expects an object { agentId, agentAddress, sponsorAddress, operatorAddress? }.');
  }
  assertNoUnknownKeys(input, 'agent identity input', [
    'agentId', 'agentAddress', 'sponsorAddress', 'operatorAddress', 'label',
  ]);
  const agentAddress = assertNonZeroAddress(input.agentAddress, 'agentAddress');
  const sponsorAddress = assertNonZeroAddress(input.sponsorAddress, 'sponsorAddress');
  const operatorAddress =
    input.operatorAddress === undefined
      ? null
      : assertNonZeroAddress(input.operatorAddress, 'operatorAddress');
  if (sameAddress(agentAddress, sponsorAddress)) {
    throw new ValidationError(
      `Agent account ${agentAddress} must be distinct from the sponsor ${sponsorAddress}: ` +
        'an agent spending under its sponsor\'s own account has no separable budget, scope, or revocation. ' +
        'Give the agent its own smart account.',
      { details: { agentAddress, sponsorAddress } },
    );
  }
  if (operatorAddress !== null && sameAddress(agentAddress, operatorAddress)) {
    throw new ValidationError(
      `Agent account ${agentAddress} must be distinct from the operator ${operatorAddress}: ` +
        'the account that spends sponsored gas must not be the account that runs the agent runtime.',
      { details: { agentAddress, operatorAddress } },
    );
  }
  return { agentAddress, sponsorAddress, operatorAddress };
}

/**
 * Register an agent identity (off-chain record). When `existing` is
 * supplied, enforces one identity per `agentId` and one agent account
 * per sponsor — a second registration for the same account under the
 * same sponsor would split the audit trail for one spender.
 */
export function registerAgentIdentity(
  input: AgentIdentityInput,
  existing?: readonly AgentIdentity[],
): AgentIdentity {
  const agentId = assertAgentId(input?.agentId);
  const { agentAddress, sponsorAddress, operatorAddress } =
    assertDistinctAgentIdentity(input);
  if (
    input.label !== undefined &&
    (typeof input.label !== 'string' || input.label.length > 128)
  ) {
    throw new ValidationError('label must be a string of at most 128 characters.', {
      details: { label: input.label },
    });
  }
  for (const prior of existing ?? []) {
    if (prior.agentId === agentId) {
      throw new ValidationError(`agentId "${agentId}" is already registered.`, {
        details: { agentId },
      });
    }
    if (
      sameAddress(prior.agentAddress, agentAddress) &&
      sameAddress(prior.sponsorAddress, sponsorAddress)
    ) {
      throw new ValidationError(
        `Agent account ${agentAddress} is already registered under sponsor ${sponsorAddress} as "${prior.agentId}"; ` +
          'one spender, one identity, one audit trail.',
        { details: { agentAddress, sponsorAddress, priorAgentId: prior.agentId } },
      );
    }
  }
  const identityDigest = keccak256(
    encodeAbiParameters(
      [{ type: 'string' }, { type: 'address' }, { type: 'address' }],
      [agentId, sponsorAddress, agentAddress],
    ),
  );
  return Object.freeze({
    agentId,
    agentAddress,
    sponsorAddress,
    operatorAddress,
    label: input.label ?? '',
    identityDigest,
  });
}

/**
 * Re-validate an AgentIdentity record handed back to a consumer
 * (S2 hunt). Identities are plain objects: a tampered/renamed record
 * (agentId edited, digest forged) previously chained straight into
 * grants, dedicated policies and audit records, stating an identity
 * binding nobody registered. Recompute the digest over
 * (agentId, sponsor, agent) and refuse any mismatch — the same
 * re-validation assertGrantShape applies to grants.
 */
function assertIdentityRecord(identity: AgentIdentity, caller: string): {
  agentId: string;
  agentAddress: Address;
  sponsorAddress: Address;
  operatorAddress: Address | null;
} {
  if (identity === null || typeof identity !== 'object') {
    throw new ValidationError(`${caller} expects a registered AgentIdentity.`);
  }
  assertNoUnknownKeys(identity, `${caller} identity`, [
    'agentId', 'agentAddress', 'sponsorAddress', 'operatorAddress',
    'label', 'identityDigest',
  ]);
  const agentId = assertAgentId(identity.agentId);
  if (agentId !== identity.agentId) {
    throw new ValidationError('identity.agentId must be the trimmed registered id (no surrounding whitespace).');
  }
  if (typeof identity.label !== 'string' || identity.label.length > 128) {
    throw new ValidationError('identity.label must be a string of at most 128 characters.');
  }
  const { agentAddress, sponsorAddress, operatorAddress } = assertDistinctAgentIdentity({
    agentId,
    agentAddress: identity.agentAddress,
    sponsorAddress: identity.sponsorAddress,
    ...(identity.operatorAddress !== null && identity.operatorAddress !== undefined
      ? { operatorAddress: identity.operatorAddress }
      : {}),
  });
  if (identity.operatorAddress === undefined) {
    throw new ValidationError('identity.operatorAddress must be an address or null (registered record shape).');
  }
  const digest = assertBytes32(identity.identityDigest, 'identity.identityDigest');
  const recomputed = keccak256(
    encodeAbiParameters(
      [{ type: 'string' }, { type: 'address' }, { type: 'address' }],
      [agentId, sponsorAddress, agentAddress],
    ),
  );
  if (digest.toLowerCase() !== recomputed.toLowerCase()) {
    throw new ValidationError(
      'identity.identityDigest does not match keccak256(agentId, sponsorAddress, agentAddress): ' +
        'the identity record was altered after registration, so no grant/policy/audit record may chain to it. ' +
        'Re-register with registerAgentIdentity.',
      { details: { identityDigest: digest, recomputed } },
    );
  }
  return { agentId, agentAddress, sponsorAddress, operatorAddress };
}

// ---------------------------------------------------------------------------
// Subset-permission enforcement (agent <= sponsor envelope)
// ---------------------------------------------------------------------------

/**
 * The sponsor's permission envelope: the outer bound of what this
 * sponsor will ever let an agent do. Cap semantics mirror the
 * registry: 0 = unlimited for spend/count caps and expiry, EXCEPT
 * `maxCumulativeBudgetWei`, which must be finite — an envelope that
 * permits an uncapped cumulative agent budget is not an envelope.
 */
export interface SponsorPermissionEnvelope {
  sponsorAddress: Address;
  allowedTargets: readonly Address[];
  allowedSelectors: readonly Hex[];
  /** Finite cumulative ceiling the sponsor will grant any one agent. */
  maxCumulativeBudgetWei: bigint;
  /** Per-tx spend cap (0 = unlimited). */
  maxSpendPerTxWei: bigint;
  /** Daily spend cap (0 = unlimited). */
  dailySpendLimitWei: bigint;
  /** Daily tx cap (0 = unlimited). */
  dailyTxLimit: bigint;
  /** Lifetime tx cap (0 = unlimited). */
  txCountCap: bigint;
  /** Latest expiry the sponsor will grant (0 = no outer bound). */
  maxExpiry: bigint;
}

/** What an agent asks for. Every field must fit inside the envelope. */
export interface AgentPermissionRequest {
  target: Address;
  selector: Hex;
  /** Cumulative budget requested (the grant's maxCost). Must be > 0. */
  maxCostWei: bigint;
  maxSpendPerTxWei?: bigint;
  dailySpendLimitWei?: bigint;
  dailyTxLimit?: bigint;
  txCountCap?: bigint;
  /** Requested grant expiry, unix seconds. Must be finite (> 0). */
  expiry: bigint;
}

export interface AgentSubsetViolation {
  rule: string;
  message: string;
  /** Agent's requested value (string form), when numeric. */
  agentValue: string | null;
  /** Sponsor's bound (string form; "unlimited" for a 0 cap). */
  sponsorLimit: string | null;
}

export interface AgentSubsetCheck {
  ok: boolean;
  violations: AgentSubsetViolation[];
}

function assertSelector(value: unknown, name: string): Hex {
  const selector = assertHex(value, name);
  if (selector.length !== 10) {
    throw new ValidationError(`${name} ${selector} is not a 4-byte selector (expected 0x + 8 hex chars).`, {
      details: { [name]: selector },
    });
  }
  if (selector.toLowerCase() === '0x00000000') {
    throw new ValidationError(`${name} must not be the zero selector.`, {
      details: { [name]: selector },
    });
  }
  return selector.toLowerCase() as Hex;
}

/** 0 = unlimited cap semantics: agent must fit inside sponsor. */
function capViolation(
  rule: string,
  label: string,
  agentCap: bigint | undefined,
  sponsorCap: bigint,
): AgentSubsetViolation | null {
  if (agentCap === undefined) return null;
  // uint256 bound (bug-hunt round 2): with an unlimited (0) sponsor
  // cap, an agent cap above uint256 returned ok:true — a cap no
  // on-chain field can hold is not a subset of anything.
  assertUint256Amount(agentCap, label);
  assertUint256Amount(sponsorCap, `envelope.${label}`);
  if (sponsorCap === 0n) return null; // sponsor unlimited: any agent cap fits
  if (agentCap === 0n) {
    return {
      rule,
      message: `Agent ${label} is unlimited (0) but the sponsor envelope caps it at ${sponsorCap.toString()}; an agent permission must be a subset, never wider.`,
      agentValue: 'unlimited',
      sponsorLimit: sponsorCap.toString(),
    };
  }
  if (agentCap > sponsorCap) {
    return {
      rule,
      message: `Agent ${label} ${agentCap.toString()} exceeds the sponsor envelope cap ${sponsorCap.toString()}.`,
      agentValue: agentCap.toString(),
      sponsorLimit: sponsorCap.toString(),
    };
  }
  return null;
}

/**
 * Check (without throwing on subset failures) that an agent's
 * requested permissions are a subset of the sponsor's envelope:
 * target/selector inside the allowlists, cumulative budget inside
 * the envelope ceiling, every cap at or below the sponsor's, expiry
 * finite and no later than the envelope's outer bound. Malformed
 * input (bad addresses, negative amounts) still throws
 * `ValidationError` — that is a caller bug, not a subset verdict.
 */
export function checkAgentPermissionSubset(
  envelope: SponsorPermissionEnvelope,
  request: AgentPermissionRequest,
): AgentSubsetCheck {
  if (envelope === null || typeof envelope !== 'object') {
    throw new ValidationError('checkAgentPermissionSubset expects a sponsor envelope object.');
  }
  if (request === null || typeof request !== 'object') {
    throw new ValidationError('checkAgentPermissionSubset expects an agent permission request object.');
  }
  // Typo guards (S2 hunt): a misspelled cap key read as "no cap
  // requested" and the subset check passed wider than intended.
  assertNoUnknownKeys(envelope, 'sponsor envelope', [
    'sponsorAddress', 'allowedTargets', 'allowedSelectors',
    'maxCumulativeBudgetWei', 'maxSpendPerTxWei', 'dailySpendLimitWei',
    'dailyTxLimit', 'txCountCap', 'maxExpiry',
  ]);
  assertNoUnknownKeys(request, 'agent permission request', [
    'target', 'selector', 'maxCostWei', 'maxSpendPerTxWei',
    'dailySpendLimitWei', 'dailyTxLimit', 'txCountCap', 'expiry',
  ]);
  assertNonZeroAddress(envelope.sponsorAddress, 'envelope.sponsorAddress');
  // Every cap/budget/expiry fits uint256 (bug-hunt round 2): values
  // above it cannot exist on-chain, and accepting them let a subset
  // check pass against an envelope no contract could enforce.
  assertUint256Amount(envelope.maxCumulativeBudgetWei, 'envelope.maxCumulativeBudgetWei', { positive: true });
  for (const field of ['maxSpendPerTxWei', 'dailySpendLimitWei', 'dailyTxLimit', 'txCountCap', 'maxExpiry'] as const) {
    assertUint256Amount(envelope[field], `envelope.${field}`);
  }
  const target = assertNonZeroAddress(request.target, 'request.target');
  const selector = assertSelector(request.selector, 'request.selector');
  assertUint256Amount(request.maxCostWei, 'request.maxCostWei', { positive: true });
  assertUint256Amount(request.expiry, 'request.expiry', { positive: true });

  const violations: AgentSubsetViolation[] = [];
  // Allowlist shape/size bound (bug-hunt round 2): a non-array
  // allowlist crashed with a raw TypeError, and an unbounded one
  // was validated entry-by-entry then joined whole into the
  // violation's sponsorLimit — megabyte amplification from one
  // check. 1024 entries is far above any policy allowlist.
  for (const [field, list] of [
    ['allowedTargets', envelope.allowedTargets],
    ['allowedSelectors', envelope.allowedSelectors],
  ] as const) {
    if (!Array.isArray(list)) {
      throw new ValidationError(`envelope.${field} must be an array.`);
    }
    if (list.length > 1024) {
      throw new ValidationError(
        `envelope.${field} has ${list.length} entries, above the 1024-entry allowlist bound.`,
      );
    }
  }
  const allowedTargets = envelope.allowedTargets.map((t, i) =>
    assertNonZeroAddress(t, `envelope.allowedTargets[${i}]`),
  );
  const allowedSelectors = envelope.allowedSelectors.map((s, i) =>
    assertSelector(s, `envelope.allowedSelectors[${i}]`),
  );
  // Bounded sponsorLimit rendering: first entries + exact count,
  // never the whole list joined into a log-bound string.
  const summarizeAllowlist = (entries: readonly string[]): string =>
    entries.length === 0
      ? '(empty allowlist)'
      : entries.length <= 8
        ? entries.join(', ')
        : `${entries.slice(0, 8).join(', ')}, … (${entries.length} entries total)`;
  if (!allowedTargets.some((t) => sameAddress(t, target))) {
    violations.push({
      rule: 'target-allowlist',
      message: `Agent target ${target} is not in the sponsor envelope allowlist; a grant can only narrow, never widen.`,
      agentValue: target,
      sponsorLimit: summarizeAllowlist(allowedTargets),
    });
  }
  if (!allowedSelectors.includes(selector)) {
    violations.push({
      rule: 'selector-allowlist',
      message: `Agent selector ${selector} is not in the sponsor envelope allowlist; a grant can only narrow, never widen.`,
      agentValue: selector,
      sponsorLimit: summarizeAllowlist(allowedSelectors),
    });
  }
  if (request.maxCostWei > envelope.maxCumulativeBudgetWei) {
    violations.push({
      rule: 'cumulative-budget',
      message: `Agent cumulative budget ${request.maxCostWei.toString()} wei exceeds the sponsor envelope ceiling ${envelope.maxCumulativeBudgetWei.toString()} wei.`,
      agentValue: request.maxCostWei.toString(),
      sponsorLimit: envelope.maxCumulativeBudgetWei.toString(),
    });
  }
  for (const violation of [
    capViolation('max-spend-per-tx', 'maxSpendPerTxWei', request.maxSpendPerTxWei, envelope.maxSpendPerTxWei),
    capViolation('daily-spend-limit', 'dailySpendLimitWei', request.dailySpendLimitWei, envelope.dailySpendLimitWei),
    capViolation('daily-tx-limit', 'dailyTxLimit', request.dailyTxLimit, envelope.dailyTxLimit),
    capViolation('tx-count-cap', 'txCountCap', request.txCountCap, envelope.txCountCap),
  ]) {
    if (violation !== null) violations.push(violation);
  }
  if (envelope.maxExpiry !== 0n && request.expiry > envelope.maxExpiry) {
    violations.push({
      rule: 'expiry',
      message: `Agent expiry ${request.expiry.toString()} is later than the sponsor envelope outer bound ${envelope.maxExpiry.toString()}.`,
      agentValue: request.expiry.toString(),
      sponsorLimit: envelope.maxExpiry.toString(),
    });
  }
  return { ok: violations.length === 0, violations };
}

/** Throwing form of {@link checkAgentPermissionSubset}. */
export function assertAgentPermissionSubset(
  envelope: SponsorPermissionEnvelope,
  request: AgentPermissionRequest,
): void {
  const check = checkAgentPermissionSubset(envelope, request);
  if (!check.ok) {
    throw new ValidationError(
      `Agent permission is not a subset of the sponsor envelope: ${check.violations.map((v) => v.message).join(' ')}`,
      { details: { violations: check.violations } },
    );
  }
}

// ---------------------------------------------------------------------------
// Dedicated policy per agent
// ---------------------------------------------------------------------------

export interface DedicatedAgentPolicyArgs {
  identity: AgentIdentity;
  paymasterAddress: Address;
  /** Exactly the contracts this agent may call (deny-by-default). */
  allowedTargets: readonly Address[];
  /** Exactly the selectors this agent may call. */
  allowedSelectors: readonly Hex[];
  /** Template to start from. Default 'conservative'. */
  template?: PolicyTemplateName;
  /**
   * Cap overrides. The agent narrowing applies after merging:
   * maxSpendPerTx / perUserCap / sponsorBudget / expiry must be
   * finite and positive, requiresReservation must stay true.
   */
  caps?: Partial<PolicyTemplateCaps>;
  /**
   * Intended cumulative grant budget. When supplied, the policy must
   * be able to register it: maxSpendPerTx >= cumulative budget (the
   * on-chain registration bound) and perUserCap / sponsorBudget must
   * cover it.
   */
  cumulativeBudgetWei?: bigint;
  /** Sponsor envelope the policy caps must also fit inside. */
  envelope?: SponsorPermissionEnvelope;
}

export interface DedicatedAgentPolicyPlan {
  /** Ready for `activateSponsorshipOnce` / registry `createPolicy`. */
  policyInput: CreatePolicyInput;
  agentId: string;
  agentAddress: Address;
  sponsorAddress: Address;
  /**
   * The ONLY user to authorize under this policy. Authorizing anyone
   * else breaks the dedicated-policy-per-agent isolation (shared
   * budget, shared audit trail) this plan exists to provide.
   */
  authorizeUsers: readonly Address[];
  warnings: string[];
}

/**
 * Build the dedicated policy for one agent from the existing
 * activation templates, with agent narrowing enforced. Pure: creates
 * nothing on-chain. Feed `policyInput` to the activation flow, then
 * authorize exactly `authorizeUsers` (the agent) under it.
 */
export function buildDedicatedAgentPolicy(
  args: DedicatedAgentPolicyArgs,
): DedicatedAgentPolicyPlan {
  if (args === null || typeof args !== 'object') {
    throw new ValidationError('buildDedicatedAgentPolicy expects an args object.');
  }
  assertNoUnknownKeys(args, 'buildDedicatedAgentPolicy args', [
    'identity', 'paymasterAddress', 'allowedTargets', 'allowedSelectors',
    'template', 'caps', 'cumulativeBudgetWei', 'envelope',
  ]);
  const identity = args.identity;
  const { agentAddress, sponsorAddress } = assertIdentityRecord(
    identity,
    'buildDedicatedAgentPolicy',
  );
  const paymasterAddress = assertNonZeroAddress(args.paymasterAddress, 'paymasterAddress');
  if (!Array.isArray(args.allowedTargets) || args.allowedTargets.length === 0) {
    throw new ValidationError('allowedTargets must name at least one target; an empty allowlist sponsors nothing.');
  }
  if (!Array.isArray(args.allowedSelectors) || args.allowedSelectors.length === 0) {
    throw new ValidationError('allowedSelectors must name at least one selector; an empty allowlist sponsors nothing.');
  }
  for (const [i, target] of args.allowedTargets.entries()) {
    const checked = assertNonZeroAddress(target, `allowedTargets[${i}]`);
    for (const [label, protectedAddress] of [
      ['the agent account', agentAddress],
      ['the sponsor', sponsorAddress],
      ['the paymaster', paymasterAddress],
      ['the EntryPoint', ENTRYPOINT_V07_ADDRESS],
    ] as const) {
      if (sameAddress(checked, protectedAddress)) {
        throw new ValidationError(
          `allowedTargets[${i}] ${checked} is ${label}; sponsored agent calls must never target the sponsorship machinery or the agent/sponsor accounts themselves.`,
          { details: { target: checked } },
        );
      }
    }
  }
  const policyInput = buildPolicyFromTemplate(args.template ?? 'conservative', {
    sponsor: sponsorAddress,
    paymaster: paymasterAddress,
    allowedTargets: args.allowedTargets,
    allowedSelectors: args.allowedSelectors,
    overrides: { ...(args.caps ?? {}), requiresReservation: true },
  });
  if (args.caps?.requiresReservation === false) {
    throw new ValidationError(
      'A dedicated agent policy must keep requiresReservation: true — without mandatory pre-reservation, concurrent agent operations race the cumulative budget instead of reserving worst-case cost.',
    );
  }
  // Agent narrowing: finite caps, finite expiry. 0 = unlimited is a
  // registry convention an autonomous agent must never hold.
  for (const field of ['maxSpendPerTx', 'perUserCap', 'sponsorBudget', 'expiry'] as const) {
    if (policyInput[field] === 0n) {
      throw new ValidationError(
        `Dedicated agent policy ${field} must be finite and positive (got 0 = unlimited/never-expires). Set an explicit cap via caps.${field}.`,
        { details: { field } },
      );
    }
  }
  const warnings: string[] = [];
  if (args.cumulativeBudgetWei !== undefined) {
    const cumulative = assertPositiveBigint(args.cumulativeBudgetWei, 'cumulativeBudgetWei');
    if (policyInput.maxSpendPerTx < cumulative) {
      throw new ValidationError(
        `Policy maxSpendPerTx ${policyInput.maxSpendPerTx.toString()} wei is below the cumulative agent budget ${cumulative.toString()} wei: ` +
          'ScopedAuthorization registration bounds the cumulative grant maxCost by the per-tx cap (MaxCostExceedsPolicy), so this grant could never register. ' +
          'Raise maxSpendPerTx to at least the cumulative budget.',
        { details: { maxSpendPerTx: policyInput.maxSpendPerTx.toString(), cumulativeBudgetWei: cumulative.toString() } },
      );
    }
    if (policyInput.perUserCap < cumulative) {
      throw new ValidationError(
        `Policy perUserCap ${policyInput.perUserCap.toString()} wei is below the cumulative agent budget ${cumulative.toString()} wei; the per-user cap would strand part of the grant.`,
      );
    }
    if (policyInput.sponsorBudget < cumulative) {
      throw new ValidationError(
        `Policy sponsorBudget ${policyInput.sponsorBudget.toString()} wei is below the cumulative agent budget ${cumulative.toString()} wei; the global budget would strand part of the grant.`,
      );
    }
  }
  if (policyInput.sponsorBudget > policyInput.perUserCap) {
    warnings.push(
      'sponsorBudget exceeds perUserCap: under a dedicated single-agent policy the excess can never be spent by this agent (perUserCap binds first). Harmless, but usually a sign the caps were copied from a shared policy.',
    );
  }
  if (args.envelope !== undefined) {
    if (!sameAddress(assertNonZeroAddress(args.envelope.sponsorAddress, 'envelope.sponsorAddress'), sponsorAddress)) {
      throw new ValidationError('envelope.sponsorAddress does not match the identity sponsor; subset checks against another sponsor\'s envelope are meaningless.');
    }
    // Every allowlisted pair the policy would permit must fit the
    // envelope; check the policy caps as the agent's request.
    for (const target of policyInput.allowedTargets) {
      for (const selector of policyInput.allowedSelectors) {
        assertAgentPermissionSubset(args.envelope, {
          target,
          selector,
          maxCostWei: args.cumulativeBudgetWei ?? policyInput.perUserCap,
          maxSpendPerTxWei: policyInput.maxSpendPerTx,
          dailySpendLimitWei: policyInput.dailySpendLimit,
          dailyTxLimit: policyInput.dailyTxLimit,
          txCountCap: policyInput.txCountCap,
          expiry: policyInput.expiry,
        });
      }
    }
  }
  return {
    policyInput,
    agentId: identity.agentId,
    agentAddress,
    sponsorAddress,
    authorizeUsers: Object.freeze([agentAddress]),
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Sponsor -> agent scoped grant builder
// ---------------------------------------------------------------------------

export interface BuildAgentScopedGrantArgs {
  identity: AgentIdentity;
  policyId: Hex;
  /** ScopedAuthorization deployment the grant registers with (domain). */
  scopedAuthorizationAddress: Address;
  paymasterAddress: Address;
  /** Default: canonical EntryPoint v0.7. */
  entryPointAddress?: Address;
  /** Default: Pharos Atlantic (688689). Bound via the EIP-712 domain. */
  chainId?: number;
  target: Address;
  selector: Hex;
  /** Cumulative budget ceiling in wei. Must be finite and > 0. */
  maxCostWei: bigint;
  /** Single-use sponsor nonce. Caller tracks used nonces; never reuse. */
  nonce: bigint;
  /** Unix seconds, finite and in the future. */
  expiry: bigint;
  /** Evaluation time for the expiry check. Default: wall clock. */
  nowSeconds?: bigint;
  /** Sponsor envelope; the grant must be a subset of it. */
  envelope?: SponsorPermissionEnvelope;
  /**
   * The dedicated policy as read on-chain. When supplied, binding is
   * verified against it (sponsor, paymaster, allowlists, maxCost
   * registration bound, expiry) so a mismatched grant fails here,
   * not at registration.
   */
  policy?: Policy;
}

export interface AgentScopedGrant {
  agentId: string;
  identityDigest: Hex;
  domain: AgentScopedGrantDomain;
  /** The exact struct the sponsor signs. */
  message: AgentScopedGrantMessage;
  /** Ready for a wallet's `signTypedData` (sponsor signs; SDK never does). */
  typedData: {
    domain: AgentScopedGrantDomain;
    types: typeof AGENT_SCOPED_GRANT_TYPES;
    primaryType: 'ScopedSponsorship';
    message: AgentScopedGrantMessage;
  };
  /** EIP-712 digest of the typed data (deterministic; for audit). */
  digest: Hex;
  /**
   * Registration call descriptor for the caller's wallet. Anyone may
   * relay it once the sponsor has signed; until it lands, the grant
   * authorizes nothing.
   */
  registration: {
    contractAddress: Address;
    functionName: 'registerAuthorization';
    /** Pass `[message, sponsorSignature]` — the signature is the sponsor's to produce. */
    requiresSignatureFrom: Address;
    note: string;
  };
}

function assertChainId(value: number | undefined): number {
  const chainId = value === undefined ? PHAROS_ATLANTIC_CHAIN_ID : value;
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new ValidationError(`chainId must be a positive integer, got: ${typeof value === 'number' ? String(value) : typeof value}.`, {
      details: { chainId: value },
    });
  }
  return chainId;
}

function assertUint256(value: bigint, name: string): bigint {
  assertNonNegativeBigint(value, name);
  if (value > MAX_UINT256) {
    throw new ValidationError(`${name} exceeds uint256, got: ${value.toString()}.`, {
      details: { [name]: value.toString() },
    });
  }
  return value;
}

/**
 * Re-validate a grant object handed back to a view/plan/audit helper.
 * Grants are plain objects: a caller (or a JSON round-trip, or a
 * tampered record) can present negative caps, a zero agent, an
 * out-of-uint256 expiry, or a message that no longer matches its
 * EIP-712 digest. Deriving a budget view or a revocation descriptor
 * from such an object would state bounds the sponsor never signed,
 * so every consumer re-checks the exact invariants
 * `buildAgentScopedGrant` enforced — including recomputing the
 * digest over (domain, message) and refusing a mismatch.
 */
function assertGrantShape(grant: AgentScopedGrant, caller: string): void {
  if (
    grant === null || typeof grant !== 'object' ||
    grant.message === null || typeof grant.message !== 'object' ||
    grant.domain === null || typeof grant.domain !== 'object'
  ) {
    throw new ValidationError(`${caller} expects a grant built by buildAgentScopedGrant.`);
  }
  assertAgentId(grant.agentId);
  assertBytes32(grant.identityDigest, 'grant.identityDigest');
  assertBytes32(grant.digest, 'grant.digest');
  if (
    grant.domain.name !== AGENT_SCOPED_GRANT_DOMAIN_NAME ||
    grant.domain.version !== AGENT_SCOPED_GRANT_DOMAIN_VERSION
  ) {
    throw new ValidationError(
      `grant domain must be ("${AGENT_SCOPED_GRANT_DOMAIN_NAME}", "${AGENT_SCOPED_GRANT_DOMAIN_VERSION}"), ` +
        `got ("${String(grant.domain.name)}", "${String(grant.domain.version)}").`,
    );
  }
  assertChainId(grant.domain.chainId);
  const verifyingContract = assertNonZeroAddress(
    grant.domain.verifyingContract, 'grant.domain.verifyingContract',
  );
  const m = grant.message;
  const sponsor = assertNonZeroAddress(m.sponsor, 'grant.message.sponsor');
  const user = assertNonZeroAddress(m.user, 'grant.message.user');
  if (sameAddress(sponsor, user)) {
    throw new ValidationError('grant.message.user (agent) must be distinct from grant.message.sponsor.');
  }
  const policyId = assertBytes32(m.policyId, 'grant.message.policyId');
  if (/^0x0+$/.test(policyId)) {
    throw new ValidationError('grant.message.policyId must not be zero.');
  }
  const target = assertNonZeroAddress(m.target, 'grant.message.target');
  assertSelector(m.selector, 'grant.message.selector');
  const entryPoint = assertNonZeroAddress(m.entryPoint, 'grant.message.entryPoint');
  const paymaster = assertNonZeroAddress(m.paymaster, 'grant.message.paymaster');
  for (const [label, protectedAddress] of [
    ['the agent account', user],
    ['the sponsor', sponsor],
    ['the paymaster', paymaster],
    ['the EntryPoint', entryPoint],
    ['the ScopedAuthorization contract', verifyingContract],
  ] as const) {
    if (sameAddress(target, protectedAddress)) {
      throw new ValidationError(
        `Grant target ${target} is ${label}; an agent grant must name an application contract.`,
      );
    }
  }
  assertUint256(assertPositiveBigint(m.maxCost, 'grant.message.maxCost'), 'grant.message.maxCost');
  assertUint256(m.nonce, 'grant.message.nonce');
  assertUint256(assertPositiveBigint(m.expiry, 'grant.message.expiry'), 'grant.message.expiry');
  // Identity binding (S2 hunt): identityDigest must be the digest of
  // THIS grant's (agentId, sponsor, user), not any bytes32 — else a
  // relabelled grant chains one agent's audit identity to another
  // agent's signed bounds.
  const identityRecomputed = keccak256(
    encodeAbiParameters(
      [{ type: 'string' }, { type: 'address' }, { type: 'address' }],
      [assertAgentId(grant.agentId), sponsor, user],
    ),
  );
  if (grant.identityDigest.toLowerCase() !== identityRecomputed.toLowerCase()) {
    throw new ValidationError(
      'grant.identityDigest does not match keccak256(agentId, sponsor, user): the grant record was relabelled after it was built.',
      { details: { identityDigest: grant.identityDigest, recomputed: identityRecomputed } },
    );
  }
  const recomputed = hashTypedData({
    domain: grant.domain,
    types: AGENT_SCOPED_GRANT_TYPES,
    primaryType: 'ScopedSponsorship',
    message: m,
  });
  if (recomputed.toLowerCase() !== grant.digest.toLowerCase()) {
    throw new ValidationError(
      'grant.digest does not match the EIP-712 digest of grant.domain + grant.message: ' +
        'the grant record was altered after it was built, so no bound derived from it can be trusted. ' +
        'Rebuild the grant with buildAgentScopedGrant.',
      { details: { digest: grant.digest, recomputed } },
    );
  }
  // typedData/registration consistency (deep hunt): consumers sign
  // grant.typedData directly, so a tampered typedData.message that
  // disagrees with the digest-checked grant.message must refuse.
  // The `types` definition and the exact key sets are part of what
  // is signed (A-Z round 2): swapping two same-typed fields in
  // typedData.types (or adding a domain `salt`) leaves every
  // message/domain field above unchanged yet makes the wallet sign
  // a different EIP-712 digest than grant.digest — signing
  // confusion. Only the exact canonical types/key sets pass.
  const td = grant.typedData as AgentScopedGrant['typedData'] | undefined;
  const reg = grant.registration as AgentScopedGrant['registration'] | undefined;
  const exactKeys = (value: unknown, keys: readonly string[]): boolean =>
    value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
  const domainKeys = ['name', 'version', 'chainId', 'verifyingContract'] as const;
  const messageKeys = [
    'sponsor', 'user', 'policyId', 'target', 'selector',
    'maxCost', 'nonce', 'expiry', 'entryPoint', 'paymaster',
  ] as const;
  const tdTypes = (td as { types?: unknown } | undefined)?.types;
  const typesExact =
    exactKeys(tdTypes, ['ScopedSponsorship']) &&
    Array.isArray((tdTypes as { ScopedSponsorship?: unknown }).ScopedSponsorship) &&
    ((tdTypes as { ScopedSponsorship: unknown[] }).ScopedSponsorship).length ===
      AGENT_SCOPED_GRANT_TYPES.ScopedSponsorship.length &&
    ((tdTypes as { ScopedSponsorship: unknown[] }).ScopedSponsorship).every(
      (field, i) => {
        const canonical = AGENT_SCOPED_GRANT_TYPES.ScopedSponsorship[i]!;
        return (
          exactKeys(field, ['name', 'type']) &&
          (field as { name?: unknown }).name === canonical.name &&
          (field as { type?: unknown }).type === canonical.type
        );
      },
    );
  if (
    td === null || typeof td !== 'object' ||
    !exactKeys(grant.domain, domainKeys) ||
    !exactKeys(m, messageKeys) ||
    !exactKeys(td, ['domain', 'types', 'primaryType', 'message']) ||
    !exactKeys(td.domain, domainKeys) ||
    !exactKeys(td.message, messageKeys) ||
    !typesExact ||
    td.primaryType !== 'ScopedSponsorship' ||
    td.domain?.name !== grant.domain.name ||
    td.domain?.version !== grant.domain.version ||
    td.domain?.chainId !== grant.domain.chainId ||
    typeof td.domain?.verifyingContract !== 'string' ||
    !sameAddress(td.domain.verifyingContract, verifyingContract) ||
    typeof td.message?.sponsor !== 'string' || !sameAddress(td.message.sponsor, sponsor) ||
    typeof td.message?.user !== 'string' || !sameAddress(td.message.user, user) ||
    typeof td.message?.policyId !== 'string' ||
    td.message.policyId.toLowerCase() !== policyId.toLowerCase() ||
    typeof td.message?.target !== 'string' || !sameAddress(td.message.target, target) ||
    typeof td.message?.selector !== 'string' ||
    td.message.selector.toLowerCase() !== m.selector.toLowerCase() ||
    td.message?.maxCost !== m.maxCost ||
    td.message?.nonce !== m.nonce ||
    td.message?.expiry !== m.expiry ||
    typeof td.message?.entryPoint !== 'string' ||
    !sameAddress(td.message.entryPoint, entryPoint) ||
    typeof td.message?.paymaster !== 'string' ||
    !sameAddress(td.message.paymaster, paymaster) ||
    reg === null || typeof reg !== 'object' ||
    reg.functionName !== 'registerAuthorization' ||
    typeof reg.contractAddress !== 'string' ||
    !sameAddress(reg.contractAddress, verifyingContract) ||
    typeof reg.requiresSignatureFrom !== 'string' ||
    !sameAddress(reg.requiresSignatureFrom, sponsor)
  ) {
    throw new ValidationError(
      'grant.typedData/registration do not match grant.domain + grant.message: ' +
        'the signable payload was altered after it was built. Rebuild the grant with buildAgentScopedGrant.',
    );
  }
}

function assertOptionalBoolean(value: boolean | undefined, name: string): boolean | undefined {
  if (value !== undefined && typeof value !== 'boolean') {
    throw new ValidationError(`${name} must be a boolean when supplied, got ${typeof value}.`);
  }
  return value;
}

/**
 * Build a sponsor -> agent scoped grant: the exact EIP-712 payload
 * binding chain (domain), EntryPoint, paymaster, policy, target,
 * selector, expiry, nonce, and cumulative maxCost to this agent.
 * Enforces distinct identity, finite budget/expiry, subset-of-envelope
 * and (when the policy is supplied) subset-of-policy with the exact
 * on-chain registration bounds. Pure: signs nothing, sends nothing.
 */
export function buildAgentScopedGrant(args: BuildAgentScopedGrantArgs): AgentScopedGrant {
  if (args === null || typeof args !== 'object') {
    throw new ValidationError('buildAgentScopedGrant expects an args object.');
  }
  assertNoUnknownKeys(args, 'buildAgentScopedGrant args', [
    'identity', 'policyId', 'scopedAuthorizationAddress',
    'paymasterAddress', 'entryPointAddress', 'chainId', 'target',
    'selector', 'maxCostWei', 'nonce', 'expiry', 'nowSeconds',
    'envelope', 'policy',
  ]);
  const identity = args.identity;
  const { agentAddress, sponsorAddress } = assertIdentityRecord(
    identity,
    'buildAgentScopedGrant',
  );
  const policyId = assertBytes32(args.policyId, 'policyId');
  if (/^0x0+$/.test(policyId)) {
    throw new ValidationError('policyId must not be zero; the registry assigns real policy IDs at creation.');
  }
  const scopedAuthorizationAddress = assertNonZeroAddress(
    args.scopedAuthorizationAddress,
    'scopedAuthorizationAddress',
  );
  const paymasterAddress = assertNonZeroAddress(args.paymasterAddress, 'paymasterAddress');
  const entryPointAddress = assertNonZeroAddress(
    args.entryPointAddress === undefined ? ENTRYPOINT_V07_ADDRESS : args.entryPointAddress,
    'entryPointAddress',
  );
  const chainId = assertChainId(args.chainId);
  const target = assertNonZeroAddress(args.target, 'target');
  const selector = assertSelector(args.selector, 'selector');
  for (const [label, protectedAddress] of [
    ['the agent account', agentAddress],
    ['the sponsor', sponsorAddress],
    ['the paymaster', paymasterAddress],
    ['the EntryPoint', entryPointAddress],
    ['the ScopedAuthorization contract', scopedAuthorizationAddress],
  ] as const) {
    if (sameAddress(target, protectedAddress)) {
      throw new ValidationError(
        `Grant target ${target} is ${label}; an agent grant must name an application contract, never the sponsorship machinery or the agent/sponsor accounts.`,
        { details: { target } },
      );
    }
  }
  const maxCost = assertUint256(assertPositiveBigint(args.maxCostWei, 'maxCostWei'), 'maxCostWei');
  const nonce = assertUint256(args.nonce, 'nonce');
  const expiry = assertUint256(assertPositiveBigint(args.expiry, 'expiry'), 'expiry');
  const nowSeconds =
    args.nowSeconds === undefined
      ? BigInt(Math.floor(Date.now() / 1000))
      : assertNonNegativeBigint(args.nowSeconds, 'nowSeconds');
  if (expiry <= nowSeconds) {
    throw new ValidationError(
      `Grant expiry ${expiry.toString()} must be in the future (now ${nowSeconds.toString()}); registration reverts ExpiredGrant otherwise.`,
      { details: { expiry: expiry.toString(), nowSeconds: nowSeconds.toString() } },
    );
  }
  if (args.envelope !== undefined) {
    if (!sameAddress(assertNonZeroAddress(args.envelope.sponsorAddress, 'envelope.sponsorAddress'), sponsorAddress)) {
      throw new ValidationError('envelope.sponsorAddress does not match the identity sponsor.');
    }
    assertAgentPermissionSubset(args.envelope, {
      target,
      selector,
      maxCostWei: maxCost,
      expiry,
    });
  }
  if (args.policy !== undefined) {
    const policy = args.policy;
    if (!sameAddress(assertNonZeroAddress(policy.sponsor, 'policy.sponsor'), sponsorAddress)) {
      throw new ValidationError(
        `Binding mismatch: policy sponsor ${policy.sponsor} != grant sponsor ${sponsorAddress} (registration reverts SponsorMismatch).`,
        { details: { field: 'sponsor', expected: sponsorAddress, actual: policy.sponsor } },
      );
    }
    if (!sameAddress(assertNonZeroAddress(policy.paymaster, 'policy.paymaster'), paymasterAddress)) {
      throw new ValidationError(
        `Binding mismatch: policy paymaster ${policy.paymaster} != grant paymaster ${paymasterAddress} (registration reverts PaymasterMismatch).`,
        { details: { field: 'paymaster', expected: paymasterAddress, actual: policy.paymaster } },
      );
    }
    if (assertBytes32(policy.policyId, 'policy.policyId').toLowerCase() !== policyId.toLowerCase()) {
      throw new ValidationError(
        `Binding mismatch: supplied policy ${policy.policyId} != grant policyId ${policyId}.`,
        { details: { field: 'policyId', expected: policyId, actual: policy.policyId } },
      );
    }
    if (!policy.allowedTargets.some((t) => sameAddress(t, target))) {
      throw new ValidationError(
        `Grant target ${target} is outside the policy allowlist (registration reverts ScopeOutsidePolicy); a grant narrows a policy, never widens it.`,
        { details: { field: 'target', target } },
      );
    }
    if (!policy.allowedSelectors.some((s) => s.toLowerCase() === selector)) {
      throw new ValidationError(
        `Grant selector ${selector} is outside the policy allowlist (registration reverts ScopeOutsidePolicy); a grant narrows a policy, never widens it.`,
        { details: { field: 'selector', selector } },
      );
    }
    if (policy.maxSpendPerTx === 0n) {
      throw new ValidationError(
        'Policy maxSpendPerTx is 0 (unlimited): a capped agent grant cannot register under it (registration bounds maxCost by maxSpendPerTx, so any positive maxCost reverts MaxCostExceedsPolicy). ' +
          'Use a dedicated agent policy with a finite maxSpendPerTx >= the cumulative budget.',
        { details: { field: 'maxSpendPerTx' } },
      );
    }
    if (maxCost > policy.maxSpendPerTx) {
      throw new ValidationError(
        `Grant cumulative maxCost ${maxCost.toString()} wei exceeds policy maxSpendPerTx ${policy.maxSpendPerTx.toString()} wei (registration reverts MaxCostExceedsPolicy).`,
        { details: { field: 'maxCost', maxCost: maxCost.toString(), maxSpendPerTx: policy.maxSpendPerTx.toString() } },
      );
    }
    if (policy.expiry !== 0n && expiry > policy.expiry) {
      throw new ValidationError(
        `Grant expiry ${expiry.toString()} outlives the policy expiry ${policy.expiry.toString()}; the policy dies first and the grant with it. Shorten the grant.`,
        { details: { field: 'expiry', expiry: expiry.toString(), policyExpiry: policy.expiry.toString() } },
      );
    }
  }
  const domain: AgentScopedGrantDomain = {
    name: AGENT_SCOPED_GRANT_DOMAIN_NAME,
    version: AGENT_SCOPED_GRANT_DOMAIN_VERSION,
    chainId,
    verifyingContract: scopedAuthorizationAddress,
  };
  const message: AgentScopedGrantMessage = {
    sponsor: sponsorAddress,
    user: agentAddress,
    policyId,
    target,
    selector,
    maxCost,
    nonce,
    expiry,
    entryPoint: entryPointAddress,
    paymaster: paymasterAddress,
  };
  const digest = hashTypedData({
    domain,
    types: AGENT_SCOPED_GRANT_TYPES,
    primaryType: 'ScopedSponsorship',
    message,
  });
  // Frozen (deep hunt): message and typedData.message shared one
  // mutable object, so a post-build edit rewrote the signable
  // bounds while the digest stayed stale.
  Object.freeze(domain);
  Object.freeze(message);
  return Object.freeze({
    agentId: identity.agentId,
    identityDigest: identity.identityDigest,
    domain,
    message,
    typedData: Object.freeze({
      domain,
      types: AGENT_SCOPED_GRANT_TYPES,
      primaryType: 'ScopedSponsorship' as const,
      message,
    }),
    digest,
    registration: Object.freeze({
      contractAddress: scopedAuthorizationAddress,
      functionName: 'registerAuthorization',
      requiresSignatureFrom: sponsorAddress,
      note:
        'Sponsor signs typedData, then anyone may relay registerAuthorization(message, signature). ' +
        'The grant authorizes nothing until that transaction lands; the (sponsor, nonce) pair is consumed at registration and can never register twice.',
    }),
  });
}

// ---------------------------------------------------------------------------
// Binding verification
// ---------------------------------------------------------------------------

export interface AgentGrantBindingExpectation {
  chainId?: number;
  scopedAuthorizationAddress?: Address;
  entryPointAddress?: Address;
  paymasterAddress?: Address;
  policyId?: Hex;
  sponsorAddress?: Address;
  agentAddress?: Address;
  target?: Address;
  selector?: Hex;
  nonce?: bigint;
  expiry?: bigint;
  maxCostWei?: bigint;
}

export interface AgentGrantBindingMismatch {
  field: string;
  expected: string;
  actual: string;
}

export interface AgentGrantBindingCheck {
  ok: boolean;
  mismatches: AgentGrantBindingMismatch[];
}

/**
 * Verify a built grant still binds exactly what the caller expects
 * (chain/domain, deployment, EntryPoint, paymaster, policy, sponsor,
 * agent, target, selector, nonce, expiry, maxCost). Use before
 * signing and before submitting an operation: a grant replayed
 * against another chain/deployment/policy is a different grant, and
 * this check names every field that drifted instead of failing mute.
 */
export function verifyAgentGrantBinding(
  grant: AgentScopedGrant,
  expected: AgentGrantBindingExpectation,
): AgentGrantBindingCheck {
  assertGrantShape(grant, 'verifyAgentGrantBinding');
  if (expected === null || typeof expected !== 'object') {
    throw new ValidationError('verifyAgentGrantBinding expects an expectation object.');
  }
  assertNoUnknownKeys(expected, 'verifyAgentGrantBinding expectation', [
    'chainId', 'scopedAuthorizationAddress', 'entryPointAddress',
    'paymasterAddress', 'policyId', 'sponsorAddress', 'agentAddress',
    'target', 'selector', 'nonce', 'expiry', 'maxCostWei',
  ]);
  const mismatches: AgentGrantBindingMismatch[] = [];
  const checkAddress = (field: string, actual: Address, want: Address | undefined): void => {
    if (want !== undefined && !sameAddress(actual, assertNonZeroAddress(want, `expected.${field}`))) {
      mismatches.push({ field, expected: want, actual });
    }
  };
  const checkBigint = (field: string, actual: bigint, want: bigint | undefined): void => {
    if (want !== undefined && actual !== assertNonNegativeBigint(want, `expected.${field}`)) {
      mismatches.push({ field, expected: want.toString(), actual: actual.toString() });
    }
  };
  if (expected.chainId !== undefined && grant.domain.chainId !== assertChainId(expected.chainId)) {
    mismatches.push({
      field: 'chainId',
      expected: String(expected.chainId),
      actual: String(grant.domain.chainId),
    });
  }
  checkAddress('scopedAuthorizationAddress', grant.domain.verifyingContract, expected.scopedAuthorizationAddress);
  checkAddress('entryPoint', grant.message.entryPoint, expected.entryPointAddress);
  checkAddress('paymaster', grant.message.paymaster, expected.paymasterAddress);
  checkAddress('sponsor', grant.message.sponsor, expected.sponsorAddress);
  checkAddress('agent', grant.message.user, expected.agentAddress);
  checkAddress('target', grant.message.target, expected.target);
  if (
    expected.policyId !== undefined &&
    grant.message.policyId.toLowerCase() !== assertBytes32(expected.policyId, 'expected.policyId').toLowerCase()
  ) {
    mismatches.push({ field: 'policyId', expected: expected.policyId, actual: grant.message.policyId });
  }
  if (
    expected.selector !== undefined &&
    grant.message.selector.toLowerCase() !== assertSelector(expected.selector, 'expected.selector')
  ) {
    mismatches.push({ field: 'selector', expected: expected.selector, actual: grant.message.selector });
  }
  checkBigint('nonce', grant.message.nonce, expected.nonce);
  checkBigint('expiry', grant.message.expiry, expected.expiry);
  checkBigint('maxCost', grant.message.maxCost, expected.maxCostWei);
  return { ok: mismatches.length === 0, mismatches };
}

/** Throwing form of {@link verifyAgentGrantBinding}. */
export function assertAgentGrantBinding(
  grant: AgentScopedGrant,
  expected: AgentGrantBindingExpectation,
): void {
  const check = verifyAgentGrantBinding(grant, expected);
  if (!check.ok) {
    throw new ValidationError(
      `Agent grant binding mismatch: ${check.mismatches.map((m) => `${m.field} expected ${m.expected}, grant binds ${m.actual}`).join('; ')}. ` +
        'Do not sign or submit against a grant bound to something else.',
      { details: { mismatches: check.mismatches } },
    );
  }
}

// ---------------------------------------------------------------------------
// Budget / permission view model
// ---------------------------------------------------------------------------

export type AgentGrantStatus =
  | 'active'
  | 'expired'
  | 'revoked'
  | 'exhausted'
  | 'not-registered';

export interface AgentBudgetViewArgs {
  grant: AgentScopedGrant;
  /** Evaluation time, unix seconds. Required: no hidden wall clock in a view model. */
  nowSeconds: bigint;
  /**
   * Agent's TOTAL settled spend under the policy (registry
   * user-spent ledger, all authorization sources). The grant's
   * remaining allowance is maxCost - this, floored at 0.
   */
  userSpentWei: bigint;
  /** Worst-case cost held by live pre-reservations for this agent. Default 0. */
  reservedWei?: bigint;
  /** Whether a grant record exists on-chain. Default true. */
  registered?: boolean;
  /** Whether the registered grant is revoked. Default false. */
  revoked?: boolean;
  /** Dedicated policy as read on-chain, for per-tx/per-user/budget bounds. */
  policy?: Policy;
  /** Total settled spend under the policy, all users (for sponsorBudget). */
  policySpentWei?: bigint;
  /** Remaining daily spend allowance, when read (inspector quota). */
  dailySpendRemainingWei?: bigint;
}

export interface AgentBudgetView {
  agentId: string;
  agentAddress: Address;
  sponsorAddress: Address;
  policyId: Hex;
  status: AgentGrantStatus;
  permission: {
    target: Address;
    selector: Hex;
    expiry: bigint;
    /** expiry - now; negative once expired. */
    secondsUntilExpiry: bigint;
    nonce: bigint;
  };
  budget: {
    /** Cumulative ceiling (grant maxCost). */
    cumulativeCapWei: bigint;
    /** Total settled spend counted against the ceiling. */
    cumulativeSpentWei: bigint;
    /** max(0, cap - spent): what the grant still allows, before reservations. */
    cumulativeRemainingWei: bigint;
    /** Worst-case cost held by live pre-reservations. */
    reservedWei: bigint;
    /** max(0, remaining - reserved): headroom for a NEW operation. */
    availableAfterReservationsWei: bigint;
    /**
     * Largest worst-case cost a new operation may declare right now:
     * the min of every known bound (grant headroom, policy per-tx /
     * per-user / sponsor-budget / daily remaining). 0 unless active.
     * Unknown bounds (policy not supplied) are excluded, never
     * invented — see `unknownBounds`.
     */
    effectiveMaxNextOperationWei: bigint;
    unknownBounds: string[];
  };
  concurrency: {
    /**
     * Policy requiresReservation when known; null = policy not
     * supplied, so the race posture is unknown, not safe.
     */
    reservationRequired: boolean | null;
    note: string;
  };
  /** Structured explanation when the grant cannot sponsor (else null). */
  explanation: QuotaExplanation | null;
  warnings: string[];
}

/**
 * Derive the budget/permission view model for an agent grant from
 * caller-supplied reads (inspector quota / registry ledgers). Pure
 * arithmetic over supplied values: unknown bounds stay unknown.
 */
export function buildAgentBudgetView(args: AgentBudgetViewArgs): AgentBudgetView {
  if (args === null || typeof args !== 'object') {
    throw new ValidationError('buildAgentBudgetView expects an args object.');
  }
  assertNoUnknownKeys(args, 'buildAgentBudgetView args', [
    'grant', 'nowSeconds', 'userSpentWei', 'reservedWei', 'registered',
    'revoked', 'policy', 'policySpentWei', 'dailySpendRemainingWei',
  ]);
  const grant = args.grant;
  assertGrantShape(grant, 'buildAgentBudgetView');
  const nowSeconds = assertNonNegativeBigint(args.nowSeconds, 'nowSeconds');
  const userSpentWei = assertNonNegativeBigint(args.userSpentWei, 'userSpentWei');
  const reservedWei =
    args.reservedWei === undefined
      ? 0n
      : assertNonNegativeBigint(args.reservedWei, 'reservedWei');
  const { message } = grant;
  // A truthy non-boolean ("false", 1) must not silently read as a
  // live, unrevoked grant: registration state is safety input.
  const registered = assertOptionalBoolean(args.registered, 'registered') ?? true;
  const revoked = assertOptionalBoolean(args.revoked, 'revoked') ?? false;
  const expired = nowSeconds > message.expiry;
  const cumulativeRemainingWei =
    message.maxCost > userSpentWei ? message.maxCost - userSpentWei : 0n;
  const availableAfterReservationsWei =
    cumulativeRemainingWei > reservedWei ? cumulativeRemainingWei - reservedWei : 0n;

  const status: AgentGrantStatus = !registered
    ? 'not-registered'
    : revoked
      ? 'revoked'
      : expired
        ? 'expired'
        : cumulativeRemainingWei === 0n
          ? 'exhausted'
          : 'active';

  const unknownBounds: string[] = [];
  const bounds: bigint[] = [availableAfterReservationsWei];
  const policyWarnings: string[] = [];
  // Validate policySpentWei whenever supplied, even if the budget
  // turns out unlimited: malformed evidence is never silently ignored.
  const policySpentWei =
    args.policySpentWei === undefined
      ? undefined
      : assertNonNegativeBigint(args.policySpentWei, 'policySpentWei');
  if (args.policy === undefined) {
    unknownBounds.push('policy per-tx cap', 'policy per-user cap', 'sponsor budget');
  } else {
    const policy = args.policy;
    if (policy === null || typeof policy !== 'object') {
      throw new ValidationError('policy must be a Policy object when supplied.');
    }
    // The policy must be THE policy the grant binds. Bounds read from
    // a different policy (wrong id/sponsor/paymaster) would state a
    // next-operation ceiling the sponsor never authorized.
    if (assertBytes32(policy.policyId, 'policy.policyId').toLowerCase() !== message.policyId.toLowerCase()) {
      throw new ValidationError(
        `policy.policyId ${policy.policyId} does not match grant policyId ${message.policyId}; refusing to derive bounds from a different policy.`,
      );
    }
    if (!sameAddress(assertNonZeroAddress(policy.sponsor, 'policy.sponsor'), message.sponsor)) {
      throw new ValidationError('policy.sponsor does not match the grant sponsor; refusing mismatched policy bounds.');
    }
    if (!sameAddress(assertNonZeroAddress(policy.paymaster, 'policy.paymaster'), message.paymaster)) {
      throw new ValidationError('policy.paymaster does not match the grant paymaster; refusing mismatched policy bounds.');
    }
    // A negative or non-bigint cap is malformed evidence, NOT
    // "unlimited": treating it as 0/unlimited would drop the bound
    // and overstate the effective next-operation ceiling.
    const maxSpendPerTx = assertUint256(policy.maxSpendPerTx, 'policy.maxSpendPerTx');
    const perUserCap = assertUint256(policy.perUserCap, 'policy.perUserCap');
    const sponsorBudget = assertUint256(policy.sponsorBudget, 'policy.sponsorBudget');
    const policyExpiry = assertUint256(policy.expiry, 'policy.expiry');
    if (typeof policy.requiresReservation !== 'boolean') {
      throw new ValidationError(
        `policy.requiresReservation must be a boolean, got ${typeof policy.requiresReservation}; the race posture is never guessed.`,
      );
    }
    if (!POLICY_STATUS_NAMES.includes(policy.status)) {
      throw new ValidationError(`policy.status must be one of ${POLICY_STATUS_NAMES.join('/')}, got: ${typeof policy.status === 'number' ? String(policy.status) : typeof policy.status}.`);
    }
    if (!Array.isArray(policy.allowedTargets) || !Array.isArray(policy.allowedSelectors)) {
      throw new ValidationError('policy.allowedTargets and policy.allowedSelectors must be arrays.');
    }
    const allowedTargets = policy.allowedTargets.map((t, i) =>
      assertNonZeroAddress(t, `policy.allowedTargets[${i}]`),
    );
    const allowedSelectors = policy.allowedSelectors.map((sel, i) =>
      assertSelector(sel, `policy.allowedSelectors[${i}]`),
    );
    if (policy.status !== 'ACTIVE') {
      bounds.push(0n);
      policyWarnings.push(
        `Policy status is ${policy.status}, not ACTIVE: sponsorship under it does not validate, so the effective next-operation ceiling is 0 whatever the grant budget says.`,
      );
    }
    if (policyExpiry !== 0n && nowSeconds > policyExpiry) {
      bounds.push(0n);
      policyWarnings.push(
        `Policy expired at ${policyExpiry.toString()} (now ${nowSeconds.toString()}): the grant dies with its policy, so the effective next-operation ceiling is 0.`,
      );
    }
    if (
      !allowedTargets.some((t) => sameAddress(t, message.target)) ||
      !allowedSelectors.some((sel) => sel === message.selector.toLowerCase())
    ) {
      bounds.push(0n);
      policyWarnings.push(
        'Grant target/selector is outside the supplied policy allowlists (scope outside policy): no operation under this grant validates against this policy, so the effective next-operation ceiling is 0.',
      );
    }
    if (maxSpendPerTx > 0n) bounds.push(maxSpendPerTx);
    if (perUserCap > 0n) {
      bounds.push(perUserCap > userSpentWei ? perUserCap - userSpentWei : 0n);
    }
    if (sponsorBudget > 0n) {
      if (policySpentWei === undefined) {
        unknownBounds.push('sponsor budget remaining (policySpentWei not supplied)');
      } else {
        bounds.push(sponsorBudget > policySpentWei ? sponsorBudget - policySpentWei : 0n);
      }
    }
  }
  if (args.dailySpendRemainingWei === undefined) {
    unknownBounds.push('daily spend remaining');
  } else {
    bounds.push(assertNonNegativeBigint(args.dailySpendRemainingWei, 'dailySpendRemainingWei'));
  }
  const effectiveMaxNextOperationWei =
    status === 'active' ? bounds.reduce((min, b) => (b < min ? b : min)) : 0n;

  const reservationRequired =
    args.policy === undefined ? null : args.policy.requiresReservation;
  const concurrencyNote =
    reservationRequired === true
      ? 'Mandatory pre-reservation is on: concurrent agent operations reserve worst-case cost against the exact userOpHash before submission, so parallel operations cannot collectively overspend the cumulative budget — each new operation must fit availableAfterReservationsWei.'
      : reservationRequired === false
        ? 'WARNING: this policy does not require pre-reservation. Concurrent agent operations each validate against the same remaining budget, so N parallel operations can collectively settle up to roughly N x the per-tx cap before the cumulative ledger catches up. Serialize agent operations, or move the agent to a requiresReservation policy, before relying on the cumulative ceiling under concurrency.'
        : 'Policy not supplied: whether concurrent operations must pre-reserve is unknown. Do not assume the cumulative ceiling is race-safe until requiresReservation is read from the policy.';

  const warnings: string[] = [...policyWarnings];
  if (reservedWei > cumulativeRemainingWei) {
    warnings.push(
      'Live reservations exceed the remaining cumulative budget: in-flight operations may settle into an exhausted grant (settlement is charged; the grant ceiling binds validation/quota, not already-validated operations).',
    );
  }
  if (status === 'active' && availableAfterReservationsWei === 0n) {
    warnings.push(
      'Grant is active but fully reserved: no new operation fits until a reservation settles, releases, or expires.',
    );
  }

  const explanation =
    status === 'exhausted'
      ? explainGasPassRejection({
          error: new QuotaExceededError(
            `Agent cumulative budget exhausted: spent ${userSpentWei.toString()} wei of ${message.maxCost.toString()} wei maxCost under policy ${message.policyId}.`,
          ),
          quotaRemainingWei: cumulativeRemainingWei,
        })
      : null;

  return {
    agentId: grant.agentId,
    agentAddress: message.user,
    sponsorAddress: message.sponsor,
    policyId: message.policyId,
    status,
    permission: {
      target: message.target,
      selector: message.selector,
      expiry: message.expiry,
      secondsUntilExpiry: message.expiry - nowSeconds,
      nonce: message.nonce,
    },
    budget: {
      cumulativeCapWei: message.maxCost,
      cumulativeSpentWei: userSpentWei,
      cumulativeRemainingWei,
      reservedWei,
      availableAfterReservationsWei,
      effectiveMaxNextOperationWei,
      unknownBounds,
    },
    concurrency: { reservationRequired, note: concurrencyNote },
    explanation,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Revoke / expiry workflow helpers
// ---------------------------------------------------------------------------

export interface AgentGrantCallDescriptor {
  contractAddress: Address;
  functionName: 'revokeGrant' | 'preRevokeGrant' | 'cancelNonce' | 'cancelNonceFor';
  args: readonly (Address | Hex | bigint)[];
  /** Who must send it for the contract to accept it. */
  requiredCaller: 'sponsor' | 'sponsor-or-admin' | 'admin';
  effect: string;
  warnings: string[];
}

export interface AgentGrantRevocationArgs {
  grant: AgentScopedGrant;
  /**
   * 'revoke' a registered grant; 'pre-revoke' a pair before any grant
   * registers (blocks relayer registration of pre-signed grants);
   * 'cancel-nonce' to kill one specific pre-signed grant outright.
   */
  mode: 'revoke' | 'pre-revoke' | 'cancel-nonce';
  /** Who will send it. Default 'sponsor'. */
  caller?: 'sponsor' | 'admin';
}

/**
 * Plan a revocation: the exact ScopedAuthorization call, who must
 * send it, and what it does and does not stop. Pure descriptor —
 * the sponsor/admin wallet executes it; this module sends nothing.
 */
export function planAgentGrantRevocation(
  args: AgentGrantRevocationArgs,
): AgentGrantCallDescriptor {
  if (args === null || typeof args !== 'object') {
    throw new ValidationError('planAgentGrantRevocation expects { grant, mode }.');
  }
  assertNoUnknownKeys(args, 'planAgentGrantRevocation args', ['grant', 'mode', 'caller']);
  assertGrantShape(args.grant, 'planAgentGrantRevocation');
  const { grant } = args;
  const caller = args.caller ?? 'sponsor';
  if (caller !== 'sponsor' && caller !== 'admin') {
    throw new ValidationError(
      `Unknown revocation caller: ${String(args.caller)} (expected 'sponsor' or 'admin'); ` +
        'the required-caller descriptor is never guessed.',
    );
  }
  const contractAddress = grant.domain.verifyingContract;
  const inFlight =
    'Operations already validated/included before the revocation lands can still settle and be charged; revocation binds the NEXT validation. Check live reservations and recent UserOps after revoking.';
  if (args.mode === 'revoke') {
    return {
      contractAddress,
      functionName: 'revokeGrant',
      args: [grant.message.policyId, grant.message.user],
      requiredCaller: 'sponsor-or-admin',
      effect:
        'Marks the registered grant revoked (record kept for audit, nonce stays consumed). Also blocks relayer registration of any still-unused pre-signed grant for this (policy, agent) pair — only sponsor/admin submission can re-grant.',
      warnings: [inFlight],
    };
  }
  if (args.mode === 'pre-revoke') {
    return {
      contractAddress,
      functionName: 'preRevokeGrant',
      args: [grant.message.policyId, grant.message.user],
      requiredCaller: 'sponsor-or-admin',
      effect:
        'Stores a revoked tombstone before any grant registers, so a pre-signed grant the sponsor no longer wants honoured cannot be registered by a relayer or the agent. Reverts if a live grant already exists (use revoke).',
      warnings: [inFlight],
    };
  }
  if (args.mode === 'cancel-nonce') {
    return caller === 'admin'
      ? {
          contractAddress,
          functionName: 'cancelNonceFor',
          args: [grant.message.sponsor, grant.message.nonce],
          requiredCaller: 'admin',
          effect:
            'Consumes the sponsor nonce so the pre-signed grant carrying it can never register — by anyone, including the sponsor. The precise kill switch for a leaked or superseded signature.',
          warnings: ['Cancelling a nonce does not revoke an already-registered grant; use revoke for that.'],
        }
      : {
          contractAddress,
          functionName: 'cancelNonce',
          args: [grant.message.nonce],
          requiredCaller: 'sponsor',
          effect:
            'Consumes the caller\'s own sponsor nonce so the pre-signed grant carrying it can never register — by anyone, including the sponsor. The precise kill switch for a leaked or superseded signature.',
          warnings: ['Cancelling a nonce does not revoke an already-registered grant; use revoke for that.'],
        };
  }
  throw new ValidationError(`Unknown revocation mode: ${String(args.mode)}.`, {
    details: { mode: args.mode },
  });
}

export interface AgentGrantExpiryPlan {
  status: 'active' | 'renew-soon' | 'expired';
  expiry: bigint;
  /** expiry - now; negative once expired. */
  secondsUntilExpiry: bigint;
  action: string;
  warnings: string[];
}

/**
 * Plan around grant expiry: whether to renew, and how. Renewal is a
 * NEW grant (fresh nonce, sponsor re-signs, registration replaces the
 * old record) — never an extension of the old signature, and the old
 * nonce is never reused.
 */
export function planAgentGrantExpiry(args: {
  grant: AgentScopedGrant;
  nowSeconds: bigint;
  /** Renew when this many seconds (or fewer) remain. Default 86400. */
  renewBeforeSeconds?: bigint;
}): AgentGrantExpiryPlan {
  if (args === null || typeof args !== 'object') {
    throw new ValidationError('planAgentGrantExpiry expects { grant, nowSeconds }.');
  }
  assertNoUnknownKeys(args, 'planAgentGrantExpiry args', [
    'grant', 'nowSeconds', 'renewBeforeSeconds',
  ]);
  assertGrantShape(args.grant, 'planAgentGrantExpiry');
  const nowSeconds = assertNonNegativeBigint(args.nowSeconds, 'nowSeconds');
  const renewBeforeSeconds =
    args.renewBeforeSeconds === undefined
      ? 86_400n
      : assertNonNegativeBigint(args.renewBeforeSeconds, 'renewBeforeSeconds');
  const { expiry } = args.grant.message;
  const secondsUntilExpiry = expiry - nowSeconds;
  const renewal =
    'Renewal = build a fresh grant (new nonce, new expiry, same or narrower scope/budget), sponsor signs, registerAuthorization replaces the old record. Never reuse the old nonce; if the old grant must die before its expiry, revoke it (revocation also blocks relayer revival of pre-signed grants).';
  if (nowSeconds > expiry) {
    return {
      status: 'expired',
      expiry,
      secondsUntilExpiry,
      action: `Grant expired ${(-secondsUntilExpiry).toString()}s ago; it authorizes nothing (paymaster validUntil clamp). Re-issue before the agent operates again. ${renewal}`,
      warnings: [
        'An expired grant\'s maxCost still binds quota reads until revoked/replaced (fail-closed direction); re-registration replaces it.',
      ],
    };
  }
  if (secondsUntilExpiry <= renewBeforeSeconds) {
    return {
      status: 'renew-soon',
      expiry,
      secondsUntilExpiry,
      action: `Grant expires in ${secondsUntilExpiry.toString()}s, inside the renewal window. ${renewal}`,
      warnings: [],
    };
  }
  return {
    status: 'active',
    expiry,
    secondsUntilExpiry,
    action: `Grant active for another ${secondsUntilExpiry.toString()}s; no renewal needed yet.`,
    warnings: [],
  };
}

// ---------------------------------------------------------------------------
// Audit-trail records (sponsor -> agent -> operation)
// ---------------------------------------------------------------------------

export type AgentAuditEvent =
  | 'identity-registered'
  | 'policy-planned'
  | 'grant-built'
  | 'grant-registered'
  | 'operation-submitted'
  | 'operation-settled'
  | 'operation-rejected'
  | 'budget-checked'
  | 'grant-revoked'
  | 'grant-expired';

export interface AgentAuditOperation {
  userOpHash?: Hex;
  target: Address;
  selector: Hex;
  worstCaseCostWei?: bigint;
  settledCostWei?: bigint;
  /** Caller-observed outcome label, e.g. 'included' / 'reverted'. */
  outcome?: string;
}

/**
 * One JSON-serializable audit record. Bigints are decimal strings;
 * absent evidence is null, never invented. `provenance` is always
 * caller-supplied: this module records what the caller observed, it
 * does not observe the chain itself.
 */
export interface AgentAuditRecord {
  schemaVersion: 1;
  event: AgentAuditEvent;
  recordedAtSeconds: string;
  provenance: 'caller-supplied';
  sponsor: Address;
  agent: { agentId: string; agentAddress: Address; identityDigest: Hex };
  grant: {
    digest: Hex;
    chainId: number;
    scopedAuthorizationAddress: Address;
    entryPoint: Address;
    paymaster: Address;
    policyId: Hex;
    target: Address;
    selector: Hex;
    maxCostWei: string;
    nonce: string;
    expiry: string;
  } | null;
  operation: {
    userOpHash: Hex | null;
    target: Address;
    selector: Hex;
    worstCaseCostWei: string | null;
    settledCostWei: string | null;
    outcome: string | null;
    /** True/false vs the grant scope; null when no grant supplied. */
    scopeMatch: boolean | null;
  } | null;
  /** Transaction that effected the event, when the caller observed one. */
  txHash: Hex | null;
  blockNumber: string | null;
  note: string;
}

export interface BuildAgentAuditRecordArgs {
  event: AgentAuditEvent;
  identity: AgentIdentity;
  grant?: AgentScopedGrant;
  operation?: AgentAuditOperation;
  recordedAtSeconds: bigint;
  txHash?: Hex;
  blockNumber?: bigint;
  note?: string;
}

const AGENT_AUDIT_EVENTS: readonly AgentAuditEvent[] = [
  'identity-registered',
  'policy-planned',
  'grant-built',
  'grant-registered',
  'operation-submitted',
  'operation-settled',
  'operation-rejected',
  'budget-checked',
  'grant-revoked',
  'grant-expired',
];

/**
 * Build one audit-trail record chaining sponsor -> agent -> grant ->
 * operation. An operation outside the grant scope is recorded with
 * `scopeMatch: false`, not rejected — an audit trail that refuses to
 * record violations records nothing when it matters most.
 */
export function buildAgentAuditRecord(args: BuildAgentAuditRecordArgs): AgentAuditRecord {
  if (args === null || typeof args !== 'object') {
    throw new ValidationError('buildAgentAuditRecord expects an args object.');
  }
  if (!AGENT_AUDIT_EVENTS.includes(args.event)) {
    throw new ValidationError(`Unknown audit event: ${String(args.event)}.`, {
      details: { event: args.event },
    });
  }
  assertNoUnknownKeys(args, 'buildAgentAuditRecord args', [
    'event', 'identity', 'grant', 'operation', 'recordedAtSeconds',
    'txHash', 'blockNumber', 'note',
  ]);
  const identity = args.identity;
  const { agentAddress, sponsorAddress } = assertIdentityRecord(
    identity,
    'buildAgentAuditRecord',
  );
  if (args.note !== undefined && typeof args.note !== 'string') {
    throw new ValidationError('note must be a string when supplied.');
  }
  const recordedAtSeconds = assertNonNegativeBigint(args.recordedAtSeconds, 'recordedAtSeconds');
  const grant = args.grant;
  if (grant !== undefined) {
    // The record must not chain an identity to someone else's grant.
    assertAgentGrantBinding(grant, { sponsorAddress, agentAddress });
    if (grant.identityDigest.toLowerCase() !== identity.identityDigest.toLowerCase()) {
      throw new ValidationError('Grant identityDigest does not match the supplied identity; refusing to chain mismatched records.');
    }
  }
  let operation: AgentAuditRecord['operation'] = null;
  if (args.operation !== undefined) {
    const op = args.operation;
    if (op === null || typeof op !== 'object') {
      throw new ValidationError('operation must be an object when supplied.');
    }
    assertNoUnknownKeys(op, 'audit operation', [
      'userOpHash', 'target', 'selector', 'worstCaseCostWei',
      'settledCostWei', 'outcome',
    ]);
    if (op.outcome !== undefined && typeof op.outcome !== 'string') {
      throw new ValidationError('operation.outcome must be a string when supplied.');
    }
    const target = assertNonZeroAddress(op.target, 'operation.target');
    const selector = assertSelector(op.selector, 'operation.selector');
    operation = {
      userOpHash:
        op.userOpHash === undefined ? null : assertBytes32(op.userOpHash, 'operation.userOpHash'),
      target,
      selector,
      worstCaseCostWei:
        op.worstCaseCostWei === undefined
          ? null
          : assertNonNegativeBigint(op.worstCaseCostWei, 'operation.worstCaseCostWei').toString(),
      settledCostWei:
        op.settledCostWei === undefined
          ? null
          : assertNonNegativeBigint(op.settledCostWei, 'operation.settledCostWei').toString(),
      outcome: op.outcome ?? null,
      scopeMatch:
        grant === undefined
          ? null
          : sameAddress(target, grant.message.target) &&
            selector === grant.message.selector.toLowerCase(),
    };
  }
  return {
    schemaVersion: 1,
    event: args.event,
    recordedAtSeconds: recordedAtSeconds.toString(),
    provenance: 'caller-supplied',
    sponsor: sponsorAddress,
    agent: {
      agentId: identity.agentId,
      agentAddress,
      identityDigest: identity.identityDigest,
    },
    grant:
      grant === undefined
        ? null
        : {
            digest: grant.digest,
            chainId: grant.domain.chainId,
            scopedAuthorizationAddress: grant.domain.verifyingContract,
            entryPoint: grant.message.entryPoint,
            paymaster: grant.message.paymaster,
            policyId: grant.message.policyId,
            target: grant.message.target,
            selector: grant.message.selector,
            maxCostWei: grant.message.maxCost.toString(),
            nonce: grant.message.nonce.toString(),
            expiry: grant.message.expiry.toString(),
          },
    operation,
    txHash: args.txHash === undefined ? null : assertBytes32(args.txHash, 'txHash'),
    blockNumber:
      args.blockNumber === undefined
        ? null
        : assertNonNegativeBigint(args.blockNumber, 'blockNumber').toString(),
    note: args.note ?? '',
  };
}
