/**
 * @pharos-gaspass/sdk — GasPass gas sponsorship on Pharos Atlantic
 * Testnet (chain ID 688689).
 *
 * Public surface:
 * - Core client: `GasPass.init({ walletClient, policyId, accountAddress,
 *   sponsorshipProvider })`, `gasPass.activate({ user?, expiry? })`,
 *   `gasPass.execute({ to, data, value? })`.
 * - Inspection surface (reads only, no wallet): `GasPassInspector` —
 *   policy / quota / stream / entitlement / paymaster / defender reads
 *   and advisory `evaluateSponsorship`; `waitForUserOperation` /
 *   `getSpendSettlement` for UserOp inclusion + settlement.
 * - Policy simulation / dry-run (`simulatePolicy`, sdk/SIMULATION.md):
 *   pure local verdict + explanation against a supplied snapshot —
 *   no signing, no broadcast, no spending.
 * - Quota explainability (`explainChallengeSponsorDecision`,
 *   `explainGasPassRejection`, `explainSimulation`, sdk/EXPLAINABILITY.md):
 *   one structured accept/reject/limited/inconclusive explanation with
 *   triggered boundary, current vs limit, remaining quota, reserve
 *   arithmetic, window/reset timing, remediation, provenance and the
 *   raw code preserved. Unknown codes/values stay unknown — never
 *   invented, never rendered as zero.
 * - Receipt reconciliation (`reconcileReceipt`, sdk/RECONCILE.md):
 *   offline-first verdict (reconciled/mismatch/ambiguous/inconclusive)
 *   across submission, bundler, chain receipt, and accounting/quota
 *   evidence — bundler success alone never reconciles.
 * - Native rail doctor/verify (`diagnoseNativeSponsorship` +
 *   `fetchNativeDoctorReads`, `verifyNativeSponsoredTx`,
 *   sdk/NATIVE_DOCTOR.md): read-only diagnosis of the type-0x53
 *   sponsored path (locked balance, registry cap, budget, allowlist,
 *   checkPayment preview — missing reads stay unknown) and pure
 *   offline verification of a native sponsored tx (sender delta
 *   exactly 0 wei; status-0 boundary txs can still verify).
 * - Typed errors (`GasPassError` + subclasses, `GasPassErrorCode`) and
 *   `decodeSponsorshipError` for mapping any failure to a typed error.
 * - Agent-scoped sponsorship (`registerAgentIdentity`,
 *   `buildDedicatedAgentPolicy`, `buildAgentScopedGrant`,
 *   `buildAgentBudgetView`, docs/AGENT_SCOPED_SPONSORSHIP.md):
 *   dedicated-policy-per-agent workflow — distinct agent identity,
 *   subset-of-sponsor permissions, EIP-712 scoped grant binding
 *   chain/EntryPoint/paymaster/policy/target/selector/expiry/nonce/
 *   cumulative maxCost, budget view, revoke/expiry plans, audit
 *   records. Pure/offline: no keys, no signing, no transactions.
 * - Smart Sponsorship Policy Optimizer (`optimizeSponsorshipPolicy`,
 *   sdk/POLICY_OPTIMIZER.md): recommendation-only quota/cap tuning from
 *   observed usage via the forecast engine — pure/offline, never
 *   auto-modifies a limit, owner approval always required.
 * - Sponsor risk indicators (`assessSponsorRisk`, sdk/SPONSOR_RISK.md):
 *   explainable per-indicator risk levels from supplied evidence only —
 *   no numeric reputation score, missing evidence is UNKNOWN, and
 *   overall `low` requires complete evidence.
 * - EIP-5792 wallet path (`sendSponsoredCalls`,
 *   `waitForSponsoredCalls`, `checkPaymasterServiceSupport`,
 *   sdk/WALLET_SEND_CALLS.md): app-side `wallet_sendCalls` helper
 *   pointing the user's ERC-4337 wallet at a hosted ERC-7677
 *   paymaster service — capability check first, no silent
 *   unsponsored fallback, status polling by batch id.
 * - Config types + verified Atlantic defaults (`PHAROS_ATLANTIC_CHAIN_ID`,
 *   `ENTRYPOINT_V07_ADDRESS`, `pharosAtlanticChain`).
 *
 * Naming note — `UserOperationReceipt`: this package exports exactly one
 * symbol under that name, the bundler JSON-RPC receipt shape from
 * `bundler.ts` (also available as the unambiguous alias
 * `GasPassUserOperationReceipt`). viem exports a different type under the
 * same name (from `viem/account-abstraction`); the SDK does NOT
 * re-export viem's — import it from viem directly if you need it.
 *
 * There is no public bundler for Pharos Atlantic: `sponsorshipProvider`
 * must carry the URL of a self-hosted bundler (Rundler/Alto) — see
 * docs/BUNDLER.md. The SDK never claims otherwise.
 */
