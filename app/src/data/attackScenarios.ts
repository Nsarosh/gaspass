/**
 * attackScenarios.ts — the Attack Replay Center scenario scripts.
 *
 * Each scenario is a LOCAL SIMULATION, not an on-chain attack and not
 * proof that an attack was prevented on-chain. Running one steps through
 * the same checks the paymaster runs (ARCHITECTURE.md §2.2, in order),
 * shows the decision at the first failing check, the typed rejection
 * reason, and the budget impact. No UserOp is built, nothing is sent,
 * no funds move. Every number below is a scripted demo value, labelled
 * SIMULATION in the UI.
 *
 * Budget impact convention: a UserOp rejected at validation costs the
 * sponsor 0 (never included, never charged). A UserOp that reaches
 * execution and reverts still charges the sponsor for gas up to the
 * revert — on Pharos, the full declared gas limit.
 */

export interface ScenarioValidationStep {
  /** ARCHITECTURE.md §2.2 check number (1–11), or 0 for a postOp/settlement step. */
  check: number;
  label: string;
  result: 'pass' | 'fail';
  detail: string;
}

export interface AttackScenario {
  id: string;
  title: string;
  /** What the attacker tries to achieve. */
  goal: string;
  /** The concrete attempt, as a narrative. */
  attack: string;
  /** Validation steps in §2.2 order; the run stops at the first fail. */
  validation: ScenarioValidationStep[];
  decision: string;
  /** Canonical SDK rejection code (see src/rejections.ts). */
  rejectionCode: string;
  /** What the sponsor was actually charged in this scenario. */
  budgetImpact: string;
  /** What the sponsor WOULD have paid if validation had passed. */
  worstCaseAvoided: string;
  /** The contract behaviour this demonstrates (source reference). */
  reference: string;
}

