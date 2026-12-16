/**
 * simulate.ts — Policy simulation / dry-run (Phase 8.5.88 Session 3, S2).
 *
 * Pure local evaluation of "would this sponsored call be accepted under
 * this policy/quota snapshot?" — NO signing, NO broadcast, NO spending,
 * NO network. The caller supplies a snapshot (however they obtained it:
 * inspector reads, a manual fixture, recorded evidence); this module
 * never fetches state and never pretends the snapshot is live. Every
 * result carries the snapshot's provenance and age, and a verdict that
 * would otherwise accept is downgraded to `limited` when the snapshot
 * is stale or a check could not be evaluated from the supplied state.
 *
 * Reserve arithmetic mirrors the ChallengeSponsor `checkPayment`
 * semantics proven in evidence/challenge-sponsor/ (Session 2):
 *   reserve = gasLimit x maxFeePerGas
 *   gasLimit > maxGasLimitPerTx            -> reject (Decision 8)
 *   reserve  > remaining quota             -> reject (Decision 9)
 *   reserve == remaining quota (exact edge)-> accept (Decision 0)
 * The same shape covers GasPass policies (maxGasPerTx / maxSpendPerTx /
 * remaining quota / sponsor budget / daily + window caps / allowlists),
 * where a cap of 0 means unlimited and a remaining read of UNLIMITED
 * (type(uint256).max) means unlimited — mirroring sdk/src/types.ts.
 *
 * Explanation output is explanation-shaped (verdict, boundary,
 * current/limit/remaining, remediation) with types local to this module
 * (`SimulationExplanation` / `SimulationCheck`), designed so the
 * coordinator can reconcile them with S1's quota-explainability types.
 *
 * Malformed input throws the SDK's typed {@link ValidationError} —
 * never a silent accept. A well-formed input that fails a policy bound
 * is a `reject` verdict, not an exception.
 */
import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem';
import { ValidationError } from './errors.js';
import { UNLIMITED } from './types.js';
import {
  MAX_UINT256,
  assertNoUnknownKeys,
  assertNonNegativeBigint,
  assertNonZeroAddress,
  assertPositiveBigint,
} from './validation.js';

/** Default snapshot freshness bound: older than this is labelled stale. */
export const DEFAULT_STALE_AFTER_SECONDS = 60n;
/** Clock-skew allowance for a snapshot timestamped slightly in the future. */
const MAX_CLOCK_SKEW_SECONDS = 300n;

export type SimulationVerdict = 'accept' | 'reject' | 'limited';
export type SimulationCheckStatus = 'pass' | 'fail' | 'unknown';
export type SimulationSnapshotSource = 'live-read' | 'demo' | 'manual' | 'evidence' | 'unknown';

/**
 * Policy/quota state the simulation is evaluated against. Only
 * `maxGasLimit`, `quotaRemainingWei`, `capturedAt` and `source` are
 * required; every omitted optional field makes its check `unknown`
 * (which downgrades an otherwise-accepting verdict to `limited`)
 * rather than silently passing.
 */
export interface SimulationSnapshot {
  /**
   * Which sponsor model the snapshot describes. Boundaries that do not
   * exist in that model (e.g. GasPass daily caps under ChallengeSponsor,
   * the sponsor `paused` flag under a GasPass policy) are not emitted
   * as unknown — they are not applicable, not unevaluated. A field
   * supplied anyway is always evaluated. Default 'gaspass-policy'.
   */
  kind?: 'challenge-sponsor' | 'gaspass-policy' | undefined;
  /** Hard per-tx gas bound (ChallengeSponsor maxGasLimitPerTx / GasPass maxGasPerTx). Must be > 0. */
  maxGasLimit: bigint;
  /** Remaining quota for the wallet, wei. UNLIMITED = unlimited. */
  quotaRemainingWei: bigint;
  /** Unix seconds when this state was captured. */
  capturedAt: bigint;
  /** Where the state came from — carried through to the result verbatim. */
  source: SimulationSnapshotSource;
  /** Block the state was read at, when known. */
  blockNumber?: bigint | undefined;
  /** Per-tx spend cap, wei (0 = unlimited, GasPass semantics). Omit = not evaluated. */
  maxSpendPerTxWei?: bigint | undefined;
  /** Remaining sponsor budget, wei. UNLIMITED = unlimited. Omit = not evaluated. */
  sponsorBudgetRemainingWei?: bigint | undefined;
  /** Remaining daily spend for the wallet, wei. UNLIMITED = unlimited. Omit = not evaluated. */
  dailySpendRemainingWei?: bigint | undefined;
  /** Remaining daily tx count. UNLIMITED = unlimited. Omit = not evaluated. */
  dailyTxRemaining?: bigint | undefined;
  /** Remaining window tx count. UNLIMITED = unlimited. Omit = not evaluated. */
  windowTxRemaining?: bigint | undefined;
  /** Allowlisted targets (empty = nothing allowed, deny-by-default). Omit = not evaluated. */
  allowedTargets?: readonly Address[] | undefined;
  /** Allowlisted 4-byte selectors (empty = nothing allowed). Omit = not evaluated. */
  allowedSelectors?: readonly Hex[] | undefined;
  /** Whether the wallet holds a grant/authorization. Omit = not evaluated. */
  authorized?: boolean | undefined;
  /** Policy lifecycle status. Omit = not evaluated. */
  policyStatus?: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'REVOKED' | undefined;
  /** Policy expiry, unix seconds (0 = no expiry). Omit = not evaluated. */
  policyExpiry?: bigint | undefined;
  /** Sponsor paused flag (ChallengeSponsor `paused`). Omit = not evaluated. */
  paused?: boolean | undefined;
}