export { GasPass } from './client.js';
export type { ActivateOptions, ActivateResult, ExecuteOptions } from './client.js';
export {
  DEFAULT_VALIDITY_WINDOW_SECONDS,
  ENTRYPOINT_V07_ADDRESS,
  MAX_VALIDITY_WINDOW_SECONDS,
  MIN_VALIDITY_WINDOW_SECONDS,
  PAYMASTER_POST_OP_GAS_FLOOR,
  PAYMASTER_VERIFICATION_GAS_FLOOR,
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_ATLANTIC_EXPLORER_URL,
  PHAROS_ATLANTIC_RPC_URL,
  SENDER_CREATOR_V07_ADDRESS,
  pharosAtlanticChain,
  resolveConfig,
} from './config.js';
export type { GasPassInitConfig, ResolvedGasPassConfig, SponsorshipProviderConfig } from './config.js';
export {
  AccountFundingError,
  ActivationError,
  BundlerError,
  CircuitBreakerTrippedError,
  ConfigurationError,
  decodeSponsorshipError,
  sanitizeErrorText,
  EntitlementInvalidError,
  GasBoundExceededError,
  GasPassError,
  GasPassErrorCode,
  InvalidExecutionError,
  InvalidPaymasterDataError,
  MaxSpendPerTxExceededError,
  NotAuthorizedCallerError,
  PaymasterDepositTooLowError,
  PaymasterGasFloorError,
  PaymasterPausedError,
  PaymasterValidationExpiredError,
  PolicyInactiveError,
  QuotaExceededError,
  RateLimitedError,
  ReplayDetectedError,
  ReservationAlreadyExistsError,
  ReservationAmountError,
  ReservationCallerNotAuthorizedError,
  ReservationError,
  ReservationExpiryError,
  ReservationInvalidStatusError,
  ReservationNotConfiguredError,
  ReservationNotFoundError,
  ReservationRequiredError,
  SelectorNotAllowedError,
  SignatureError,
  SponsorBudgetExhaustedError,
  StreamCancelledError,
  StreamError,
  TargetNotAllowedError,
  UserNotAuthorizedError,
  UserOpRevertedError,
  UserOpTimeoutError,
  ValidationError,
} from './errors.js';
export {
  assertWithinPolicyCaps,
  buildSignedUserOp,
  buildUnsignedUserOp,
  computeValidUntil,
  computeWorstCaseCost,
  decodePaymasterData,
  encodePaymasterAndData,
  encodePaymasterData,
  packUserOperation,
  signUnsignedUserOp,
} from './userOp.js';
export type { ExecuteResult, PreReservationHooks, SignedUserOperation, UnsignedUserOperation } from './userOp.js';
export {
  DEFAULT_RESERVATION_TTL_SECONDS,
  GasPassReservationClient,
  MAX_RESERVATION_TTL_SECONDS,
  ReservationStatus,
  readLinkedStreamId,
  resolveReservationAddress,
} from './reservation.js';
export {
  DEFAULT_MAX_POLICIES,
  POLICY_TEMPLATES,
  activateSponsorshipOnce,
  applicationRegistrationToJson,
  buildPolicyFromTemplate,
  discoverEligiblePolicies,
  listPolicyIds,
  parseApplicationRegistration,
  registerApplication,
  requestSponsorship,
} from './activation.js';
export type {
  ActivationReport,
  ActivationStep,
  ActivationStepStatus,
  ApplicationRegistration,
  CreatePolicyInput,
  DiscoveredPolicy,
  PolicyBindings,
  PolicyTemplate,
  PolicyTemplateCaps,
  PolicyTemplateName,
  RegisterApplicationArgs,
  RequestSponsorshipArgs,
  SponsorActivationConfig,
  SponsorshipRequestResult,
} from './activation.js';
export type { Reservation, ReservationClientConfig, ReserveOptions, SweepResult } from './reservation.js';
export {
  ZERO_STREAM_ID,
  checkpointLinkedStream,
  readStreamControllerAddress,
} from './stream.js';
export type { CheckpointLinkedStreamConfig, LinkedStreamCheckpoint } from './stream.js';
export type { ExecuteCall } from './validation.js';
export {
  BundlerClient,
  classifyBundlerError,
  DEFAULT_BUNDLER_REQUEST_TIMEOUT_MS,
  decodeBundlerError,
  MAX_BUNDLER_RESPONSE_BYTES,
  MAX_RETRY_AFTER_MS,
  parseRetryAfterMs,
} from './bundler.js';
export type {
  BundlerClientOptions,
  BundlerErrorCategory,
  BundlerErrorClassification,
  BundlerUserOperation,
  EstimatedGas,
  GasPassUserOperationReceipt,
  BundlerIdentityExpectation,
  ReceiptPollOptions,
  UserOperationByHash,
  UserOperationReceipt,
} from './bundler.js';
export { buildPaymasterServiceCapability, createPaymasterRpcHandler } from './paymasterRpc.js';
export type {
  PaymasterRpcConfig,
  PaymasterRpcResponse,
  PaymasterRpcResult,
  PaymasterRpcUserOperation,
} from './paymasterRpc.js';
export {
  assessPaymasterServiceSupport,
  buildSponsoredSendCallsParams,
  checkPaymasterServiceSupport,
  getSponsoredCallsStatus,
  MAX_SPONSORED_CALLS_ID_LENGTH,
  sendSponsoredCalls,
  showSponsoredCallsStatus,
  waitForSponsoredCalls,
} from './walletSendCalls.js';
export type {
  Eip1193Provider,
  GetSponsoredCallsStatusOptions,
  PaymasterServiceAssessment,
  PaymasterServiceSupport,
  SponsoredCall,
  SponsoredCallsState,
  SponsoredCallsStatus,
  SponsoredSendCallsOptions,
  WaitForSponsoredCallsOptions,
  WalletSendCallsParams,
} from './walletSendCalls.js';
export { GasPassInspector, inspectionConfigFromProvider, ZERO_ADDRESS, ZERO_BYTES32 } from './inspection.js';
export {
  getTopologyPreset,
  LEGACY_SCOPE_BLIND_DEPRECATION,
  resetLegacyScopeBlindWarnings,
  TOPOLOGY_NAMES,
  TOPOLOGY_PRESETS,
  TOPOLOGY_PROTECTION_MATRIX,
  topologyUseWarnings,
  warnLegacyScopeBlindRead,
} from './topology.js';
export type {
  GasPassTopologyName,
  GasPassTopologyPreset,
  GasPassTopologyProtectionRow,
  TopologyProtectionState,
} from './topology.js';
export type { ResolvedInspectionConfig } from './inspection.js';
export { getSpendSettlement, USER_OPERATION_EVENT, USEROP_RECEIPT_TIMEOUT_CODE, waitForUserOperation } from './status.js';
export type { SpendSettlement, WaitForUserOperationOptions } from './status.js';
export { isUnlimitedValue, POLICY_STATUS_NAMES, UNLIMITED } from './types.js';
export { DEFAULT_STALE_AFTER_SECONDS, simulatePolicy } from './simulate.js';
export type {
  SimulatePolicyInput,
  SimulationCheck,
  SimulationCheckStatus,
  SimulationExplanation,
  SimulationProvenance,
  SimulationResult,
  SimulationSnapshot,
  SimulationSnapshotSource,
  SimulationVerdict,
} from './simulate.js';
export {
  CHALLENGE_SPONSOR_DECISIONS,
  explainChallengeSponsorDecision,
  explainGasPassRejection,
  explainSimulation,
  formatQuotaExplanation,
  isKnownChallengeSponsorDecision,
} from './explain.js';
export type {
  BoundaryExplanation,
  BoundaryStatus,
  ExplainChallengeSponsorInput,
  ExplainGasPassRejectionInput,
  ExplainProvenanceInput,
  ExplainSimulationOptions,
  ExplainWindowInput,
  ExplanationConfidence,
  ExplanationProvenance,
  ExplanationRemediation,
  ExplanationWindow,
  KnownChallengeSponsorDecision,
  QuotaExplanation,
  QuotaOutcome,
  QuotaPosition,
  RawOutcome,
  ReserveExplanation,
} from './explain.js';
export { isReconciled, QUOTA_RESERVED_TOPIC0, reconcileReceipt, SPEND_SETTLED_TOPIC0 } from './reconcile.js';
export type {
  ReconcileAccountingInput,
  ReconcileBundlerInput,
  ReconcileBundlerReceiptInput,
  ReconcileChainReceiptInput,
  ReconcileCheck,
  ReconcileCheckStatus,
  ReconcileEventInput,
  ReconcileI1Input,
  ReconcileInput,
  ReconcileOptions,
  ReconcileOutcome,
  ReconcileReceiptStatus,
  ReconcileRequirements,
  ReconcileResult,
  ReconcileSettlementInput,
  ReconcileStatusInput,
  ReconcileSubmissionInput,
  ReconcileSubmissionKind,
  ReconcileSubmissionOutcome,
  ReconcileSuccessInput,
  ReconcileVerdict,
  ReconcileWeiInput,
} from './reconcile.js';
export {
  diagnoseNativeSponsorship,
  fetchNativeDoctorReads,
  formatNativeDoctorReport,
} from './nativeDoctor.js';
export type {
  FetchNativeDoctorReadsArgs,
  NativeDoctorCheck,
  NativeDoctorCheckId,
  NativeDoctorCheckStatus,
  NativeDoctorOverall,
  NativeDoctorReads,
  NativeDoctorReport,
} from './nativeDoctor.js';
export {
  formatNativeSponsoredTxVerification,
  verifyNativeSponsoredTx,
} from './nativeVerify.js';
export type {
  NativeSponsoredTxCheck,
  NativeSponsoredTxEvidence,
  NativeSponsoredTxVerification,
  NativeSponsoredTxVerdict,
} from './nativeVerify.js';
export type {
  Authorization,
  DefenderStatus,
  Entitlement,
  EvaluateSponsorshipArgs,
  GasPassConfig,
  PaymasterInfo,
  Policy,
  PolicyInspection,
  PolicyStatus,
  PollingConfig,
  PostOpModeName,
  Quota,
  ScopedCall,
  SponsoredTransactionStatus,
  SponsorshipChecklist,
  SponsorshipEvaluation,
  SponsorshipResult,
  Stream,
  StreamInspection,
  UserOperationStatus,
} from './types.js';

