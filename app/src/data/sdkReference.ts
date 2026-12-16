/**
 * sdkReference.ts — the real GasPass SDK surface, for the Developer Hub
 * (Phase 8.5.79, Sergeant 3).
 *
 * Pure data, no network. Every entry below is copied from the SDK
 * source it cites — nothing is invented:
 * - Function names / exports: `sdk/src/index.ts` (+ `client.ts`,
 *   `inspection.ts`, `activation.ts`, `reservation.ts`, `userOp.ts`).
 * - Policy template caps: `sdk/src/activation.ts` POLICY_TEMPLATES
 *   (verbatim values; 0 = UNLIMITED for spend/count caps, "no window"
 *   for windowSeconds; maxGasPerTx must be > 0).
 * - Workflow + cost split: `sdk/INTEGRATION_GUIDE.md`.
 * - Example DApp steps: `sdk/examples/gasless-dapp/demo.ts`
 *   (local Anvil only — chain 31337; it proves the flow against the
 *   real contracts, NOT the bundler transport or anything about
 *   Pharos Atlantic itself).
 * - Error codes: `sdk/src/errors.ts` GasPassErrorCode.
 *
 * The dashboard does NOT depend on the SDK package, so this file is a
 * documented copy, not an import. If the SDK changes, update this
 * file and say so in FRONTEND_CHANGELOG.md.
 */

/** One public SDK function, as the Developer Hub documents it. */
export interface SdkFunction {
  name: string;
  module: string;
  signature: string;
  description: string;
}

/** Core client surface (`sdk/src/client.ts`, `inspection.ts`, `userOp.ts`). */
export const SDK_CORE_FUNCTIONS: readonly SdkFunction[] = [
  {
    name: 'GasPass.init',
    module: 'client.ts',
    signature: 'GasPass.init({ walletClient, policyId, accountAddress, sponsorshipProvider })',
    description:
      'Create the client. sponsorshipProvider must carry the URL of a self-hosted bundler — there is no public bundler for Pharos Atlantic (self-hosted transport live-proven 2026-12-13, op6 tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c); the SDK never claims otherwise.',
  },
  {
    name: 'gasPass.activate',
    module: 'client.ts',
    signature: 'gasPass.activate({ user?, expiry? })',
    description:
      'Authorize a user under the policy (registry authorizeUser). Returns the activation result; the user pays nothing.',
  },
  {
    name: 'gasPass.execute',
    module: 'client.ts',
    signature: 'gasPass.execute({ to, data, value? })',
    description:
      'Submit one sponsored call. Builds the UserOp, signs it, and sends it through the configured bundler. The user pays 0 gas; the sponsor is charged at settlement.',
  },
  {
    name: 'GasPassInspector',
    module: 'inspection.ts',
    signature: 'new GasPassInspector({ publicClient, registryAddress, paymasterAddress, … })',
    description:
      'Reads only, no wallet: policy / quota / stream / entitlement / paymaster / defender reads, advisory evaluateSponsorship, waitForUserOperation and getSpendSettlement for inclusion + settlement.',
  },
  {
    name: 'evaluateSponsorship',
    module: 'inspection.ts',
    signature: 'inspector.evaluateSponsorship({ policyId, user, target, selector, maxGasLimit, gasPrice? })',
    description:
      'Advisory eligibility check (quota, budget, caps, allowlist, liveness) BEFORE submitting anything. An evaluation never substitutes for paymaster validation at inclusion time.',
  },
  {
    name: 'buildUnsignedUserOp / signUnsignedUserOp / buildSignedUserOp',
    module: 'userOp.ts',
    signature: 'buildUnsignedUserOp(…) → signUnsignedUserOp(…) → buildSignedUserOp(…)',
    description:
      'UserOp construction pipeline: encode paymasterAndData, compute validUntil / worst-case cost, pack, and sign. Used directly only when GasPass.execute does not fit.',
  },
  {
    name: 'computeWorstCaseCost',
    module: 'userOp.ts',
    signature: 'computeWorstCaseCost({ maxGasLimit, gasPrice, … })',
    description:
      'Worst-case cost of a UserOp — the amount a pre-reservation must commit (reserve() takes the worst case; the surplus is released at settlement).',
  },
] as const;