export interface SimulatePolicyInput {
  wallet: Address;
  snapshot: SimulationSnapshot;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  target: Address;
  /** 4-byte function selector, e.g. '0xa444f5e9'. */
  selector: Hex;
  /** Call value in wei (default 0). NOT part of the gas reserve; checked against `maxValuePerTxWei` when supplied — a non-zero value with no cap is `unknown`, never a pass. */
  amountWei?: bigint | undefined;
  /** Optional per-tx value cap, wei (0 = no value allowed; omit = value boundary not evaluated). */
  maxValuePerTxWei?: bigint | undefined;
  /** Evaluation time, unix seconds. Defaults to now; inject for deterministic tests. */
  nowSeconds?: bigint | undefined;
  /** Snapshot age beyond this (seconds) is stale. Default {@link DEFAULT_STALE_AFTER_SECONDS}. */
  staleAfterSeconds?: bigint | undefined;
}

/** One evaluated boundary, explanation-shaped for S1 reconciliation. */
export interface SimulationCheck {
  id:
    | 'paused'
    | 'policy-status'
    | 'policy-expiry'
    | 'authorized'
    | 'target-allowlist'
    | 'selector-allowlist'
    | 'gas-limit'
    | 'quota'
    | 'max-spend-per-tx'
    | 'sponsor-budget'
    | 'daily-spend'
    | 'daily-tx-count'
    | 'window-tx-count'
    | 'value';
  status: SimulationCheckStatus;
  /** The boundary being tested, in words. */
  boundary: string;
  /** The value the call presents (gas, wei, count, ...), null when not numeric/unknown. */
  current: bigint | null;
  /** The bound it is tested against, null when unlimited/unknown. */
  limit: bigint | null;
  /** Headroom left after this call (limit - current), null when unlimited/unknown. Negative = shortfall. */
  remaining: bigint | null;
  unit: 'gas' | 'wei' | 'count' | 'none';
  message: string;
  /** Concrete fix when status is 'fail' (or advice when 'unknown'); null when passing cleanly. */
  remediation: string | null;
}

export interface SimulationExplanation {
  verdict: SimulationVerdict;
  /** The binding boundary (first failing check, else first unknown, else the tightest pass). */
  boundary: string;
  current: bigint | null;
  limit: bigint | null;
  remaining: bigint | null;
  remediation: string | null;
  summary: string;
}

export interface SimulationProvenance {
  source: SimulationSnapshotSource;
  capturedAt: bigint;
  blockNumber: bigint | null;
  /** now - capturedAt, clamped at 0 within the clock-skew allowance. */
  ageSeconds: bigint;
  stale: boolean;
  staleAfterSeconds: bigint;
}

export interface SimulationResult {
  /** Always true — this result came from a local dry-run; no transaction was sent. */
  simulation: true;
  verdict: SimulationVerdict;
  /**
   * ChallengeSponsor `checkPayment` decision parity: 0 Approved,
   * 8 GasLimitTooHigh, 9 InsufficientBudget — set only when the verdict
   * is decided by one of those exact boundaries (or a clean accept);
   * null when another GasPass-only boundary decides, so no numeric
   * code is ever invented for a check checkPayment does not have.
   */
  decisionCode: 0 | 8 | 9 | null;
  decisionName: 'Approved' | 'GasLimitTooHigh' | 'InsufficientBudget' | null;
  wallet: Address;
  target: Address;
  selector: Hex;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  amountWei: bigint;
  /** gasLimit x maxFeePerGas — the quota that would be reserved. */
  reserveWei: bigint;
  /** Quota left after reserving (null when quota is unlimited). Negative = shortfall. */
  quotaRemainingAfterWei: bigint | null;
  /** True when reserve exactly equals the remaining quota (the proven exact edge). */
  atQuotaBoundary: boolean;
  /** Largest gasLimit the remaining quota affords at this fee (null when fee is 0 or quota unlimited). */
  maxAffordableGasLimit: bigint | null;
  /** Largest maxFeePerGas the remaining quota affords at this gasLimit (null when quota unlimited). */
  maxAffordableFeePerGas: bigint | null;
  checks: SimulationCheck[];
  explanation: SimulationExplanation;
  provenance: SimulationProvenance;
  warnings: string[];
}

