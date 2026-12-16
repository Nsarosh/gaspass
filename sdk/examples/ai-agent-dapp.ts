#!/usr/bin/env node
/**
 * ai-agent-dapp.ts — minimal AI-agent DApp on agent-scoped sponsorship
 * (docs/AGENT_SCOPED_SPONSORSHIP.md).
 *
 * Offline and deterministic by construction: fixed example addresses
 * (NOT a live deployment — the 0x1111…/0x2222… placeholders name no
 * real account), a fixed clock, no network, no keys, no signing, no
 * transaction, and no simulated activity presented as real. The
 * spent/reserved figures below are illustrative arithmetic inputs
 * supplied in this file to show the budget view's math; they are not
 * observed chain activity.
 *
 * The workflow it walks:
 *   1. Register the agent identity (agent account distinct from the
 *      sponsor who pays and the operator who runs the agent).
 *   2. State the sponsor's permission envelope (outer bound).
 *   3. Build the dedicated policy for this one agent (finite caps,
 *      finite expiry, mandatory pre-reservation).
 *   4. Build the sponsor -> agent EIP-712 scoped grant (one target,
 *      one selector, cumulative budget, expiry, single-use nonce).
 *      In production the sponsor wallet signs `grant.typedData` and
 *      anyone relays `registerAuthorization`; neither happens here.
 *   5. Derive the budget/permission view and an audit record.
 *
 * Run from the repo root:
 *   npm --prefix sdk run example:ai-agent
 */
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Address, Hex } from 'viem';
import {
  buildAgentAuditRecord,
  buildAgentBudgetView,
  buildAgentScopedGrant,
  buildDedicatedAgentPolicy,
  planAgentGrantExpiry,
  planAgentGrantRevocation,
  registerAgentIdentity,
  verifyAgentGrantBinding,
  type SponsorPermissionEnvelope,
} from '../src/index.js';

// Example-only placeholders. Not live deployments, not funded, no keys.
const SPONSOR = '0x1111111111111111111111111111111111111111' as Address;
const OPERATOR = '0x2222222222222222222222222222222222222222' as Address;
const AGENT_ACCOUNT = '0x3333333333333333333333333333333333333333' as Address;
const APP_TARGET = '0x4444444444444444444444444444444444444444' as Address;
const PAYMASTER = '0x5555555555555555555555555555555555555555' as Address;
const SCOPED_AUTHORIZATION = '0x6666666666666666666666666666666666666666' as Address;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const SELECTOR = '0xa444f5e9' as Hex; // e.g. run(uint256)

// Fixed clock: 2027-01-01T00:00:00Z. Grant/policy expire 30 days later.
const NOW = 1_798_761_600n;
const EXPIRY = NOW + 30n * 86_400n;
const CUMULATIVE_BUDGET_WEI = 50_000_000_000_000_000n; // 0.05 PHRS

export interface AiAgentDappSummary {
  lines: string[];
  agentId: string;
  grantDigest: Hex;
  status: string;
  cumulativeRemainingWei: bigint;
  availableAfterReservationsWei: bigint;
  effectiveMaxNextOperationWei: bigint;
}

