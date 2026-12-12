/**
 * agent-sponsorship.test.ts — Gap 6 agent-scoped sponsorship:
 * dedicated-policy-per-agent workflow (offline, deterministic; no
 * chain, keys, signing, or transactions). Covers subset violation,
 * distinct identity, expiry/revoke, cumulative budget,
 * concurrency/reservation, and binding mismatch.
 */
import { describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';
import {
  ValidationError,
  assertAgentGrantBinding,
  assertAgentPermissionSubset,
  buildAgentAuditRecord,
  buildAgentBudgetView,
  buildAgentScopedGrant,
  buildDedicatedAgentPolicy,
  checkAgentPermissionSubset,
  planAgentGrantExpiry,
  planAgentGrantRevocation,
  registerAgentIdentity,
  verifyAgentGrantBinding,
  type Policy,
  type SponsorPermissionEnvelope,
} from '../src/index.js';
import { runAiAgentDappExample } from '../examples/ai-agent-dapp.js';

const SPONSOR = '0x1111111111111111111111111111111111111111' as Address;
const OPERATOR = '0x2222222222222222222222222222222222222222' as Address;
const AGENT = '0x3333333333333333333333333333333333333333' as Address;
const TARGET = '0x4444444444444444444444444444444444444444' as Address;
const PAYMASTER = '0x5555555555555555555555555555555555555555' as Address;
const SCOPED_AUTH = '0x6666666666666666666666666666666666666666' as Address;
const OTHER = '0x7777777777777777777777777777777777777777' as Address;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const SELECTOR = '0xa444f5e9' as Hex;
const NOW = 1_798_761_600n;
const EXPIRY = NOW + 30n * 86_400n;
const BUDGET = 50_000_000_000_000_000n;

const identity = () =>
  registerAgentIdentity({
    agentId: 'research-agent-1',
    agentAddress: AGENT,
    sponsorAddress: SPONSOR,
    operatorAddress: OPERATOR,
  });

const envelope = (): SponsorPermissionEnvelope => ({
  sponsorAddress: SPONSOR,
  allowedTargets: [TARGET],
  allowedSelectors: [SELECTOR],
  maxCumulativeBudgetWei: BUDGET,
  maxSpendPerTxWei: BUDGET,
  dailySpendLimitWei: BUDGET,
  dailyTxLimit: 20n,
  txCountCap: 500n,
  maxExpiry: EXPIRY,
});

const grant = (overrides: Partial<Parameters<typeof buildAgentScopedGrant>[0]> = {}) =>
  buildAgentScopedGrant({
    identity: identity(),
    policyId: POLICY_ID,
    scopedAuthorizationAddress: SCOPED_AUTH,
    paymasterAddress: PAYMASTER,
    target: TARGET,
    selector: SELECTOR,
    maxCostWei: BUDGET,
    nonce: 1n,
    expiry: EXPIRY,
    nowSeconds: NOW,
    envelope: envelope(),
    ...overrides,
  });

const policy = (overrides: Partial<Policy> = {}): Policy => ({
  policyId: POLICY_ID,
  sponsor: SPONSOR,
  paymaster: PAYMASTER,
  entitlementTokenId: 0n,
  maxGasPerTx: 1_000_000n,
  maxCallGasLimit: 0n,
  maxVerificationGasLimit: 0n,
  maxPreVerificationGas: 0n,
  maxSpendPerTx: BUDGET,
  perUserCap: BUDGET,
  sponsorBudget: BUDGET,
  txCountCap: 500n,
  dailyTxLimit: 20n,
  dailySpendLimit: BUDGET,
  windowSeconds: 0n,
  maxTxPerWindow: 0n,
  allowedTargets: [TARGET],
  allowedSelectors: [SELECTOR],
  expiry: EXPIRY,
  status: 'ACTIVE',
  requiresReservation: true,
  ...overrides,
});

describe('distinct agent identity', () => {
  it('registers a distinct agent with a deterministic identity digest', () => {
    const a = identity();
    const b = identity();
    expect(a.identityDigest).toBe(b.identityDigest);
    expect(a.agentAddress).toBe(AGENT);
    expect(a.operatorAddress).toBe(OPERATOR);
  });

  it('rejects agent == sponsor and agent == operator', () => {
    expect(() =>
      registerAgentIdentity({ agentId: 'x', agentAddress: SPONSOR, sponsorAddress: SPONSOR }),
    ).toThrow(ValidationError);
    expect(() =>
      registerAgentIdentity({
        agentId: 'x',
        agentAddress: OPERATOR,
        sponsorAddress: SPONSOR,
        operatorAddress: OPERATOR,
      }),
    ).toThrow(/distinct from the operator/);
  });

  it('rejects duplicate agentId and duplicate agent account per sponsor', () => {
    const existing = [identity()];
    expect(() => registerAgentIdentity(
      { agentId: 'research-agent-1', agentAddress: OTHER, sponsorAddress: SPONSOR },
      existing,
    )).toThrow(/already registered/);
    expect(() => registerAgentIdentity(
      { agentId: 'other-agent', agentAddress: AGENT, sponsorAddress: SPONSOR },
      existing,
    )).toThrow(/one spender, one identity/);
  });
});

describe('subset-permission enforcement (agent <= sponsor)', () => {
  it('accepts a request inside the envelope', () => {
    const check = checkAgentPermissionSubset(envelope(), {
      target: TARGET,
      selector: SELECTOR,
      maxCostWei: BUDGET,
      maxSpendPerTxWei: BUDGET,
      expiry: EXPIRY,
    });
    expect(check).toEqual({ ok: true, violations: [] });
  });

  it('flags every widening dimension as a subset violation', () => {
    const check = checkAgentPermissionSubset(envelope(), {
      target: OTHER,
      selector: '0xdeadbeef' as Hex,
      maxCostWei: BUDGET + 1n,
      maxSpendPerTxWei: 0n, // unlimited agent cap under a finite envelope
      dailyTxLimit: 21n,
      expiry: EXPIRY + 1n,
    });
    expect(check.ok).toBe(false);
    expect(check.violations.map((v) => v.rule)).toEqual([
      'target-allowlist',
      'selector-allowlist',
      'cumulative-budget',
      'max-spend-per-tx',
      'daily-tx-limit',
      'expiry',
    ]);
    expect(() =>
      assertAgentPermissionSubset(envelope(), {
        target: OTHER,
        selector: SELECTOR,
        maxCostWei: 1n,
        expiry: EXPIRY,
      }),
    ).toThrow(/not a subset of the sponsor envelope/);
  });

  it('grant builder enforces the subset and finite budget/expiry', () => {
    expect(() => grant({ maxCostWei: BUDGET + 1n })).toThrow(/not a subset/);
    expect(() => grant({ maxCostWei: 0n })).toThrow(ValidationError);
    expect(() => grant({ expiry: NOW })).toThrow(/must be in the future/);
    expect(() => grant({ target: PAYMASTER })).toThrow(/sponsorship machinery/);
  });
});

describe('dedicated policy per agent', () => {
  it('builds a finite, reservation-mandatory policy authorizing only the agent', () => {
    const plan = buildDedicatedAgentPolicy({
      identity: identity(),
      paymasterAddress: PAYMASTER,
      allowedTargets: [TARGET],
      allowedSelectors: [SELECTOR],
      cumulativeBudgetWei: BUDGET,
      envelope: envelope(),
      caps: {
        maxSpendPerTx: BUDGET,
        perUserCap: BUDGET,
        sponsorBudget: BUDGET,
        dailyTxLimit: 20n,
        dailySpendLimit: BUDGET,
        txCountCap: 500n,
        expiry: EXPIRY,
      },
    });
    expect(plan.authorizeUsers).toEqual([AGENT]);
    expect(plan.policyInput.sponsor).toBe(SPONSOR);
    expect(plan.policyInput.requiresReservation).toBe(true);
    expect(plan.policyInput.expiry).toBe(EXPIRY);
  });

  it('rejects unlimited caps, no-reservation, and unregistrable cumulative budgets', () => {
    const base = {
      identity: identity(),
      paymasterAddress: PAYMASTER,
      allowedTargets: [TARGET],
      allowedSelectors: [SELECTOR],
    };
    expect(() =>
      buildDedicatedAgentPolicy({ ...base, caps: { expiry: EXPIRY, sponsorBudget: 0n } }),
    ).toThrow(/must be finite/);
    expect(() =>
      buildDedicatedAgentPolicy({
        ...base,
        caps: { expiry: EXPIRY, requiresReservation: false },
      }),
    ).toThrow(/requiresReservation/);
    expect(() =>
      buildDedicatedAgentPolicy({
        ...base,
        cumulativeBudgetWei: BUDGET,
        caps: {
          maxSpendPerTx: BUDGET - 1n,
          perUserCap: BUDGET,
          sponsorBudget: BUDGET,
          expiry: EXPIRY,
        },
      }),
    ).toThrow(/MaxCostExceedsPolicy/);
  });
});

describe('scoped grant binding', () => {
  it('binds chain/EntryPoint/paymaster/policy/target/selector/expiry/nonce/maxCost', () => {
    const g = grant({ policy: policy() });
    expect(g.domain.chainId).toBe(688689);
    expect(g.domain.verifyingContract).toBe(SCOPED_AUTH);
    expect(g.message).toMatchObject({
      sponsor: SPONSOR,
      user: AGENT,
      policyId: POLICY_ID,
      target: TARGET,
      selector: SELECTOR,
      maxCost: BUDGET,
      nonce: 1n,
      expiry: EXPIRY,
      paymaster: PAYMASTER,
    });
    expect(g.message.entryPoint).toBe('0x0000000071727De22E5E9d8BAf0edAc6f37da032');
    expect(g.digest).toMatch(/^0x[0-9a-f]{64}$/);
    // Deterministic: rebuilding the same grant yields the same digest.
    expect(grant({ policy: policy() }).digest).toBe(g.digest);
    // Any bound field change changes the digest.
    expect(grant({ nonce: 2n }).digest).not.toBe(g.digest);
  });

  it('verifyAgentGrantBinding names every mismatched field', () => {
    const g = grant();
    const check = verifyAgentGrantBinding(g, {
      chainId: 1,
      paymasterAddress: OTHER,
      policyId: `0x${'cd'.repeat(32)}` as Hex,
      agentAddress: OTHER,
      selector: '0xdeadbeef' as Hex,
      nonce: 9n,
    });
    expect(check.ok).toBe(false);
    expect(check.mismatches.map((m) => m.field)).toEqual([
      'chainId',
      'paymaster',
      'agent',
      'policyId',
      'selector',
      'nonce',
    ]);
    expect(() => assertAgentGrantBinding(g, { chainId: 1 })).toThrow(/binding mismatch/);
    expect(verifyAgentGrantBinding(g, { chainId: 688689, agentAddress: AGENT }).ok).toBe(true);
  });

  it('policy binding mismatches fail at build time, mirroring registration reverts', () => {
    expect(() => grant({ policy: policy({ sponsor: OTHER }) })).toThrow(/SponsorMismatch/);
    expect(() => grant({ policy: policy({ paymaster: OTHER }) })).toThrow(/PaymasterMismatch/);
    expect(() => grant({ policy: policy({ allowedTargets: [OTHER] }) })).toThrow(/ScopeOutsidePolicy/);
    expect(() => grant({ policy: policy({ maxSpendPerTx: 0n }) })).toThrow(/cannot register/);
    expect(() => grant({ policy: policy({ maxSpendPerTx: BUDGET - 1n }) })).toThrow(/MaxCostExceedsPolicy/);
    expect(() => grant({ policy: policy({ expiry: EXPIRY - 1n }) })).toThrow(/outlives the policy/);
  });
});

describe('cumulative budget + concurrency/reservation view', () => {
  it('remaining is cumulative maxCost - total spent, minus live reservations', () => {
    const view = buildAgentBudgetView({
      grant: grant(),
      nowSeconds: NOW,
      userSpentWei: 20_000_000_000_000_000n,
      reservedWei: 10_000_000_000_000_000n,
      policy: policy(),
      policySpentWei: 20_000_000_000_000_000n,
      dailySpendRemainingWei: BUDGET,
    });
    expect(view.status).toBe('active');
    expect(view.budget.cumulativeRemainingWei).toBe(30_000_000_000_000_000n);
    expect(view.budget.availableAfterReservationsWei).toBe(20_000_000_000_000_000n);
    expect(view.budget.effectiveMaxNextOperationWei).toBe(20_000_000_000_000_000n);
    expect(view.concurrency.reservationRequired).toBe(true);
    expect(view.concurrency.note).toMatch(/cannot collectively overspend/);
  });

  it('exhausted cumulative budget floors at zero and explains itself', () => {
    const view = buildAgentBudgetView({
      grant: grant(),
      nowSeconds: NOW,
      userSpentWei: BUDGET + 5n, // settled past the ceiling (in-flight race)
      policy: policy({ requiresReservation: false }),
    });
    expect(view.status).toBe('exhausted');
    expect(view.budget.cumulativeRemainingWei).toBe(0n);
    expect(view.budget.effectiveMaxNextOperationWei).toBe(0n);
    expect(view.explanation).not.toBeNull();
    expect(view.concurrency.note).toMatch(/WARNING.*race|WARNING: this policy does not require/);
  });

  it('unknown bounds stay unknown when the policy is not supplied', () => {
    const view = buildAgentBudgetView({
      grant: grant(),
      nowSeconds: NOW,
      userSpentWei: 0n,
    });
    expect(view.concurrency.reservationRequired).toBeNull();
    expect(view.budget.unknownBounds).toContain('policy per-tx cap');
    expect(view.budget.effectiveMaxNextOperationWei).toBe(BUDGET);
  });
});

describe('expiry / revoke workflow', () => {
  it('status transitions: not-registered, revoked, expired (valid through expiry second)', () => {
    const g = grant();
    expect(buildAgentBudgetView({ grant: g, nowSeconds: NOW, userSpentWei: 0n, registered: false }).status)
      .toBe('not-registered');
    expect(buildAgentBudgetView({ grant: g, nowSeconds: NOW, userSpentWei: 0n, revoked: true }).status)
      .toBe('revoked');
    expect(buildAgentBudgetView({ grant: g, nowSeconds: EXPIRY, userSpentWei: 0n }).status)
      .toBe('active');
    expect(buildAgentBudgetView({ grant: g, nowSeconds: EXPIRY + 1n, userSpentWei: 0n }).status)
      .toBe('expired');
  });

  it('revocation plans name the exact call, caller, and in-flight caveat', () => {
    const g = grant();
    const revoke = planAgentGrantRevocation({ grant: g, mode: 'revoke' });
    expect(revoke.functionName).toBe('revokeGrant');
    expect(revoke.args).toEqual([POLICY_ID, AGENT]);
    expect(revoke.requiredCaller).toBe('sponsor-or-admin');
    expect(revoke.warnings.join(' ')).toMatch(/already validated/);
    expect(planAgentGrantRevocation({ grant: g, mode: 'pre-revoke' }).functionName)
      .toBe('preRevokeGrant');
    const cancel = planAgentGrantRevocation({ grant: g, mode: 'cancel-nonce' });
    expect(cancel.functionName).toBe('cancelNonce');
    expect(cancel.args).toEqual([1n]);
    const cancelAdmin = planAgentGrantRevocation({ grant: g, mode: 'cancel-nonce', caller: 'admin' });
    expect(cancelAdmin.functionName).toBe('cancelNonceFor');
    expect(cancelAdmin.args).toEqual([SPONSOR, 1n]);
  });

  it('expiry plan: active, renew-soon, expired — renewal is a fresh grant', () => {
    const g = grant();
    expect(planAgentGrantExpiry({ grant: g, nowSeconds: NOW }).status).toBe('active');
    const soon = planAgentGrantExpiry({ grant: g, nowSeconds: EXPIRY - 3600n });
    expect(soon.status).toBe('renew-soon');
    expect(soon.action).toMatch(/new nonce/);
    const expired = planAgentGrantExpiry({ grant: g, nowSeconds: EXPIRY + 1n });
    expect(expired.status).toBe('expired');
    expect(expired.secondsUntilExpiry).toBe(-1n);
  });
});

describe('audit trail (sponsor -> agent -> operation)', () => {
  it('records the chain with nulls for unobserved evidence, JSON-serializable', () => {
    const id = identity();
    const g = grant();
    const record = buildAgentAuditRecord({
      event: 'grant-built',
      identity: id,
      grant: g,
      recordedAtSeconds: NOW,
    });
    expect(record.sponsor).toBe(SPONSOR);
    expect(record.agent.agentId).toBe('research-agent-1');
    expect(record.grant?.digest).toBe(g.digest);
    expect(record.grant?.maxCostWei).toBe(BUDGET.toString());
    expect(record.txHash).toBeNull();
    expect(record.operation).toBeNull();
    expect(() => JSON.stringify(record)).not.toThrow();
  });

  it('records out-of-scope operations as scopeMatch=false instead of refusing', () => {
    const record = buildAgentAuditRecord({
      event: 'operation-rejected',
      identity: identity(),
      grant: grant(),
      operation: { target: OTHER, selector: SELECTOR, outcome: 'rejected' },
      recordedAtSeconds: NOW,
    });
    expect(record.operation?.scopeMatch).toBe(false);
    const inScope = buildAgentAuditRecord({
      event: 'operation-settled',
      identity: identity(),
      grant: grant(),
      operation: { target: TARGET, selector: SELECTOR, settledCostWei: 123n },
      recordedAtSeconds: NOW,
    });
    expect(inScope.operation?.scopeMatch).toBe(true);
    expect(inScope.operation?.settledCostWei).toBe('123');
  });

  it('refuses to chain an identity to another agent\'s grant', () => {
    const otherIdentity = registerAgentIdentity({
      agentId: 'other-agent',
      agentAddress: OTHER,
      sponsorAddress: SPONSOR,
    });
    expect(() =>
      buildAgentAuditRecord({
        event: 'grant-built',
        identity: otherIdentity,
        grant: grant(),
        recordedAtSeconds: NOW,
      }),
    ).toThrow(/binding mismatch/);
  });
});

describe('grant-record integrity (tampered/malformed evidence fails closed)', () => {
  it('refuses a grant whose message no longer matches its EIP-712 digest', () => {
    const g = grant();
    const tampered = { ...g, message: { ...g.message, maxCost: BUDGET * 100n } };
    expect(() => buildAgentBudgetView({ grant: tampered, nowSeconds: NOW, userSpentWei: 0n }))
      .toThrow(/digest does not match/);
    expect(() => planAgentGrantRevocation({ grant: tampered, mode: 'revoke' }))
      .toThrow(/digest does not match/);
    expect(() => verifyAgentGrantBinding(tampered, {})).toThrow(/digest does not match/);
  });

  it('refuses negative caps instead of treating them as unlimited', () => {
    expect(() => buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      policy: policy({ maxSpendPerTx: -1n }),
    })).toThrow(ValidationError);
    expect(() => buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      policy: policy({ perUserCap: -1n, sponsorBudget: -1n }),
    })).toThrow(ValidationError);
  });

  it('refuses bounds from a different policy than the grant binds', () => {
    const otherId = `0x${'cd'.repeat(32)}` as Hex;
    expect(() => buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      policy: policy({ policyId: otherId }),
    })).toThrow(/different policy/);
    expect(() => buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      policy: policy({ sponsor: OTHER }),
    })).toThrow(/does not match the grant sponsor/);
  });

  it('paused / expired / out-of-allowlist policy zeroes the effective ceiling with a warning', () => {
    const paused = buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      policy: policy({ status: 'PAUSED' }), policySpentWei: 0n, dailySpendRemainingWei: BUDGET,
    });
    expect(paused.budget.effectiveMaxNextOperationWei).toBe(0n);
    expect(paused.warnings.join(' ')).toMatch(/not ACTIVE/);
    const expiredPolicy = buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      policy: policy({ expiry: NOW - 1n }), policySpentWei: 0n, dailySpendRemainingWei: BUDGET,
    });
    expect(expiredPolicy.budget.effectiveMaxNextOperationWei).toBe(0n);
    expect(expiredPolicy.warnings.join(' ')).toMatch(/Policy expired/);
    const outOfScope = buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      policy: policy({ allowedTargets: [OTHER] }), policySpentWei: 0n, dailySpendRemainingWei: BUDGET,
    });
    expect(outOfScope.budget.effectiveMaxNextOperationWei).toBe(0n);
    expect(outOfScope.warnings.join(' ')).toMatch(/outside the supplied policy allowlists/);
  });

  it('truthy non-booleans and unknown revocation callers are refused, never guessed', () => {
    expect(() => buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      registered: 'false' as unknown as boolean,
    })).toThrow(/registered must be a boolean/);
    expect(() => buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      policy: policy({ requiresReservation: 'yes' as unknown as boolean }),
    })).toThrow(/requiresReservation must be a boolean/);
    expect(() => planAgentGrantRevocation({
      grant: grant(), mode: 'cancel-nonce', caller: 'nobody' as unknown as 'sponsor',
    })).toThrow(/Unknown revocation caller/);
  });

  it('malformed policySpentWei is refused even when the budget is unlimited', () => {
    expect(() => buildAgentBudgetView({
      grant: grant(), nowSeconds: NOW, userSpentWei: 0n,
      policy: policy({ sponsorBudget: 0n }), policySpentWei: -1n,
    })).toThrow(ValidationError);
  });
});

describe('ai-agent-dapp example (offline deterministic)', () => {
  it('runs the full workflow with exact budget arithmetic and no tx', () => {
    const summary = runAiAgentDappExample();
    expect(summary.agentId).toBe('research-agent-1');
    expect(summary.status).toBe('active');
    expect(summary.cumulativeRemainingWei).toBe(30_000_000_000_000_000n);
    expect(summary.availableAfterReservationsWei).toBe(20_000_000_000_000_000n);
    expect(summary.effectiveMaxNextOperationWei).toBe(20_000_000_000_000_000n);
    const text = summary.lines.join('\n');
    expect(text).toContain('no network, no keys, no signing, no transaction');
    expect(text).toContain('illustrative inputs');
    expect(text).toContain('AI-agent DApp example OK');
    // Deterministic digest across runs.
    expect(runAiAgentDappExample().grantDigest).toBe(summary.grantDigest);
  });
});