export {
  AGENT_SCOPED_GRANT_DOMAIN_NAME,
  AGENT_SCOPED_GRANT_DOMAIN_VERSION,
  AGENT_SCOPED_GRANT_TYPES,
  AGENT_SCOPED_GRANT_TYPE_STRING,
  assertAgentGrantBinding,
  assertAgentPermissionSubset,
  assertDistinctAgentIdentity,
  buildAgentAuditRecord,
  buildAgentBudgetView,
  buildAgentScopedGrant,
  buildDedicatedAgentPolicy,
  checkAgentPermissionSubset,
  planAgentGrantExpiry,
  planAgentGrantRevocation,
  registerAgentIdentity,
  verifyAgentGrantBinding,
} from './agentSponsorship.js';
export type {
  AgentAuditEvent,
  AgentAuditOperation,
  AgentAuditRecord,
  AgentBudgetView,
  AgentBudgetViewArgs,
  AgentGrantBindingCheck,
  AgentGrantBindingExpectation,
  AgentGrantBindingMismatch,
  AgentGrantCallDescriptor,
  AgentGrantExpiryPlan,
  AgentGrantRevocationArgs,
  AgentGrantStatus,
  AgentIdentity,
  AgentIdentityInput,
  AgentPermissionRequest,
  AgentScopedGrant,
  AgentScopedGrantDomain,
  AgentScopedGrantMessage,
  AgentSubsetCheck,
  AgentSubsetViolation,
  BuildAgentAuditRecordArgs,
  BuildAgentScopedGrantArgs,
  DedicatedAgentPolicyArgs,
  DedicatedAgentPolicyPlan,
  SponsorPermissionEnvelope,
} from './agentSponsorship.js';