/** One-time activation + reusable integration platform (`sdk/src/activation.ts`). */
export const SDK_ACTIVATION_FUNCTIONS: readonly SdkFunction[] = [
  {
    name: 'activateSponsorshipOnce',
    module: 'activation.ts',
    signature: 'activateSponsorshipOnce(config): Promise<ActivationReport>',
    description:
      'Sponsor activates ONCE. Mirrors DeployPerPolicyUnit steps 6–11 (create → fee ceiling → defender derivation → allowlist → authorize → fund → activate). Read-first and idempotent: a step whose on-chain state already matches is skipped. Fail-closed: a failed step throws ActivationError and stops. The report separates one-time activation gas fees vs funded deposit (NOT a cost — still the sponsor’s funds) vs per-tx sponsored costs.',
  },
  {
    name: 'buildPolicyFromTemplate',
    module: 'activation.ts',
    signature: 'buildPolicyFromTemplate(templateName, bindings): CreatePolicyInput',
    description:
      'Build a complete createPolicy input from a named template plus caller-supplied bindings (sponsor, paymaster, allowedTargets, allowedSelectors). Templates carry ONLY numeric caps + flags — bindings are always caller-supplied, so a template can never silently point sponsorship at the wrong contracts.',
  },
  {
    name: 'registerApplication',
    module: 'activation.ts',
    signature: 'registerApplication({ inspector, appName, policyId, accountAddress }): Promise<ApplicationRegistration>',
    description:
      'Off-chain application record (saved as gaspass-app.json). Validates on-chain first: the policy must exist and be ACTIVE and the paymaster live — a registration is never issued for a dead sponsorship. There is NO on-chain app registry contract.',
  },
  {
    name: 'discoverEligiblePolicies',
    module: 'activation.ts',
    signature: 'discoverEligiblePolicies(inspector, { user, target, selector, maxGasLimit, gasPrice?, maxPolicies? })',
    description:
      'Enumerate every policy in the registry (policy IDs are keccak256(abi.encode(registry, nonce)) with dense nonces from 1) and evaluate each one for a user/target/selector, returning only the eligible ones. Bounded by maxPolicies (default 100); hitting the bound throws rather than silently truncating.',
  },
  {
    name: 'requestSponsorship',
    module: 'activation.ts',
    signature: 'requestSponsorship(…): Promise<SponsorshipRequestResult>',
    description:
      'Quota-aware sponsorship request: evaluate eligibility BEFORE submitting anything, and submit only when eligible. An ineligible request throws the evaluation’s typed rejection with the full evaluation in details — no UserOp is built, no bundler is contacted, no quota is consumed.',
  },
  {
    name: 'listPolicyIds',
    module: 'activation.ts',
    signature: 'listPolicyIds(publicClient, registryAddress, { maxPolicies? }): Promise<Hex[]>',
    description:
      'Sequential probe of dense nonces from 1, stopping at the first missing nonce. Throws when the registry holds more than maxPolicies policies.',
  },
] as const;

/** Reservation client surface (`sdk/src/reservation.ts`). */
export const SDK_RESERVATION_FUNCTIONS: readonly SdkFunction[] = [
  {
    name: 'GasPassReservationClient.reserve',
    module: 'reservation.ts',
    signature: 'reserve({ userOpHash, amount, ttl? })',
    description:
      'Pre-reserve the worst-case cost for a UserOp hash. Mandatory on policies with requiresReservation — validation rejects (RESERVATION_REQUIRED) without one. The reserve() gas is paid by the reserver (the sponsor/operator), not the user.',
  },
  {
    name: 'GasPassReservationClient.markValidated / settle / release',
    module: 'reservation.ts',
    signature: 'markValidated(hash) · settle(hash) · release(hash)',
    description:
      'Reservation lifecycle: Pending → Reserved (validation succeeded) → Settled (postOp reconciled: settled + released == reserved, or reserved + shortfall == settled) or Released (freed without settling).',
  },
] as const;

/** Policy template caps — verbatim from `sdk/src/activation.ts` POLICY_TEMPLATES. */
export interface PolicyTemplateRow {
  name: 'demo' | 'conservative' | 'daily-allowance';
  description: string;
  caps: { field: string; value: string }[];
  warning?: string;
}