export const ATTACK_SCENARIOS: AttackScenario[] = [
  {
    id: 'cancelled-stream-fallback',
    title: 'Cancelled stream fallback attempt',
    goal: 'Spend quota from a stream that was cancelled after validation, hoping postOp silently falls back to the base ledger.',
    attack:
      'Attacker links a stream, gets a UserOp validated against it, then cancels the stream before the bundler includes the op — betting postOp will debit the base ledger instead.',
    validation: [
      { check: 1, label: 'Paymaster liveness / circuit breaker', result: 'pass', detail: 'Paymaster live, defender not halted.' },
      { check: 3, label: 'Policy exists and is active', result: 'pass', detail: 'Policy ACTIVE, unexpired.' },
      { check: 4, label: 'User authorized', result: 'pass', detail: 'Authorization live at validation time.' },
      { check: 5, label: 'Entitlement re-check', result: 'pass', detail: 'NFT balance present at validation time.' },
      { check: 8, label: 'Per-user quota (base + stream)', result: 'pass', detail: 'Stream accrued 2.00 PHRS covers the worst-case cost 0.42 PHRS.' },
      { check: 0, label: 'postOp settlement (after inclusion)', result: 'fail', detail: 'Stream was cancelled in the validation→inclusion window. postOp re-validates the pinned stream, sees isStreamCancelled, and reverts StreamDebitFailed instead of debiting base.' },
    ],
    decision:
      'REJECTED at settlement (R-1). The EntryPoint retries postOp once; the retry reverts again — cancellation is terminal.',
    rejectionCode: 'STREAM_CANCELLED',
    budgetImpact:
      'EntryPoint gas charge still applies (limit-based, 0.42 PHRS worst case) — but the spend is recorded in NEITHER ledger. Loud failure, never a silent base-ledger absorption.',
    worstCaseAvoided:
      'Without the R-1 fix, the base ledger would have silently absorbed the full 0.42 PHRS — quota the sponsor never authorized against the stream.',
    reference: 'ARCHITECTURE.md §2.5 (R-1) · GasPassPaymaster StreamDebitFailed',
  },
  {
    id: 'expired-entitlement',
    title: 'Expired entitlement',
    goal: 'Spend sponsorship with a GasPassNFT whose expiry has passed.',
    attack:
      'Attacker holds token #1 for the policy, but the token expired yesterday. They submit a sponsored UserOp hoping the paymaster checks the balance only.',
    validation: [
      { check: 1, label: 'Paymaster liveness / circuit breaker', result: 'pass', detail: 'Paymaster live, defender not halted.' },
      { check: 3, label: 'Policy exists and is active', result: 'pass', detail: 'Policy ACTIVE, unexpired.' },
      { check: 4, label: 'User authorized', result: 'pass', detail: 'Authorization live (expiry in 30 days).' },
      { check: 5, label: 'Entitlement re-check', result: 'fail', detail: 'Registry checkEntitlement reads the CURRENT token state: balance 1, but tokenExpiry passed — entitlement invalid.' },
    ],
    decision: 'REJECTED at validation step 5. The UserOp is never included.',
    rejectionCode: 'ENTITLEMENT_INVALID',
    budgetImpact: '0 PHRS — rejected before execution; the sponsor was never charged.',
    worstCaseAvoided: '0.31 PHRS worst-case cost that would have been charged if the expired entitlement had been accepted.',
    reference: 'ARCHITECTURE.md §2.2 step 5 · GasPassPaymaster EntitlementInvalid',
  },
  {
    id: 'wrong-token',
    title: 'Wrong token',
    goal: 'Spend sponsorship holding a GasPassNFT for a different policy / token id.',
    attack:
      'Attacker holds token #7 (a different policy entitlement) and submits a UserOp under a policy that requires token #1, hoping any GasPassNFT counts.',
    validation: [
      { check: 1, label: 'Paymaster liveness / circuit breaker', result: 'pass', detail: 'Paymaster live, defender not halted.' },
      { check: 3, label: 'Policy exists and is active', result: 'pass', detail: 'Policy ACTIVE, unexpired.' },
      { check: 4, label: 'User authorized', result: 'pass', detail: 'Authorization live at validation time.' },
      { check: 5, label: 'Entitlement re-check', result: 'fail', detail: 'Balance of the REQUIRED token #1 is 0. Token #7 is irrelevant — the registry checks the policy token id, not any token.' },
    ],
    decision: 'REJECTED at validation step 5. Possession of a different token never satisfies the entitlement.',
    rejectionCode: 'ENTITLEMENT_INVALID',
    budgetImpact: '0 PHRS — rejected before execution; the sponsor was never charged.',
    worstCaseAvoided: '0.31 PHRS worst-case cost.',
    reference: 'ARCHITECTURE.md §2.2 step 5 · GasPassRegistry checkEntitlement',
  },
  {
    id: 'quota-exhaustion',
    title: 'Quota exhaustion',
    goal: 'Drain a user quota, then keep submitting UserOps hoping one slips through.',
    attack:
      'Attacker already spent their full 50 PHRS per-user cap. They submit another UserOp priced at 0.42 PHRS worst case, hoping the quota check uses expected gas instead of the limit.',
    validation: [
      { check: 1, label: 'Paymaster liveness / circuit breaker', result: 'pass', detail: 'Paymaster live, defender not halted.' },
      { check: 3, label: 'Policy exists and is active', result: 'pass', detail: 'Policy ACTIVE, unexpired.' },
      { check: 4, label: 'User authorized', result: 'pass', detail: 'Authorization live.' },
      { check: 5, label: 'Entitlement re-check', result: 'pass', detail: 'Entitlement valid.' },
      { check: 6, label: 'Target + selector allowlist', result: 'pass', detail: 'Target and selector allowlisted.' },
      { check: 7, label: 'Per-transaction gas bound', result: 'pass', detail: 'Total declared gas 1,900,000 ≤ maxGasPerTx 2,000,000.' },
      { check: 8, label: 'Per-user quota', result: 'fail', detail: 'Worst-case cost 0.42 PHRS (limit-based) exceeds remaining quota 0.00 PHRS (base 0 + stream accrued 0).' },
    ],
    decision:
      'REJECTED at validation step 8. Validation only checks quota — it never deducts — so a validated-but-never-included op cannot consume quota; the overshoot race is bounded by one maxSpendPerTx.',
    rejectionCode: 'QUOTA_EXCEEDED',
    budgetImpact: '0 PHRS — rejected before execution; the sponsor was never charged.',
    worstCaseAvoided: '0.42 PHRS that would have been charged to the sponsor and the user quota if the check had passed.',
    reference: 'ARCHITECTURE.md §2.2 step 8 · GasPassPaymaster InsufficientQuota',
  },
  {
    id: 'per-tx-cap-violation',
    title: 'Per-transaction spending cap violation',
    goal: 'Get the sponsor to pay for one oversized transaction by declaring huge gas limits.',
    attack:
      'Attacker sets callGasLimit to 1,900,000 with maxFeePerGas high enough that the worst-case cost is 0.85 PHRS — above the policy maxSpendPerTx of 0.50 PHRS — betting the paymaster trusts the SDK estimate.',
    validation: [
      { check: 1, label: 'Paymaster liveness / circuit breaker', result: 'pass', detail: 'Paymaster live, defender not halted.' },
      { check: 3, label: 'Policy exists and is active', result: 'pass', detail: 'Policy ACTIVE, unexpired.' },
      { check: 4, label: 'User authorized', result: 'pass', detail: 'Authorization live.' },
      { check: 5, label: 'Entitlement re-check', result: 'pass', detail: 'Entitlement valid.' },
      { check: 6, label: 'Target + selector allowlist', result: 'pass', detail: 'Target and selector allowlisted.' },
      { check: 7, label: 'Per-transaction gas bound', result: 'pass', detail: 'Total declared gas 2,000,000 = maxGasPerTx 2,000,000 (at the bound, not over it).' },
      { check: 8, label: 'Per-user quota / spend bound', result: 'fail', detail: 'Worst-case cost 0.85 PHRS exceeds maxSpendPerTx 0.50 PHRS. Quota is reserved by gas_limit × maxFeePerGas (settlement is gasUsed-based), so the bound is priced on declared limits, not an estimate.' },
    ],
    decision:
      'REJECTED at validation step 8 (spend bound). The paymaster never trusts the SDK to enforce the bound — it re-checks declared limits itself.',
    rejectionCode: 'MAX_SPEND_PER_TX_EXCEEDED',
    budgetImpact: '0 PHRS — rejected before execution; the sponsor was never charged.',
    worstCaseAvoided: '0.85 PHRS in a single transaction — 0.35 PHRS above the per-tx cap the sponsor underwrote.',
    reference: 'ARCHITECTURE.md §2.2 steps 7–8 · GasPassPaymaster MaxSpendPerTxExceeded',
  },
  {
    id: 'postop-accounting-budget',
    title: 'postOp accounting + budget exhaustion',
    goal: 'Spend past the sponsor budget by exploiting the settlement gap between what the EntryPoint charges and what postOp records.',
    attack:
      'Attacker submits UserOps while the sponsor budget is nearly exhausted, hoping the ~39% postOp-gas gap (measured on the local anvil run: event 929,895,893,752,742 wei vs settled 566,010,136,140,533 wei) lets spend slip past the budget check unrecorded.',
    validation: [
      { check: 1, label: 'Paymaster liveness / circuit breaker', result: 'pass', detail: 'Paymaster live, defender not halted.' },
      { check: 3, label: 'Policy exists and is active', result: 'pass', detail: 'Policy ACTIVE, unexpired.' },
      { check: 4, label: 'User authorized', result: 'pass', detail: 'Authorization live.' },
      { check: 5, label: 'Entitlement re-check', result: 'pass', detail: 'Entitlement valid.' },
      { check: 6, label: 'Target + selector allowlist', result: 'pass', detail: 'Target and selector allowlisted.' },
      { check: 7, label: 'Per-transaction gas bound', result: 'pass', detail: 'Declared gas within maxGasPerTx.' },
      { check: 8, label: 'Per-user quota', result: 'pass', detail: 'Remaining quota covers the worst-case cost.' },
      { check: 9, label: 'Sponsor global budget', result: 'fail', detail: 'Worst-case cost 0.42 PHRS exceeds remaining sponsor budget 0.10 PHRS. The budget check runs on the worst case BEFORE execution, so the settlement gap cannot create headroom.' },
    ],
    decision:
      'REJECTED at validation step 9. The gap matters the other way: for INCLUDED ops, postOp records less than the EntryPoint charged, so budgets must carry a margin — the dashboard reports both numbers (event cost vs settled cost) rather than hiding the gap.',
    rejectionCode: 'SPONSOR_BUDGET_EXHAUSTED',
    budgetImpact: '0 PHRS — rejected before execution; the sponsor was never charged.',
    worstCaseAvoided:
      '0.42 PHRS against a 0.10 PHRS remaining budget. Note the residual bound: the validation-vs-inclusion race can still overshoot by up to one maxSpendPerTx.',
    reference: 'ARCHITECTURE.md §2.2 step 9 + §2.5 · GasPassPaymaster InsufficientBudget · sdk/README.md settlement gap',
  },
];

/** Step labels for the replay flow header. */