export function runAiAgentDappExample(): AiAgentDappSummary {
  const lines: string[] = [
    'GasPass AI-agent DApp example — agent-scoped sponsorship (offline, deterministic)',
    'Example placeholder addresses only: no network, no keys, no signing, no transaction.',
    '',
  ];

  // 1. Distinct agent identity.
  const identity = registerAgentIdentity({
    agentId: 'research-agent-1',
    agentAddress: AGENT_ACCOUNT,
    sponsorAddress: SPONSOR,
    operatorAddress: OPERATOR,
    label: 'Research agent (example)',
  });
  lines.push(
    `1. Agent identity "${identity.agentId}" account ${identity.agentAddress}`,
    `   sponsor ${identity.sponsorAddress}  operator ${identity.operatorAddress}`,
    `   identityDigest ${identity.identityDigest}`,
  );

  // 2. Sponsor envelope: the outer bound no agent permission may exceed.
  const envelope: SponsorPermissionEnvelope = {
    sponsorAddress: SPONSOR,
    allowedTargets: [APP_TARGET],
    allowedSelectors: [SELECTOR],
    maxCumulativeBudgetWei: CUMULATIVE_BUDGET_WEI,
    maxSpendPerTxWei: CUMULATIVE_BUDGET_WEI,
    dailySpendLimitWei: CUMULATIVE_BUDGET_WEI,
    dailyTxLimit: 20n,
    txCountCap: 500n,
    maxExpiry: EXPIRY,
  };
  lines.push(
    `2. Sponsor envelope: target ${APP_TARGET} selector ${SELECTOR}, ` +
      `cumulative ceiling ${envelope.maxCumulativeBudgetWei.toString()} wei, expiry <= ${EXPIRY.toString()}`,
  );

  // 3. Dedicated policy for this one agent. maxSpendPerTx must cover
  //    the cumulative budget (on-chain registration bound).
  const plan = buildDedicatedAgentPolicy({
    identity,
    paymasterAddress: PAYMASTER,
    allowedTargets: [APP_TARGET],
    allowedSelectors: [SELECTOR],
    cumulativeBudgetWei: CUMULATIVE_BUDGET_WEI,
    envelope,
    caps: {
      maxSpendPerTx: CUMULATIVE_BUDGET_WEI,
      perUserCap: CUMULATIVE_BUDGET_WEI,
      sponsorBudget: CUMULATIVE_BUDGET_WEI,
      dailyTxLimit: 20n,
      dailySpendLimit: CUMULATIVE_BUDGET_WEI,
      txCountCap: 500n,
      expiry: EXPIRY,
    },
  });
  lines.push(
    `3. Dedicated policy plan: sponsor ${plan.policyInput.sponsor}, paymaster ${plan.policyInput.paymaster},`,
    `   authorize ONLY ${plan.authorizeUsers.join(', ')}; requiresReservation=${plan.policyInput.requiresReservation}, ` +
      `perUserCap=${plan.policyInput.perUserCap.toString()} wei, expiry=${plan.policyInput.expiry.toString()}`,
  );
  for (const warning of plan.warnings) lines.push(`   warning: ${warning}`);

  // 4. Sponsor -> agent scoped grant (unsigned here, by design).
  const grant = buildAgentScopedGrant({
    identity,
    policyId: POLICY_ID,
    scopedAuthorizationAddress: SCOPED_AUTHORIZATION,
    paymasterAddress: PAYMASTER,
    target: APP_TARGET,
    selector: SELECTOR,
    maxCostWei: CUMULATIVE_BUDGET_WEI,
    nonce: 1n,
    expiry: EXPIRY,
    nowSeconds: NOW,
    envelope,
  });
  const binding = verifyAgentGrantBinding(grant, {
    chainId: 688689,
    scopedAuthorizationAddress: SCOPED_AUTHORIZATION,
    paymasterAddress: PAYMASTER,
    policyId: POLICY_ID,
    sponsorAddress: SPONSOR,
    agentAddress: AGENT_ACCOUNT,
    target: APP_TARGET,
    selector: SELECTOR,
  });
  if (!binding.ok) {
    throw new Error(`example grant binding drifted: ${JSON.stringify(binding.mismatches)}`);
  }
  lines.push(
    `4. Scoped grant: agent may call only ${grant.message.target} ${grant.message.selector},`,
    `   cumulative maxCost ${grant.message.maxCost.toString()} wei, nonce ${grant.message.nonce.toString()}, expiry ${grant.message.expiry.toString()}`,
    `   EIP-712 digest ${grant.digest} (chain ${grant.domain.chainId}, verifyingContract ${grant.domain.verifyingContract})`,
    '   Next in production: sponsor signs typedData; anyone relays registerAuthorization. Not done here.',
  );

  // 5. Budget view over illustrative arithmetic inputs (not observed
  //    activity): 0.02 PHRS spent, 0.01 PHRS reserved by an in-flight op.
  const view = buildAgentBudgetView({
    grant,
    nowSeconds: NOW,
    userSpentWei: 20_000_000_000_000_000n,
    reservedWei: 10_000_000_000_000_000n,
  });
  lines.push(
    `5. Budget view (illustrative inputs: spent 20000000000000000 wei, reserved 10000000000000000 wei):`,
    `   status=${view.status}, cumulativeRemaining=${view.budget.cumulativeRemainingWei.toString()} wei, ` +
      `availableAfterReservations=${view.budget.availableAfterReservationsWei.toString()} wei, ` +
      `effectiveMaxNextOperation=${view.budget.effectiveMaxNextOperationWei.toString()} wei`,
    `   unknown bounds (not invented): ${view.budget.unknownBounds.join('; ')}`,
  );

  // 6. Lifecycle plans + audit record (sponsor -> agent -> grant).
  const expiryPlan = planAgentGrantExpiry({ grant, nowSeconds: NOW });
  const revokePlan = planAgentGrantRevocation({ grant, mode: 'revoke' });
  const audit = buildAgentAuditRecord({
    event: 'grant-built',
    identity,
    grant,
    recordedAtSeconds: NOW,
    note: 'Offline example record; no signature, registration, or operation occurred.',
  });
  lines.push(
    `6. Expiry plan: ${expiryPlan.status} (${expiryPlan.secondsUntilExpiry.toString()}s remain). ` +
      `Revoke plan: ${revokePlan.functionName} on ${revokePlan.contractAddress}, caller ${revokePlan.requiredCaller}.`,
    `   Audit record: event=${audit.event}, sponsor=${audit.sponsor}, agent=${audit.agent.agentId}, ` +
      `grantDigest=${audit.grant?.digest}, txHash=${audit.txHash} (none — nothing was sent)`,
    '',
    'AI-agent DApp example OK: identity, envelope subset, dedicated policy, scoped grant,',
    'budget view, lifecycle plans, and audit record all built offline with no keys or transactions.',
  );

  return {
    lines,
    agentId: identity.agentId,
    grantDigest: grant.digest,
    status: view.status,
    cumulativeRemainingWei: view.budget.cumulativeRemainingWei,
    availableAfterReservationsWei: view.budget.availableAfterReservationsWei,
    effectiveMaxNextOperationWei: view.budget.effectiveMaxNextOperationWei,
  };
}

// Resolve symlinks (A-Z S1): invoked through a symlink, argv[1] is
// the link path while import.meta.url is the real path — the
// comparison failed and the example exited 0 having done nothing.
const invokedAsScript =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (invokedAsScript) {
  try {
    for (const line of runAiAgentDappExample().lines) console.log(line);
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