function assertSelector(value: unknown): Hex {
  // Exact length (S2 hunt): size() rounds up, so '0xa444f5e' (7 hex)
  // passed as a 4-byte selector and matched nothing on-chain.
  if (typeof value !== 'string' || !isHex(value) || value.length !== 10) {
    throw new ValidationError(
      // No raw echo (A-Z S1): a credential pasted into this field
      // must not be reflected into logs via message/details.
      `selector must be a 4-byte hex value (0x + 8 hex characters), got: ${typeof value === 'string' ? `a string of length ${value.length}` : typeof value}.`,
      { details: { selector: typeof value === 'string' ? `string(${value.length})` : typeof value } },
    );
  }
  const selector = value.toLowerCase() as Hex;
  // Zero selector (deep hunt): the registry can never allowlist
  // 0x00000000, so an input/snapshot naming it is impossible
  // evidence — it previously produced a false 'accept'.
  if (selector === '0x00000000') {
    throw new ValidationError('selector must not be 0x00000000; no policy can allowlist the zero selector.');
  }
  return selector;
}

function assertOptionalWei(value: unknown, name: string): bigint | undefined {
  if (value === undefined) return undefined;
  const v = assertNonNegativeBigint(value, name);
  if (v > MAX_UINT256) {
    throw new ValidationError(`${name} exceeds uint256, got: ${v.toString()}.`, {
      details: { [name]: v.toString() },
    });
  }
  return v;
}

function assertOptionalBoolean(value: unknown, name: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new ValidationError(`${name} must be a boolean when supplied, got ${typeof value}.`, {
      details: { [name]: value },
    });
  }
  return value;
}

const SOURCES: readonly string[] = ['live-read', 'demo', 'manual', 'evidence', 'unknown'];
const STATUSES: readonly string[] = ['DRAFT', 'ACTIVE', 'PAUSED', 'REVOKED'];

/**
 * Simulate one sponsored call against a policy/quota snapshot.
 * Pure and synchronous: no network, no signing, no state change.
 * Throws {@link ValidationError} on malformed input.
 */