export const POLICY_TEMPLATES_DOC: readonly PolicyTemplateRow[] = [
  {
    name: 'demo',
    description: 'Loose local-development caps, mirroring the SDK’s own local fixture (sdk/examples/local-deploy.ts step 6).',
    caps: [
      { field: 'maxGasPerTx', value: '1,000,000' },
      { field: 'maxCallGasLimit', value: '300,000' },
      { field: 'maxVerificationGasLimit', value: '500,000' },
      { field: 'maxPreVerificationGas', value: '100,000' },
      { field: 'maxSpendPerTx', value: '1 ETH' },
      { field: 'perUserCap', value: '10 ETH' },
      { field: 'sponsorBudget', value: '100 ETH' },
      { field: 'txCountCap', value: '0 (unlimited)' },
      { field: 'dailyTxLimit', value: '0 (unlimited)' },
      { field: 'dailySpendLimit', value: '0 (unlimited)' },
      { field: 'windowSeconds', value: '0 (no window)' },
      { field: 'maxTxPerWindow', value: '0 (unlimited)' },
      { field: 'requiresReservation', value: 'false' },
      { field: 'expiry', value: '0 (no expiry)' },
    ],
    warning:
      'Never use on a live network. requiresReservation is false, so this template CANNOT be funded through the gated fundPolicy path — the funding gate (FG-8) requires a mandatory-reservation policy.',
  },
  {
    name: 'conservative',
    description: 'Tight first-live-sponsorship caps: small per-tx spend, per-user + daily limits, mandatory pre-reservation.',
    caps: [
      { field: 'maxGasPerTx', value: '1,000,000' },
      { field: 'maxCallGasLimit', value: '300,000' },
      { field: 'maxVerificationGasLimit', value: '500,000' },
      { field: 'maxPreVerificationGas', value: '100,000' },
      { field: 'maxSpendPerTx', value: '0.01 ETH' },
      { field: 'perUserCap', value: '0.1 ETH' },
      { field: 'sponsorBudget', value: '1 ETH' },
      { field: 'txCountCap', value: '1,000' },
      { field: 'dailyTxLimit', value: '10' },
      { field: 'dailySpendLimit', value: '0.01 ETH' },
      { field: 'windowSeconds', value: '3,600 (1 h)' },
      { field: 'maxTxPerWindow', value: '5' },
      { field: 'requiresReservation', value: 'true' },
      { field: 'expiry', value: '0 (no expiry)' },
    ],
    warning:
      'The gas bound (1,000,000) still accommodates the SDK’s standard UserOp gas limits (200k call + 500k verification + 100k preVerification = 800k) — the conservatism is in the SPEND caps, not a gas bound the SDK cannot meet.',
  },
  {
    name: 'daily-allowance',
    description: 'Recurring daily allowance: no lifetime tx-count cap, daily spend/tx limits with a per-window burst guard.',
    caps: [
      { field: 'maxGasPerTx', value: '800,000' },
      { field: 'maxCallGasLimit', value: '300,000' },
      { field: 'maxVerificationGasLimit', value: '400,000' },
      { field: 'maxPreVerificationGas', value: '100,000' },
      { field: 'maxSpendPerTx', value: '0.05 ETH' },
      { field: 'perUserCap', value: '1 ETH' },
      { field: 'sponsorBudget', value: '10 ETH' },
      { field: 'txCountCap', value: '0 (unlimited)' },
      { field: 'dailyTxLimit', value: '50' },
      { field: 'dailySpendLimit', value: '0.05 ETH' },
      { field: 'windowSeconds', value: '86,400 (1 day)' },
      { field: 'maxTxPerWindow', value: '50' },
      { field: 'requiresReservation', value: 'false' },
      { field: 'expiry', value: '0 (no expiry)' },
    ],
  },
] as const;

/** The example DApp walkthrough (`sdk/examples/gasless-dapp/demo.ts`). */
export const GASLESS_DAPP_STEPS: readonly { step: string; detail: string; result: string }[] = [
  {
    step: '1 · Deploy locally',
    detail: 'Deploy the base GasPass system locally (registry, EntryPoint, factory, target) + one BARE per-policy unit for this DApp — on Anvil, chain 31337.',
    result: 'Local system up; no testnet, no private keys beyond Anvil’s public test keys.',
  },
  {
    step: '2 · Sponsor activates once',
    detail: 'activateSponsorshipOnce with the conservative template: create policy → fee ceiling → defender derivation → allowlist → authorize → gated funding (2 ETH) → activate.',
    result: 'Activation fees ~0.00133 ETH (one-time, sponsor wallet); 2 ETH funded deposit (NOT a cost — still the sponsor’s funds).',
  },
  {
    step: '3 · Developer integrates once',
    detail: 'GasPass.init + registerApplication: validates the sponsorship is live and writes the binding to web/config.json for the browser UI (web/index.html).',
    result: 'Application registered; binding saved as gaspass-app.json-compatible config.',
  },
  {
    step: '4 · Discover eligibility',
    detail: 'discoverEligiblePolicies: the user is eligible under exactly the DApp’s policy for foo().',
    result: '1 eligible policy found.',
  },
  {
    step: '5 · Three sponsored calls',
    detail: 'Three repeated sponsored foo() calls through requestSponsorship (quota-aware: eligibility evaluated before anything is submitted). The local submit pre-reserves the worst-case cost (mandatory-reservation policy), submits via a direct handleOps call (the documented local stopgap — no bundler runs locally), and marks the reservation validated.',
    result: '3 sponsored calls, value() = 3; total quota debited ~0.00328 ETH; smart account paid 0 gas.',
  },
] as const;