export {
  DEFAULT_ALERT_THRESHOLDS_BPS,
  SECONDS_PER_DAY,
  forecastSponsorshipRunway,
  formatRunwayForecast,
} from './forecast.js';
export type {
  ForecastSponsorshipRunwayInput,
  RunwayAlert,
  RunwayBurnBasis,
  RunwayConfidence,
  RunwayStatus,
  SponsorshipRunwayForecast,
  SponsorshipSpendSample,
} from './forecast.js';

export { assessQuotaCapChange, formatQuotaCapChange } from './quotaCapGuard.js';
export type {
  QuotaCapChangeAssessment,
  QuotaCapChangeInput,
  QuotaCapChangeVerdict,
} from './quotaCapGuard.js';

export {
  DEFAULT_BINDING_REJECTION_BPS,
  DEFAULT_OPTIMIZER_HEADROOM_BPS,
  DEFAULT_OPTIMIZER_HORIZON_DAYS,
  DEFAULT_PER_USER_HEADROOM_BPS,
  formatPolicyOptimization,
  optimizeSponsorshipPolicy,
} from './policyOptimizer.js';
export type {
  CurrentPolicyLimits,
  OptimizeSponsorshipPolicyInput,
  PolicyField,
  PolicyRecommendation,
  RecommendationAction,
  SponsorshipPolicyOptimization,
} from './policyOptimizer.js';

export {
  SPONSOR_RISK_INDICATOR_IDS,
  SPONSOR_RISK_THRESHOLDS,
  assessSponsorRisk,
  formatSponsorRiskAssessment,
} from './sponsorRisk.js';
export type {
  AssessSponsorRiskInput,
  SponsorRiskAssessment,
  SponsorRiskIndicator,
  SponsorRiskIndicatorId,
  SponsorRiskLevel,
  SponsorRiskProvenance,
} from './sponsorRisk.js';