export function simulatePolicy(input: SimulatePolicyInput): SimulationResult {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError(`simulatePolicy expects an input object, got ${typeof input}.`);
  }
  // Typo guard (R25 pattern, S2 integrity): a misspelled optional
  // field must never be silently dropped — `amountWeii` read as
  // amount 0 and `maxValuePerTxWeii` as no cap, so the value check
  // PASSED and the verdict could be `accept` for a call whose real
  // value exceeds the intended cap. Snapshot keys are guarded below
  // for the same reason (a typo there flatters by omission).
  assertNoUnknownKeys(input, 'simulatePolicy input', [
    'wallet',
    'snapshot',
    'gasLimit',
    'maxFeePerGas',
    'target',
    'selector',
    'amountWei',
    'maxValuePerTxWei',
    'nowSeconds',
    'staleAfterSeconds',
  ]);
  const wallet = assertNonZeroAddress(input.wallet, 'wallet');
  const target = assertNonZeroAddress(input.target, 'target');
  const selector = assertSelector(input.selector);
  const gasLimit = assertPositiveBigint(input.gasLimit, 'gasLimit');
  const maxFeePerGas = assertNonNegativeBigint(input.maxFeePerGas, 'maxFeePerGas');
  const amountWei = assertOptionalWei(input.amountWei, 'amountWei') ?? 0n;
  const maxValuePerTxWei = assertOptionalWei(input.maxValuePerTxWei, 'maxValuePerTxWei');
  for (const [name, v] of [
    ['gasLimit', gasLimit],
    ['maxFeePerGas', maxFeePerGas],
  ] as const) {
    if (v > MAX_UINT256) {
      throw new ValidationError(`${name} exceeds uint256, got: ${v.toString()}.`, {
        details: { [name]: v.toString() },
      });
    }
  }
  const reserveWei = gasLimit * maxFeePerGas;
  if (reserveWei > MAX_UINT256) {
    throw new ValidationError(
      `reserve (gasLimit x maxFeePerGas = ${reserveWei.toString()} wei) exceeds uint256 — no on-chain quota could cover it.`,
      { details: { gasLimit: gasLimit.toString(), maxFeePerGas: maxFeePerGas.toString() } },
    );
  }

  const snap = input.snapshot;
  if (snap !== null && typeof snap === 'object' && !Array.isArray(snap)) {
    assertNoUnknownKeys(snap, 'simulatePolicy snapshot', [
      'kind',
      'maxGasLimit',
      'quotaRemainingWei',
      'capturedAt',
      'source',
      'blockNumber',
      'maxSpendPerTxWei',
      'sponsorBudgetRemainingWei',
      'dailySpendRemainingWei',
      'dailyTxRemaining',
      'windowTxRemaining',
      'allowedTargets',
      'allowedSelectors',
      'authorized',
      'policyStatus',
      'policyExpiry',
      'paused',
    ]);
  }
  if (snap === null || typeof snap !== 'object') {
    throw new ValidationError('snapshot is required: simulation evaluates against supplied state, it never fetches it.');
  }
  const maxGasLimit = assertPositiveBigint(snap.maxGasLimit, 'snapshot.maxGasLimit');
  // uint256 bound (bug-hunt 2026-12-16): gasLimit/maxFeePerGas and
  // every wei field were capped, but the snapshot gas bound was not —
  // a >uint256 maxGasLimit is impossible on-chain state and flattered
  // the gas-limit check into a pass no policy could produce.
  if (maxGasLimit > MAX_UINT256) {
    throw new ValidationError(`snapshot.maxGasLimit exceeds uint256, got: ${maxGasLimit.toString()}.`, {
      details: { maxGasLimit: maxGasLimit.toString() },
    });
  }
  const quotaRemainingWei = assertOptionalWei(snap.quotaRemainingWei, 'snapshot.quotaRemainingWei');
  if (quotaRemainingWei === undefined) {
    throw new ValidationError('snapshot.quotaRemainingWei is required (use UNLIMITED for an unlimited quota).');
  }
  const capturedAt = assertNonNegativeBigint(snap.capturedAt, 'snapshot.capturedAt');
  if (!SOURCES.includes(snap.source)) {
    throw new ValidationError(
      `snapshot.source must be one of ${SOURCES.join(', ')}, got: ${typeof snap.source === 'number' ? String(snap.source) : typeof snap.source}. Provenance is never guessed.`,
      { details: { source: snap.source } },
    );
  }
  if (snap.kind !== undefined && snap.kind !== 'challenge-sponsor' && snap.kind !== 'gaspass-policy') {
    throw new ValidationError(`snapshot.kind must be 'challenge-sponsor' or 'gaspass-policy', got: ${typeof snap.kind === 'number' ? String(snap.kind) : typeof snap.kind}.`);
  }
  const kind = snap.kind ?? 'gaspass-policy';
  const blockNumber = assertOptionalWei(snap.blockNumber, 'snapshot.blockNumber');
  const maxSpendPerTxWei = assertOptionalWei(snap.maxSpendPerTxWei, 'snapshot.maxSpendPerTxWei');
  const sponsorBudgetRemainingWei = assertOptionalWei(snap.sponsorBudgetRemainingWei, 'snapshot.sponsorBudgetRemainingWei');
  const dailySpendRemainingWei = assertOptionalWei(snap.dailySpendRemainingWei, 'snapshot.dailySpendRemainingWei');
  const dailyTxRemaining = assertOptionalWei(snap.dailyTxRemaining, 'snapshot.dailyTxRemaining');
  const windowTxRemaining = assertOptionalWei(snap.windowTxRemaining, 'snapshot.windowTxRemaining');
  const policyExpiry = assertOptionalWei(snap.policyExpiry, 'snapshot.policyExpiry');
  const authorized = assertOptionalBoolean(snap.authorized, 'snapshot.authorized');
  const paused = assertOptionalBoolean(snap.paused, 'snapshot.paused');
  if (snap.policyStatus !== undefined && !STATUSES.includes(snap.policyStatus)) {
    throw new ValidationError(`snapshot.policyStatus must be one of ${STATUSES.join(', ')}, got: ${typeof snap.policyStatus === 'number' ? String(snap.policyStatus) : typeof snap.policyStatus}.`);
  }
  let allowedTargets: Address[] | undefined;
  if (snap.allowedTargets !== undefined) {
    if (!Array.isArray(snap.allowedTargets)) {
      throw new ValidationError('snapshot.allowedTargets must be an array of addresses when supplied.');
    }
    allowedTargets = snap.allowedTargets.map((t, i) => {
      if (typeof t !== 'string' || !isAddress(t)) {
        throw new ValidationError(`snapshot.allowedTargets[${i}] is not a valid address (got ${typeof t === 'string' ? `a string of length ${t.length}` : typeof t}).`);
      }
      // Zero target (bug-hunt 2026-12-16): like the zero selector, the
      // zero address can never be an allowlisted call target — naming
      // it is impossible evidence, not a pass. (The input target is
      // already non-zero via assertNonZeroAddress above.)
      if (/^0x0{40}$/i.test(t)) {
        throw new ValidationError(`snapshot.allowedTargets[${i}] must not be the zero address; no policy can allowlist it.`);
      }
      return getAddress(t);
    });
  }
  let allowedSelectors: Hex[] | undefined;
  if (snap.allowedSelectors !== undefined) {
    if (!Array.isArray(snap.allowedSelectors)) {
      throw new ValidationError('snapshot.allowedSelectors must be an array of 4-byte selectors when supplied.');
    }
    allowedSelectors = snap.allowedSelectors.map((s) => assertSelector(s));
  }

  const nowSeconds =
    input.nowSeconds === undefined
      ? BigInt(Math.floor(Date.now() / 1000))
      : assertNonNegativeBigint(input.nowSeconds, 'nowSeconds');
  const staleAfterSeconds =
    input.staleAfterSeconds === undefined
      ? DEFAULT_STALE_AFTER_SECONDS
      : assertNonNegativeBigint(input.staleAfterSeconds, 'staleAfterSeconds');
  if (capturedAt > nowSeconds + MAX_CLOCK_SKEW_SECONDS) {
    throw new ValidationError(
      `snapshot.capturedAt (${capturedAt.toString()}) is in the future relative to nowSeconds (${nowSeconds.toString()}) beyond the ${MAX_CLOCK_SKEW_SECONDS.toString()}s clock-skew allowance — refusing to label future state as fresh.`,
      { details: { capturedAt: capturedAt.toString(), nowSeconds: nowSeconds.toString() } },
    );
  }
  const ageSeconds = capturedAt >= nowSeconds ? 0n : nowSeconds - capturedAt;
  const stale = ageSeconds > staleAfterSeconds;
  const warnings: string[] = [];
  if (capturedAt > nowSeconds) warnings.push('Snapshot timestamp is slightly in the future (within clock-skew allowance); age clamped to 0.');
  if (stale) warnings.push(`Snapshot is stale: captured ${ageSeconds.toString()}s ago (freshness bound ${staleAfterSeconds.toString()}s, source ${snap.source}). State may have changed since.`);
  if (maxFeePerGas === 0n) warnings.push('maxFeePerGas is 0, so the reserve is 0 wei — a real transaction would still need a fee the network accepts; treat this verdict as pricing-limited.');

  const checks: SimulationCheck[] = [];
  const push = (c: SimulationCheck) => checks.push(c);
  const unknown = (
    id: SimulationCheck['id'],
    boundary: string,
    unit: SimulationCheck['unit'],
    field: string,
  ): SimulationCheck => ({
    id,
    status: 'unknown',
    boundary,
    current: null,
    limit: null,
    remaining: null,
    unit,
    message: `Not evaluated: snapshot does not supply ${field}.`,
    remediation: `Supply ${field} in the snapshot to evaluate this boundary.`,
  });
  /** Reserve-vs-remaining check shared by quota / budget / daily-spend. */
  const reserveCheck = (
    id: SimulationCheck['id'],
    boundary: string,
    remainingWei: bigint | undefined,
    field: string,
    failRemediation: string,
  ): SimulationCheck => {
    if (remainingWei === undefined) return unknown(id, boundary, 'wei', field);
    if (remainingWei === UNLIMITED) {
      return { id, status: 'pass', boundary, current: reserveWei, limit: null, remaining: null, unit: 'wei', message: `Reserve ${reserveWei.toString()} wei against an unlimited ${boundary}.`, remediation: null };
    }
    const remaining = remainingWei - reserveWei;
    return remaining >= 0n
      ? { id, status: 'pass', boundary, current: reserveWei, limit: remainingWei, remaining, unit: 'wei', message: remaining === 0n ? `Reserve exactly equals the ${boundary} (exact edge — approved, nothing left after).` : `Reserve ${reserveWei.toString()} wei fits the ${boundary} (${remainingWei.toString()} wei), leaving ${remaining.toString()} wei.`, remediation: null }
      : { id, status: 'fail', boundary, current: reserveWei, limit: remainingWei, remaining, unit: 'wei', message: `Reserve ${reserveWei.toString()} wei exceeds the ${boundary} (${remainingWei.toString()} wei) by ${(-remaining).toString()} wei.`, remediation: failRemediation };
  };
  const countCheck = (
    id: SimulationCheck['id'],
    boundary: string,
    remainingCount: bigint | undefined,
    field: string,
  ): SimulationCheck => {
    if (remainingCount === undefined) return unknown(id, boundary, 'count', field);
    if (remainingCount === UNLIMITED) {
      return { id, status: 'pass', boundary, current: 1n, limit: null, remaining: null, unit: 'count', message: `Unlimited ${boundary}.`, remediation: null };
    }
    return remainingCount >= 1n
      ? { id, status: 'pass', boundary, current: 1n, limit: remainingCount, remaining: remainingCount - 1n, unit: 'count', message: `1 tx against ${remainingCount.toString()} remaining (${boundary}).`, remediation: null }
      : { id, status: 'fail', boundary, current: 1n, limit: remainingCount, remaining: -1n, unit: 'count', message: `No ${boundary} left for this wallet.`, remediation: 'Wait for the count window to reset or ask the sponsor to raise the limit.' };
  };

  // Order mirrors a sponsor's validation order: liveness, authorization,
  // allowlist, gas bound, then money. The gas bound precedes the quota
  // check, matching checkPayment (Decision 8 before Decision 9).
  if (paused === undefined && kind === 'gaspass-policy') { /* not applicable */ }
  else if (paused === undefined) push(unknown('paused', 'sponsor not paused', 'none', 'paused'));
  else push({ id: 'paused', status: paused ? 'fail' : 'pass', boundary: 'sponsor not paused', current: null, limit: null, remaining: null, unit: 'none', message: paused ? 'The sponsor is paused; no sponsorship is approved while paused.' : 'Sponsor is not paused.', remediation: paused ? 'Wait for the sponsor to unpause.' : null });

  if (snap.policyStatus === undefined && kind === 'challenge-sponsor') { /* not applicable */ }
  else if (snap.policyStatus === undefined) push(unknown('policy-status', 'policy ACTIVE', 'none', 'policyStatus'));
  else push({ id: 'policy-status', status: snap.policyStatus === 'ACTIVE' ? 'pass' : 'fail', boundary: 'policy ACTIVE', current: null, limit: null, remaining: null, unit: 'none', message: snap.policyStatus === 'ACTIVE' ? 'Policy is ACTIVE.' : `Policy status is ${snap.policyStatus}, not ACTIVE.`, remediation: snap.policyStatus === 'ACTIVE' ? null : 'The sponsor must activate the policy (a REVOKED policy can never be re-activated).' });

  if (policyExpiry === undefined && kind === 'challenge-sponsor') { /* not applicable */ }
  else if (policyExpiry === undefined) push(unknown('policy-expiry', 'policy not expired', 'none', 'policyExpiry'));
  else {
    const expired = policyExpiry !== 0n && nowSeconds > policyExpiry;
    push({ id: 'policy-expiry', status: expired ? 'fail' : 'pass', boundary: 'policy not expired', current: nowSeconds, limit: policyExpiry === 0n ? null : policyExpiry, remaining: policyExpiry === 0n ? null : policyExpiry - nowSeconds, unit: 'none', message: policyExpiry === 0n ? 'Policy has no expiry.' : expired ? `Policy expired at ${policyExpiry.toString()} (now ${nowSeconds.toString()}).` : `Policy valid through ${policyExpiry.toString()} (now ${nowSeconds.toString()}).`, remediation: expired ? 'The sponsor must create/activate a policy with a later expiry.' : null });
  }

  if (authorized === undefined) push(unknown('authorized', 'wallet authorized', 'none', 'authorized'));
  else push({ id: 'authorized', status: authorized ? 'pass' : 'fail', boundary: 'wallet authorized', current: null, limit: null, remaining: null, unit: 'none', message: authorized ? 'Wallet holds a grant/authorization.' : 'Wallet holds no grant/authorization under this policy.', remediation: authorized ? null : 'The sponsor must grant this wallet quota/authorization first.' });

  if (allowedTargets === undefined) push(unknown('target-allowlist', 'target allowlisted', 'none', 'allowedTargets'));
  else {
    const ok = allowedTargets.some((t) => t.toLowerCase() === target.toLowerCase());
    push({ id: 'target-allowlist', status: ok ? 'pass' : 'fail', boundary: 'target allowlisted', current: null, limit: null, remaining: null, unit: 'none', message: ok ? `Target ${target} is allowlisted.` : allowedTargets.length === 0 ? 'The target allowlist is empty — this policy sponsors no calls (deny-by-default).' : `Target ${target} is not in the allowlist.`, remediation: ok ? null : 'Use an allowlisted target, or ask the sponsor to allowlist this one.' });
  }

  if (allowedSelectors === undefined) push(unknown('selector-allowlist', 'selector allowlisted', 'none', 'allowedSelectors'));
  else {
    const ok = allowedSelectors.includes(selector);
    push({ id: 'selector-allowlist', status: ok ? 'pass' : 'fail', boundary: 'selector allowlisted', current: null, limit: null, remaining: null, unit: 'none', message: ok ? `Selector ${selector} is allowlisted.` : allowedSelectors.length === 0 ? 'The selector allowlist is empty — this policy sponsors no calls (deny-by-default).' : `Selector ${selector} is not in the allowlist.`, remediation: ok ? null : 'Use an allowlisted function, or ask the sponsor to allowlist this selector.' });
  }

  const gasRemaining = maxGasLimit - gasLimit;
  push({
    id: 'gas-limit',
    status: gasRemaining >= 0n ? 'pass' : 'fail',
    boundary: 'gasLimit <= maxGasLimitPerTx',
    current: gasLimit,
    limit: maxGasLimit,
    remaining: gasRemaining,
    unit: 'gas',
    message: gasRemaining >= 0n
      ? `gasLimit ${gasLimit.toString()} is within the per-tx bound ${maxGasLimit.toString()}.`
      : `gasLimit ${gasLimit.toString()} exceeds the per-tx bound ${maxGasLimit.toString()} by ${(-gasRemaining).toString()} gas.`,
    remediation: gasRemaining >= 0n ? null : `Lower gasLimit to at most ${maxGasLimit.toString()}.`,
  });

  const quotaUnlimited = quotaRemainingWei === UNLIMITED;
  const maxAffordableGasLimit = quotaUnlimited || maxFeePerGas === 0n ? null : quotaRemainingWei / maxFeePerGas;
  const maxAffordableFeePerGas = quotaUnlimited ? null : quotaRemainingWei / gasLimit;
  push(reserveCheck(
    'quota',
    'remaining quota',
    quotaRemainingWei,
    'quotaRemainingWei',
    maxAffordableGasLimit !== null && maxAffordableFeePerGas !== null
      ? `Lower gasLimit to at most ${maxAffordableGasLimit.toString()} at this fee, or maxFeePerGas to at most ${maxAffordableFeePerGas.toString()} wei at this gasLimit, or ask the sponsor for more quota.`
      : 'Ask the sponsor for more quota.',
  ));

  if (maxSpendPerTxWei === undefined && kind === 'challenge-sponsor') { /* not applicable */ }
  else if (maxSpendPerTxWei === undefined) push(unknown('max-spend-per-tx', 'reserve <= maxSpendPerTx', 'wei', 'maxSpendPerTxWei'));
  else if (maxSpendPerTxWei === 0n) push({ id: 'max-spend-per-tx', status: 'pass', boundary: 'reserve <= maxSpendPerTx', current: reserveWei, limit: null, remaining: null, unit: 'wei', message: 'maxSpendPerTx is 0 = unlimited (GasPass semantics).', remediation: null });
  else {
    const remaining = maxSpendPerTxWei - reserveWei;
    push({ id: 'max-spend-per-tx', status: remaining >= 0n ? 'pass' : 'fail', boundary: 'reserve <= maxSpendPerTx', current: reserveWei, limit: maxSpendPerTxWei, remaining, unit: 'wei', message: remaining >= 0n ? `Reserve fits maxSpendPerTx, leaving ${remaining.toString()} wei.` : `Reserve exceeds maxSpendPerTx by ${(-remaining).toString()} wei.`, remediation: remaining >= 0n ? null : 'Lower gasLimit or maxFeePerGas so their product fits maxSpendPerTx.' });
  }

  if (sponsorBudgetRemainingWei !== undefined || kind === 'gaspass-policy') push(reserveCheck('sponsor-budget', 'remaining sponsor budget', sponsorBudgetRemainingWei, 'sponsorBudgetRemainingWei', 'Wait for the sponsor to top up the policy budget, or lower gasLimit/maxFeePerGas.'));
  if (dailySpendRemainingWei !== undefined || kind === 'gaspass-policy') push(reserveCheck('daily-spend', 'remaining daily spend', dailySpendRemainingWei, 'dailySpendRemainingWei', 'Wait for the daily window to reset, or lower gasLimit/maxFeePerGas.'));
  if (dailyTxRemaining !== undefined || kind === 'gaspass-policy') push(countCheck('daily-tx-count', 'daily tx count', dailyTxRemaining, 'dailyTxRemaining'));
  if (windowTxRemaining !== undefined || kind === 'gaspass-policy') push(countCheck('window-tx-count', 'window tx count', windowTxRemaining, 'windowTxRemaining'));

  if (maxValuePerTxWei === undefined && amountWei === 0n) {
    push({ id: 'value', status: 'pass', boundary: 'call value (not part of the gas reserve)', current: amountWei, limit: null, remaining: null, unit: 'wei', message: 'Call value is 0 wei; there is no value for a cap to bound.', remediation: null });
  } else if (maxValuePerTxWei === undefined) {
    // A-Z S1: a non-zero call value with no cap supplied previously
    // PASSED, so the verdict could be a clean accept for a call
    // whose value no boundary had evaluated. Like every other
    // omitted optional boundary, it is unknown (verdict limited).
    push({ id: 'value', status: 'unknown', boundary: 'amount <= maxValuePerTx', current: amountWei, limit: null, remaining: null, unit: 'wei', message: `Call value ${amountWei.toString()} wei is not sponsored gas and is excluded from the reserve, but no maxValuePerTxWei cap was supplied to check it against.`, remediation: 'Supply maxValuePerTxWei to evaluate the value boundary.' });
  } else {
    const remaining = maxValuePerTxWei - amountWei;
    push({ id: 'value', status: remaining >= 0n ? 'pass' : 'fail', boundary: 'amount <= maxValuePerTx', current: amountWei, limit: maxValuePerTxWei, remaining, unit: 'wei', message: remaining >= 0n ? 'Call value fits the supplied cap.' : `Call value exceeds the supplied cap by ${(-remaining).toString()} wei.`, remediation: remaining >= 0n ? null : `Lower the call value to at most ${maxValuePerTxWei.toString()} wei.` });
  }

  const firstFail = checks.find((c) => c.status === 'fail');
  const firstUnknown = checks.find((c) => c.status === 'unknown');
  let verdict: SimulationVerdict;
  if (firstFail) verdict = 'reject';
  else if (firstUnknown || stale || maxFeePerGas === 0n) verdict = 'limited';
  else verdict = 'accept';

  let decisionCode: SimulationResult['decisionCode'] = null;
  let decisionName: SimulationResult['decisionName'] = null;
  if (firstFail?.id === 'gas-limit') { decisionCode = 8; decisionName = 'GasLimitTooHigh'; }
  else if (firstFail?.id === 'quota') { decisionCode = 9; decisionName = 'InsufficientBudget'; }
  else if (!firstFail && verdict === 'accept') { decisionCode = 0; decisionName = 'Approved'; }

  const binding = firstFail ?? firstUnknown ?? checks.find((c) => c.id === 'quota') ?? checks[0]!;
  const summary =
    verdict === 'reject'
      ? `Simulation — no transaction sent. REJECT at boundary "${binding.boundary}": ${binding.message}`
      : verdict === 'limited'
        ? `Simulation — no transaction sent. LIMITED: every evaluated boundary passes, but ${stale ? 'the snapshot is stale' : firstUnknown ? `the "${firstUnknown.boundary}" boundary was not evaluated` : 'the fee is 0, so pricing is unproven'}. Reserve would be ${reserveWei.toString()} wei.`
        : `Simulation — no transaction sent. ACCEPT: reserve ${reserveWei.toString()} wei fits every evaluated boundary${quotaUnlimited ? ' (quota unlimited)' : `, leaving ${(quotaRemainingWei - reserveWei).toString()} wei of quota`}.`;

  return {
    simulation: true,
    verdict,
    decisionCode,
    decisionName,
    wallet,
    target,
    selector,
    gasLimit,
    maxFeePerGas,
    amountWei,
    reserveWei,
    quotaRemainingAfterWei: quotaUnlimited ? null : quotaRemainingWei - reserveWei,
    atQuotaBoundary: !quotaUnlimited && reserveWei === quotaRemainingWei,
    maxAffordableGasLimit,
    maxAffordableFeePerGas,
    checks,
    explanation: {
      verdict,
      boundary: binding.boundary,
      current: binding.current,
      limit: binding.limit,
      remaining: binding.remaining,
      remediation: binding.remediation,
      summary,
    },
    provenance: {
      source: snap.source,
      capturedAt,
      blockNumber: blockNumber ?? null,
      ageSeconds,
      stale,
      staleAfterSeconds,
    },
    warnings,
  };
}