export const GASLESS_DAPP_PROVES: readonly string[] = [
  'The one-time activation + reusable template + application registration flow works end to end.',
  'An eligible user can perform REPEATED gasless transactions under one activation, with the sponsor charged per transaction and the user charged nothing.',
  'The cost split is real: activation fees once, deposit as funding, per-tx settlement costs afterwards.',
];
export const GASLESS_DAPP_DOES_NOT_PROVE: readonly string[] = [
  'The bundler transport (eth_sendUserOperation, mempool simulation) — no bundler runs locally.',
  'Anything about Pharos Atlantic itself (Anvil is chain 31337; Pharos’s charge-by-gas_limit economics do not apply here).',
];

/** Network configuration for Pharos Atlantic Testnet (verified defaults). */
export const NETWORK_CONFIG = {
  network: 'Pharos Atlantic Testnet',
  chainId: 688689,
  rpcUrl: 'https://atlantic.dplabs-internal.com',
  explorerUrl: 'https://atlantic.pharosscan.xyz',
  entryPoint: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
  nativeCurrency: 'PHRS (18 decimals)',
  bundler: 'NONE — no public ERC-4337 bundler exists for Pharos Atlantic. Self-host Rundler/Alto, or use the direct-handleOps demo path locally. The dashboard performs reads only and never needs a bundler.',
  source: 'app/src/config.ts; docs/BUNDLER.md',
} as const;

/** SDK error codes (`sdk/src/errors.ts` GasPassErrorCode) — the typed
 *  errors the SDK throws. The dashboard’s 35 rejection reasons +
 *  fallback (src/rejections.ts) map 1:1 to a subset of these. */
export const SDK_ERROR_CODES: readonly { code: string; group: string }[] = [
  { code: 'VALIDATION_ERROR', group: 'Client-side' },
  { code: 'CONFIGURATION_ERROR', group: 'Client-side' },
  { code: 'ACTIVATION_ERROR', group: 'Activation' },
  { code: 'POLICY_INACTIVE', group: 'Registry / activation' },
  { code: 'POLICY_NOT_FOUND', group: 'Registry / activation' },
  { code: 'POLICY_EXPIRED', group: 'Registry / activation' },
  { code: 'NOT_SPONSOR_OR_ADMIN', group: 'Registry / activation' },
  { code: 'AUTHORIZATION_EXPIRY_IN_PAST', group: 'Registry / activation' },
  { code: 'PAYMASTER_PAUSED', group: 'Paymaster validation (§2.2)' },
  { code: 'CIRCUIT_BREAKER_TRIPPED', group: 'Paymaster validation (§2.2)' },
  { code: 'USER_NOT_AUTHORIZED', group: 'Paymaster validation (§2.2)' },
  { code: 'ENTITLEMENT_INVALID', group: 'Paymaster validation (§2.2)' },
  { code: 'TARGET_NOT_ALLOWED', group: 'Paymaster validation (§2.2)' },
  { code: 'SELECTOR_NOT_ALLOWED', group: 'Paymaster validation (§2.2)' },
  { code: 'INVALID_EXECUTION_SHAPE', group: 'Paymaster validation (§2.2)' },
  { code: 'INVALID_PAYMASTER_DATA', group: 'Paymaster validation (§2.2)' },
  { code: 'GAS_BOUND_EXCEEDED', group: 'Paymaster validation (§2.2)' },
  { code: 'PM_VERIFICATION_GAS_TOO_LOW', group: 'Paymaster validation (§2.2)' },
  { code: 'PM_POST_OP_GAS_TOO_LOW', group: 'Paymaster validation (§2.2)' },
  { code: 'MAX_SPEND_PER_TX_EXCEEDED', group: 'Paymaster validation (§2.2)' },
  { code: 'QUOTA_EXCEEDED', group: 'Paymaster validation (§2.2)' },
  { code: 'DAILY_SPEND_EXCEEDED', group: 'Paymaster validation (§2.2)' },
  { code: 'SPONSOR_BUDGET_EXHAUSTED', group: 'Paymaster validation (§2.2)' },
  { code: 'RATE_LIMITED', group: 'Paymaster validation (§2.2)' },
  { code: 'STREAM_CANCELLED', group: 'Stream failures' },
  { code: 'STREAM_ERROR', group: 'Stream failures' },
  { code: 'RESERVATION_REQUIRED', group: 'Reservation failures' },
  { code: 'RESERVATION_NOT_CONFIGURED', group: 'Reservation failures' },
  { code: 'RESERVATION_ALREADY_EXISTS', group: 'Reservation failures' },
  { code: 'RESERVATION_NOT_FOUND', group: 'Reservation failures' },
  { code: 'RESERVATION_INVALID_STATUS', group: 'Reservation failures' },
  { code: 'RESERVATION_INVALID_AMOUNT', group: 'Reservation failures' },
  { code: 'RESERVATION_EXPIRY_INVALID', group: 'Reservation failures' },
  { code: 'RESERVATION_NOT_EXPIRED', group: 'Reservation failures' },
  { code: 'RESERVATION_EXCEEDS_MAX_SPEND', group: 'Reservation failures' },
  { code: 'RESERVATION_INSUFFICIENT_QUOTA', group: 'Reservation failures' },
  { code: 'RESERVATION_STREAM_CANCELLED', group: 'Reservation failures' },
  { code: 'RESERVATION_CALLER_NOT_AUTHORIZED', group: 'Reservation failures' },
  { code: 'RESERVATION_ERROR', group: 'Reservation failures' },
  { code: 'PAYMASTER_DEPOSIT_TOO_LOW', group: 'EntryPoint / account' },
  { code: 'PAYMASTER_VALIDATION_EXPIRED', group: 'EntryPoint / account' },
  { code: 'SIGNATURE_ERROR', group: 'EntryPoint / account' },
] as const;

/** Install + quick-start snippets (from `sdk/README.md` / `sdk/INTEGRATION_GUIDE.md`). */
export const INSTALL_SNIPPET = `npm install gaspass-sdk@0.1.34 viem
# or, from this repo:
cd sdk && npm install && npm run build`;

/** CLI shipped in the same npm package (sdk/PREFLIGHT_CLI.md):
 * offline preflight, read-only doctor, sponsor audit. */
export const CLI_SNIPPET = `# Same package, three read-only CLI tools — no wallet, no transaction:
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02  # preflight: accept/reject preview
npx gaspass-sdk doctor                                             # native-sponsor readiness diagnosis
npx gaspass-sdk audit --sponsor <0x-address>                       # sponsor audit (add --json for machine output)`;

export const QUICK_START_SNIPPET = `import { GasPass } from 'gaspass-sdk';

// 1. Sponsor activates ONCE (sdk/src/activation.ts)
import { activateSponsorshipOnce } from 'gaspass-sdk';
const report = await activateSponsorshipOnce({
  publicClient, walletClient, chain: pharosAtlanticChain,
  registryAddress, paymasterAddress,
  template: 'conservative',
  policyBindings: { sponsor, paymaster, allowedTargets, allowedSelectors },
  feeCeiling: 5_000_000_000n,          // 5 gwei — the live deployment value
  fundingAmount: 2_000_000_000_000_000_000n, // 2 ether EntryPoint deposit
});
// report.activationGasFeesWei — one-time, sponsor wallet
// report.fundedDepositWei     — NOT a cost: still the sponsor's funds
// report.depositAfterWei      — what future sponsored txs draw on

// 2. Developer integrates ONCE
const gasPass = GasPass.init({ walletClient, policyId, accountAddress, sponsorshipProvider });

// 3. Eligible users transact gasless, repeatedly
const result = await gasPass.execute({ to: target, data: callData });
// user paid 0 gas; sponsor charged at settlement`;

export const ELIGIBILITY_SNIPPET = `import { discoverEligiblePolicies } from 'gaspass-sdk';

const eligible = await discoverEligiblePolicies(inspector, {
  user, target, selector, maxGasLimit: 800_000n,
});
// eligible: only the policies that CAN sponsor this user/target/selector,
// each with its full evaluation (worst-case cost, quota/budget remaining).
// Advisory only — the paymaster remains the enforcement point.`;
