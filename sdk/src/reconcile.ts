/**
 * reconcile.ts — offline receipt reconciliation verifier (Phase 8.5.88 S4).
 *
 * Purpose: given evidence the caller already holds — what was submitted,
 * what a bundler claimed, what a chain receipt shows, and how quota /
 * balances moved — decide whether those pieces agree with each other.
 *
 * This module is deliberately offline-first and pure: it performs NO
 * network calls, NO signing, and NO chain reads. The caller fetches the
 * chain receipt (e.g. `eth_getTransactionReceipt` / EntryPoint logs via
 * their own RPC) and passes it in. That boundary matters for trust:
 * reconciliation proves the supplied pieces are mutually consistent; it
 * does not prove the supplied chain receipt is genuine. See
 * sdk/RECONCILE.md.
 *
 * Trust rules (never weakened):
 * - A bundler/SDK success claim alone is NEVER sufficient for
 *   `reconciled`; a matching chain receipt is required.
 * - Missing/unknown evidence yields `inconclusive` (or `ambiguous` for an
 *   unresolved ambiguous submission), never a fabricated `reconciled`.
 * - Present-but-malformed evidence (success: "false", garbage status,
 *   negative cost, wrong hash, duplicate settlement, ...) is a `fail`
 *   check and yields `mismatch`.
 * - An inner-call revert is not an inclusion failure: a UserOp with
 *   `success: false` inside a successful `handleOps` transaction, and a
 *   ChallengeSponsor transaction with receipt status 0 that still
 *   reserved quota, can both reconcile when that outcome was expected
 *   and the accounting agrees.
 *
 * All wei amounts accept bigint, a safe-integer number, a decimal string,
 * or a 0x hex string (raw JSON-RPC quantities), so callers can pass
 * evidence JSON verbatim. Anything else is malformed evidence.
 */
import type { UserOperationReceipt } from './bundler.js';
import type { SpendSettlement } from './status.js';

/** Topic0 of ChallengeSponsor `QuotaReserved` (evidence/challenge-sponsor/verification.json). */
export const QUOTA_RESERVED_TOPIC0 =
  '0x4efe7c07b1c032b2c32c584cfba83ea44201aebdfc312825258a9961cceba599';
/** Topic0 of GasPass paymaster `SpendSettled` (see status.ts SPEND_SETTLED_EVENT). */
export const SPEND_SETTLED_TOPIC0 =
  '0xda6661277ee8dabf7c0b77a3d5444906f8a17687226eb50da9c073ecb8ea6216';

export type ReconcileVerdict = 'reconciled' | 'mismatch' | 'ambiguous' | 'inconclusive';
export type ReconcileCheckStatus = 'pass' | 'fail' | 'unknown' | 'skipped';
export type ReconcileReceiptStatus = 'success' | 'reverted';
export type ReconcileSubmissionKind = 'userOperation' | 'directTransaction';
export type ReconcileSubmissionOutcome =
  | 'accepted'
  | 'pending'
  | 'rejected'
  | 'timeout'
  | 'ambiguous'
  | 'unknown';

/** Wei/gas quantity as supplied by a caller: bigint preferred, raw RPC forms accepted. */
export type ReconcileWeiInput = bigint | number | string;
/** Boolean claim as supplied; only a real boolean is valid evidence. */
export type ReconcileSuccessInput = boolean | string | number;
/** Receipt status as supplied: 'success'/'reverted', 0/1, '0x0'/'0x1', '0'/'1'. */
export type ReconcileStatusInput = string | number | bigint;

export interface ReconcileSubmissionInput {
  kind?: ReconcileSubmissionKind | string | undefined;
  userOpHash?: string | undefined;
  transactionHash?: string | undefined;
  sender?: string | undefined;
  nonce?: ReconcileWeiInput | undefined;
  /** How submission ended from the caller's viewpoint. 'timeout'/'ambiguous' = outcome unknown at submit time. */
  outcome?: ReconcileSubmissionOutcome | string | undefined;
  /** Expected inner-call success (UserOp) / expected call success, if the caller has an expectation. */
  expectedSuccess?: ReconcileSuccessInput | undefined;
  /** Expected transaction receipt status, if the caller has an expectation. */
  expectedReceiptStatus?: ReconcileStatusInput | undefined;
  /** Expected quota reserve (ChallengeSponsor: reserve kept even on revert). */
  expectedReserveWei?: ReconcileWeiInput | undefined;
  /** Expected quota debit (quotaBefore - quotaAfter), if known. */
  expectedQuotaDebitWei?: ReconcileWeiInput | undefined;
}

export interface ReconcileBundlerReceiptInput {
  transactionHash?: string | undefined;
  status?: ReconcileStatusInput | undefined;
  blockNumber?: ReconcileWeiInput | undefined;
  gasUsed?: ReconcileWeiInput | undefined;
}

/**
 * Bundler claim. Accepts the SDK's parsed {@link UserOperationReceipt}
 * shape as well as raw bundler JSON (hex quantities, status '0x0'/'0x1').
 */
export interface ReconcileBundlerInput {
  userOpHash?: string | undefined;
  sender?: string | undefined;
  nonce?: ReconcileWeiInput | undefined;
  success?: ReconcileSuccessInput | undefined;
  actualGasCostWei?: ReconcileWeiInput | undefined;
  /** Alias used by UserOperationReceipt / UserOperationEvent. */
  actualGasCost?: ReconcileWeiInput | undefined;
  actualGasUsed?: ReconcileWeiInput | undefined;
  logs?: readonly unknown[] | undefined;
  receipt?: ReconcileBundlerReceiptInput | null | undefined;
}

export interface ReconcileEventInput {
  /** Decoded event name, e.g. 'QuotaReserved', 'SpendSettled', 'UserOperationEvent'. */
  name?: string | undefined;
  address?: string | undefined;
  topic0?: string | undefined;
  topics?: readonly string[] | undefined;
  transactionHash?: string | undefined;
  userOpHash?: string | undefined;
  sender?: string | undefined;
  user?: string | undefined;
  nonce?: ReconcileWeiInput | undefined;
  success?: ReconcileSuccessInput | undefined;
  reservedWei?: ReconcileWeiInput | undefined;
  remainingWei?: ReconcileWeiInput | undefined;
  actualGasCostWei?: ReconcileWeiInput | undefined;
  actualGasCost?: ReconcileWeiInput | undefined;
  streamPortionWei?: ReconcileWeiInput | undefined;
  streamPortion?: ReconcileWeiInput | undefined;
  basePortionWei?: ReconcileWeiInput | undefined;
  basePortion?: ReconcileWeiInput | undefined;
  postOpGasReserveCostWei?: ReconcileWeiInput | undefined;
  postOpGasReserveCost?: ReconcileWeiInput | undefined;
  settledCostWei?: ReconcileWeiInput | undefined;
  mode?: string | number | undefined;
}

export interface ReconcileChainReceiptInput {
  transactionHash?: string | undefined;
  userOpHash?: string | undefined;
  /** Transaction receipt status ('success'/'reverted' or raw 0x0/0x1). */
  status?: ReconcileStatusInput | undefined;
  /** Inner-call success (UserOperationEvent.success), when known. Distinct from tx status. */
  success?: ReconcileSuccessInput | undefined;
  blockNumber?: ReconcileWeiInput | undefined;
  gasUsed?: ReconcileWeiInput | undefined;
  effectiveGasPriceWei?: ReconcileWeiInput | undefined;
  feeWei?: ReconcileWeiInput | undefined;
  actualGasCostWei?: ReconcileWeiInput | undefined;
  actualGasCost?: ReconcileWeiInput | undefined;
  sender?: string | undefined;
  nonce?: ReconcileWeiInput | undefined;
  /** Raw receipt logs (JSON-RPC shape) and/or decoded events. Either satisfies log evidence. */
  logs?: readonly unknown[] | undefined;
  events?: readonly ReconcileEventInput[] | undefined;
}

export interface ReconcileSettlementInput {
  userOpHash?: string | undefined;
  transactionHash?: string | undefined;
  user?: string | undefined;
  mode?: string | number | undefined;
  actualGasCostWei?: ReconcileWeiInput | undefined;
  actualGasCost?: ReconcileWeiInput | undefined;
  streamPortionWei?: ReconcileWeiInput | undefined;
  streamPortion?: ReconcileWeiInput | undefined;
  basePortionWei?: ReconcileWeiInput | undefined;
  basePortion?: ReconcileWeiInput | undefined;
  postOpGasReserveCostWei?: ReconcileWeiInput | undefined;
  postOpGasReserveCost?: ReconcileWeiInput | undefined;
  settledCostWei?: ReconcileWeiInput | undefined;
}

/** GasPass I1 realised-side identity inputs: actualGasCost + unspent/base portion = settledCost. */
export interface ReconcileI1Input {
  actualGasCostWei?: ReconcileWeiInput | undefined;
  actualGasCost?: ReconcileWeiInput | undefined;
  unspentReserveWei?: ReconcileWeiInput | undefined;
  /** Caller-asserted second addend alias (base/unspent portion) for the I1 identity. */
  basePortionWei?: ReconcileWeiInput | undefined;
  settledCostWei?: ReconcileWeiInput | undefined;
  settledCost?: ReconcileWeiInput | undefined;
}

export interface ReconcileAccountingInput {
  quotaBeforeWei?: ReconcileWeiInput | undefined;
  quotaAfterWei?: ReconcileWeiInput | undefined;
  expectedQuotaDebitWei?: ReconcileWeiInput | undefined;
  reserveWei?: ReconcileWeiInput | undefined;
  senderBalanceBeforeWei?: ReconcileWeiInput | undefined;
  senderBalanceAfterWei?: ReconcileWeiInput | undefined;
  expectedSenderDeltaWei?: ReconcileWeiInput | undefined;
  sponsorBalanceBeforeWei?: ReconcileWeiInput | undefined;
  sponsorBalanceAfterWei?: ReconcileWeiInput | undefined;
  expectedSponsorDeltaWei?: ReconcileWeiInput | undefined;
  feeWei?: ReconcileWeiInput | undefined;
  settlements?: readonly (ReconcileSettlementInput | SpendSettlement)[] | undefined;
  i1?: ReconcileI1Input | undefined;
}

export interface ReconcileRequirements {
  /** Default true. Without a chain receipt the verdict can never be 'reconciled'. */
  chainReceipt?: boolean | undefined;
  /** Default true when a chain receipt is supplied: logs/events evidence must be present. */
  logs?: boolean | undefined;
  /** Default true when a bundler claim is supplied: its logs array must be present and non-empty. */
  bundlerLogs?: boolean | undefined;
  /** Default false. When true, quota before/after evidence is required. */
  accounting?: boolean | undefined;
  /** Default false. When true, at least one settlement record is required. */
  settlement?: boolean | undefined;
}

export interface ReconcileOptions {
  requirements?: ReconcileRequirements | undefined;
  expectedEventNames?: readonly string[] | undefined;
  expectedLogTopics?: readonly string[] | undefined;
  expectedLogAddresses?: readonly string[] | undefined;
  /**
   * How to derive the expected quota debit from a settlement when no
   * explicit expectedQuotaDebitWei is given. Default: do not derive
   * (GasPass quota may move by basePortion only when a stream absorbs
   * the rest, so guessing would fabricate mismatches/reconciliations).
   */
  quotaDebitSource?: 'basePortion' | 'settledCost' | 'reserve' | undefined;
}

export interface ReconcileInput {
  submission: ReconcileSubmissionInput;
  bundler?: ReconcileBundlerInput | UserOperationReceipt | null | undefined;
  chainReceipt?: ReconcileChainReceiptInput | null | undefined;
  accounting?: ReconcileAccountingInput | null | undefined;
  options?: ReconcileOptions | undefined;
}

export interface ReconcileCheck {
  id: string;
  status: ReconcileCheckStatus;
  detail: string;
  expected?: string;
  actual?: string;
}

export interface ReconcileOutcome {
  transactionHash: string | null;
  userOpHash: string | null;
  receiptStatus: ReconcileReceiptStatus | null;
  /** Inner-call success when evidenced by chain/bundler, else null. */
  success: boolean | null;
}

export interface ReconcileResult {
  verdict: ReconcileVerdict;
  summary: string;
  checks: ReconcileCheck[];
  failedChecks: ReconcileCheck[];
  unknownChecks: ReconcileCheck[];
  outcome: ReconcileOutcome;
}

// ---------------------------------------------------------------------------
// Parsing helpers (non-throwing: malformed evidence is data, not an exception)
// ---------------------------------------------------------------------------

type Parsed<T> = { kind: 'missing' } | { kind: 'invalid' } | { kind: 'value'; value: T };
const MISSING: Parsed<never> = { kind: 'missing' };
const INVALID: Parsed<never> = { kind: 'invalid' };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function field(obj: Record<string, unknown> | null, ...names: string[]): unknown {
  if (obj === null) return undefined;
  for (const n of names) {
    if (obj[n] !== undefined && obj[n] !== null) return obj[n];
  }
  return undefined;
}

const MAX_UINT256 = (1n << 256n) - 1n;

function parseWei(v: unknown): Parsed<bigint> {
  if (v === undefined || v === null) return MISSING;
  // On-chain quantities are uint256; a magnitude above that cannot
  // exist as evidence (deltas may be negative, hence the absolute
  // bound). Fix-all 2026-12-16 L3.
  const bounded = (n: bigint): Parsed<bigint> =>
    n > MAX_UINT256 || n < -MAX_UINT256 ? INVALID : { kind: 'value', value: n };
  if (typeof v === 'bigint') return bounded(v);
  if (typeof v === 'number') {
    return Number.isSafeInteger(v) ? bounded(BigInt(v)) : INVALID;
  }
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^-?\d+$/.test(s) || /^-?0x[0-9a-fA-F]+$/.test(s)) {
      try {
        return bounded(BigInt(s));
      } catch {
        return INVALID;
      }
    }
    return INVALID;
  }
  return INVALID;
}

function parseHash(v: unknown): Parsed<string> {
  if (v === undefined || v === null) return MISSING;
  if (typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v)) {
    return { kind: 'value', value: v.toLowerCase() };
  }
  return INVALID;
}

function parseAddress(v: unknown): Parsed<string> {
  if (v === undefined || v === null) return MISSING;
  if (typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v)) {
    return { kind: 'value', value: v.toLowerCase() };
  }
  return INVALID;
}

function parseSuccess(v: unknown): Parsed<boolean> {
  if (v === undefined || v === null) return MISSING;
  // Strict: "false"/"true"/0/1 are malformed claims, never coerced.
  return typeof v === 'boolean' ? { kind: 'value', value: v } : INVALID;
}

function parseStatus(v: unknown): Parsed<ReconcileReceiptStatus> {
  if (v === undefined || v === null) return MISSING;
  if (v === 'success' || v === '0x1' || v === '1' || v === 1 || v === 1n) {
    return { kind: 'value', value: 'success' };
  }
  if (v === 'reverted' || v === '0x0' || v === '0' || v === 0 || v === 0n) {
    return { kind: 'value', value: 'reverted' };
  }
  return INVALID;
}

function show(v: unknown): string {
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'string') return v.length > 80 ? `${v.slice(0, 80)}…` : v;
  if (v === undefined) return 'missing';
  try {
    return String(v);
  } catch {
    return typeof v;
  }
}

// ---------------------------------------------------------------------------
// Event extraction (decoded events + raw logs, incl. known-topic decoding)
// ---------------------------------------------------------------------------

interface ExtractedEvent {
  name: string | null;
  address: string | null;
  topic0: string | null;
  transactionHash: Parsed<string>;
  userOpHash: Parsed<string>;
  sender: Parsed<string>;
  nonce: Parsed<bigint>;
  success: Parsed<boolean>;
  reservedWei: Parsed<bigint>;
  remainingWei: Parsed<bigint>;
  actualGasCost: Parsed<bigint>;
  settlement: ReconcileSettlementInput | null;
  /** Present-but-malformed field names; malformed evidence is a fail. */
  malformed: string[];
}

function wordAt(data: unknown, index: number): Parsed<bigint> {
  if (typeof data !== 'string' || !/^0x(?:[0-9a-fA-F]{64})+$/.test(data)) return INVALID;
  const word = data.slice(2 + index * 64, 2 + (index + 1) * 64);
  if (word.length !== 64) return INVALID;
  return { kind: 'value', value: BigInt(`0x${word}`) };
}

function topicAddress(topic: unknown): Parsed<string> {
  if (typeof topic !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(topic)) return INVALID;
  // An indexed address topic is zero-padded; garbage in the high
  // 12 bytes is malformed evidence, not an address (fix-all L3).
  if (!/^0{24}$/.test(topic.slice(2, 26))) return INVALID;
  return { kind: 'value', value: `0x${topic.slice(26).toLowerCase()}` };
}

function extractDecodedEvent(raw: unknown): ExtractedEvent | null {
  if (!isRecord(raw)) return null;
  const topics = Array.isArray(raw['topics']) ? raw['topics'] : [];
  const name = typeof raw['name'] === 'string' ? raw['name'] : null;
  const topic0Raw = raw['topic0'] ?? topics[0];
  const topic0 = typeof topic0Raw === 'string' ? topic0Raw.toLowerCase() : null;
  const isSettlement = name === 'SpendSettled' || topic0 === SPEND_SETTLED_TOPIC0;
  const ev: ExtractedEvent = {
    name: name ?? (topic0 === QUOTA_RESERVED_TOPIC0 ? 'QuotaReserved' : isSettlement ? 'SpendSettled' : null),
    address: parseAddress(raw['address']).kind === 'value' ? (parseAddress(raw['address']) as { value: string }).value : null,
    topic0,
    transactionHash: parseHash(raw['transactionHash']),
    userOpHash: parseHash(raw['userOpHash']),
    sender: parseAddress(field(raw, 'sender', 'user')),
    nonce: parseWei(raw['nonce']),
    success: parseSuccess(raw['success']),
    reservedWei: parseWei(raw['reservedWei']),
    remainingWei: parseWei(raw['remainingWei']),
    actualGasCost: parseWei(field(raw, 'actualGasCostWei', 'actualGasCost')),
    settlement: isSettlement ? (raw as ReconcileSettlementInput) : null,
    malformed: [],
  };
  // Present-but-malformed fields are failed evidence, never silently
  // dropped to "missing" (which would let garbage reconcile).
  const bad = (label: string, parsed: Parsed<unknown>): void => {
    if (parsed.kind === 'invalid') ev.malformed.push(label);
    else if (parsed.kind === 'value' && typeof parsed.value === 'bigint' && parsed.value < 0n) {
      ev.malformed.push(label);
    }
  };
  if (raw['name'] !== undefined && name === null) ev.malformed.push('name');
  if (topic0Raw !== undefined && topic0Raw !== null && parseHash(topic0Raw).kind !== 'value') {
    ev.malformed.push('topic0');
  }
  if (ev.name === null && topic0 === null) ev.malformed.push('name/topic0 (unnamed event)');
  bad('address', parseAddress(raw['address']));
  bad('transactionHash', ev.transactionHash);
  bad('userOpHash', ev.userOpHash);
  bad('sender', ev.sender);
  bad('nonce', ev.nonce);
  bad('success', ev.success);
  bad('reservedWei', ev.reservedWei);
  bad('remainingWei', ev.remainingWei);
  bad('actualGasCost', ev.actualGasCost);
  return ev;
}

function extractRawLog(raw: unknown): ExtractedEvent | null {
  if (!isRecord(raw)) return null;
  const topics = Array.isArray(raw['topics']) ? raw['topics'] : [];
  const topic0 = typeof topics[0] === 'string' ? topics[0].toLowerCase() : null;
  const base: ExtractedEvent = {
    name: null,
    address: parseAddress(raw['address']).kind === 'value' ? (parseAddress(raw['address']) as { value: string }).value : null,
    topic0,
    transactionHash: parseHash(raw['transactionHash']),
    userOpHash: MISSING,
    sender: MISSING,
    nonce: MISSING,
    success: MISSING,
    reservedWei: MISSING,
    remainingWei: MISSING,
    actualGasCost: MISSING,
    settlement: null,
    malformed: [],
  };
  if (topic0 === QUOTA_RESERVED_TOPIC0) {
    // QuotaReserved(address indexed sender, uint256 indexed nonce, uint256 reserved, uint256 remaining)
    base.name = 'QuotaReserved';
    base.sender = topicAddress(topics[1]);
    base.nonce = typeof topics[2] === 'string' && /^0x[0-9a-fA-F]{64}$/.test(topics[2])
      ? { kind: 'value', value: BigInt(topics[2]) }
      : INVALID;
    base.reservedWei = wordAt(raw['data'], 0);
    base.remainingWei = wordAt(raw['data'], 1);
  } else if (topic0 === SPEND_SETTLED_TOPIC0) {
    // SpendSettled(bytes32 indexed policyId, address indexed user, bytes32 indexed userOpHash,
    //              uint8 mode, uint256 actualGasCost, uint256 streamPortion,
    //              uint256 basePortion, uint256 postOpGasReserveCost)
    base.name = 'SpendSettled';
    base.sender = topicAddress(topics[2]);
    base.userOpHash = parseHash(topics[3]);
    const mode = wordAt(raw['data'], 0);
    const actual = wordAt(raw['data'], 1);
    const stream = wordAt(raw['data'], 2);
    const basePortion = wordAt(raw['data'], 3);
    const reserve = wordAt(raw['data'], 4);
    base.settlement = {
      ...(base.userOpHash.kind === 'value' ? { userOpHash: base.userOpHash.value } : {}),
      ...(mode.kind === 'value' ? { mode: Number(mode.value) } : {}),
      ...(actual.kind === 'value' ? { actualGasCostWei: actual.value } : {}),
      ...(stream.kind === 'value' ? { streamPortionWei: stream.value } : {}),
      ...(basePortion.kind === 'value' ? { basePortionWei: basePortion.value } : {}),
      ...(reserve.kind === 'value' ? { postOpGasReserveCostWei: reserve.value } : {}),
    };
  }
  if (base.name !== null) {
    const fields: Array<[string, Parsed<unknown>]> = [
      ['sender', base.sender],
      ['nonce', base.nonce],
      ['userOpHash', base.userOpHash],
      ['reservedWei', base.reservedWei],
      ['remainingWei', base.remainingWei],
    ];
    for (const [label, parsed] of fields) {
      if (parsed.kind === 'invalid') base.malformed.push(label);
    }
    if (base.name === 'SpendSettled' && wordAt(raw['data'], 4).kind === 'invalid') {
      base.malformed.push('data (expected 5 words)');
    }
    if (base.name === 'QuotaReserved' && wordAt(raw['data'], 1).kind === 'invalid') {
      base.malformed.push('data (expected 2 words)');
    }
  }
  return base;
}

// ---------------------------------------------------------------------------
// Main verifier
// ---------------------------------------------------------------------------

/**
 * Reconcile one submission against bundler claim, chain receipt, and
 * accounting evidence. Pure and offline; never throws on malformed
 * JSON-shaped evidence — malformation is reported as failed checks.
 * (Hostile objects with throwing getters/Proxies are caller bugs,
 * not evidence, and may still throw.)
 */
export function reconcileReceipt(input: ReconcileInput): ReconcileResult {
  const checks: ReconcileCheck[] = [];
  const add = (
    id: string,
    status: ReconcileCheckStatus,
    detail: string,
    expected?: string,
    actual?: string,
  ): void => {
    checks.push({
      id,
      status,
      detail,
      ...(expected !== undefined ? { expected } : {}),
      ...(actual !== undefined ? { actual } : {}),
    });
  };

  if (!isRecord(input) || !isRecord(input['submission'])) {
    add('input.shape', 'fail', 'Input must be an object with a submission record.');
    return finish(checks, { transactionHash: null, userOpHash: null, receiptStatus: null, success: null }, false);
  }

  // Unknown-key typo guard (A-Z S1): closed SDK shapes only —
  // input/submission/options/requirements/accounting. A typo such
  // as requirements { accouting: true } or input { accouting: ... }
  // was silently dropped, so the requirement/evidence vanished and
  // the verdict could still be 'reconciled'. Raw evidence shapes
  // (bundler claim, chain receipt, logs/events) legitimately carry
  // extra RPC fields and are NOT guarded here.
  const unknownKeys = (
    obj: Record<string, unknown>,
    label: string,
    allowed: readonly string[],
  ): void => {
    for (const key of Object.keys(obj)) {
      if (!allowed.includes(key)) {
        add(
          'options.shape',
          'fail',
          `${label} has unknown key "${key}" (allowed: ${allowed.join(', ')}); refusing to silently ignore it — check for a typo.`,
        );
      }
    }
  };
  unknownKeys(input as unknown as Record<string, unknown>, 'input', [
    'submission', 'bundler', 'chainReceipt', 'accounting', 'options',
  ]);
  unknownKeys(input.submission as unknown as Record<string, unknown>, 'submission', [
    'kind', 'userOpHash', 'transactionHash', 'sender', 'nonce', 'outcome',
    'expectedSuccess', 'expectedReceiptStatus', 'expectedReserveWei',
    'expectedQuotaDebitWei',
  ]);
  if (isRecord(input.options)) {
    unknownKeys(input.options as unknown as Record<string, unknown>, 'options', [
      'requirements', 'expectedEventNames', 'expectedLogTopics',
      'expectedLogAddresses', 'quotaDebitSource',
    ]);
    if (isRecord(input.options.requirements)) {
      unknownKeys(
        input.options.requirements as unknown as Record<string, unknown>,
        'options.requirements',
        ['chainReceipt', 'logs', 'bundlerLogs', 'accounting', 'settlement'],
      );
    }
  }
  if (isRecord(input.accounting)) {
    unknownKeys(input.accounting as unknown as Record<string, unknown>, 'accounting', [
      'quotaBeforeWei', 'quotaAfterWei', 'expectedQuotaDebitWei', 'reserveWei',
      'senderBalanceBeforeWei', 'senderBalanceAfterWei', 'expectedSenderDeltaWei',
      'sponsorBalanceBeforeWei', 'sponsorBalanceAfterWei', 'expectedSponsorDeltaWei',
      'feeWei', 'settlements', 'i1',
    ]);
    if (isRecord(input.accounting.i1)) {
      unknownKeys(input.accounting.i1 as unknown as Record<string, unknown>, 'accounting.i1', [
        'actualGasCostWei', 'actualGasCost', 'unspentReserveWei',
        'basePortionWei', 'settledCostWei', 'settledCost',
      ]);
    }
    if (Array.isArray(input.accounting.settlements)) {
      for (const entry of input.accounting.settlements) {
        if (isRecord(entry)) {
          // ReconcileSettlementInput + SpendSettlement fields.
          unknownKeys(entry as unknown as Record<string, unknown>, 'accounting.settlements[]', [
            'userOpHash', 'transactionHash', 'user', 'mode',
            'actualGasCostWei', 'actualGasCost', 'streamPortionWei', 'streamPortion',
            'basePortionWei', 'basePortion', 'postOpGasReserveCostWei',
            'postOpGasReserveCost', 'settledCostWei', 'policyId', 'blockNumber',
          ]);
        }
      }
    }
  }

  const submission = input.submission as unknown as Record<string, unknown>;
  const bundler = isRecord(input.bundler) ? (input.bundler as unknown as Record<string, unknown>) : null;
  const chain = isRecord(input.chainReceipt) ? (input.chainReceipt as unknown as Record<string, unknown>) : null;
  const accounting = isRecord(input.accounting) ? (input.accounting as unknown as Record<string, unknown>) : null;
  const options: ReconcileOptions = isRecord(input.options) ? input.options : {};
  if (input.options !== undefined && !isRecord(input.options)) {
    add('options.shape', 'fail', 'options is not an object; malformed options are not silently ignored.');
  }
  const reqRaw: Record<string, unknown> = isRecord(options.requirements)
    ? (options.requirements as Record<string, unknown>)
    : {};
  if (options.requirements !== undefined && !isRecord(options.requirements)) {
    add('options.shape', 'fail', 'options.requirements is not an object.');
  }
  const reqFlag = (name: string, fallback: boolean): boolean => {
    const v = reqRaw[name];
    if (v === undefined) return fallback;
    if (typeof v !== 'boolean') {
      add('options.shape', 'fail', `options.requirements.${name} is not a boolean; using the fail-closed default.`);
      return fallback;
    }
    return v;
  };
  const req: Required<ReconcileRequirements> = {
    chainReceipt: reqFlag('chainReceipt', true),
    logs: reqFlag('logs', true),
    bundlerLogs: reqFlag('bundlerLogs', true),
    accounting: reqFlag('accounting', false),
    settlement: reqFlag('settlement', false),
  };
  if (
    options.quotaDebitSource !== undefined &&
    options.quotaDebitSource !== 'basePortion' &&
    options.quotaDebitSource !== 'settledCost' &&
    options.quotaDebitSource !== 'reserve'
  ) {
    add('options.shape', 'fail', `Unknown quotaDebitSource: ${show(options.quotaDebitSource)}.`);
  }
  // Expectation lists: arrays of strings only. A bare string must not
  // be iterated per character, and non-string entries must not throw.
  const stringList = (value: unknown, name: string): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      add('options.shape', 'fail', `options.${name} is not an array of strings.`);
      return [];
    }
    const out: string[] = [];
    for (const entry of value) {
      if (typeof entry === 'string') out.push(entry);
      else add('options.shape', 'fail', `options.${name} contains a non-string entry.`);
    }
    return out;
  };
  const expectedNames = stringList(options.expectedEventNames, 'expectedEventNames');
  const expectedTopics = stringList(options.expectedLogTopics, 'expectedLogTopics').map((t) =>
    t.toLowerCase(),
  );
  const expectedAddresses = stringList(
    options.expectedLogAddresses,
    'expectedLogAddresses',
  ).map((a) => a.toLowerCase());

  const kind = typeof submission['kind'] === 'string' ? submission['kind'] : null;
  if (kind !== null && kind !== 'userOperation' && kind !== 'directTransaction') {
    add('submission.kind', 'fail', `Unknown submission kind: ${show(kind)}.`, 'userOperation|directTransaction', show(kind));
  }
  const outcomeRaw = submission['outcome'];
  const outcome = typeof outcomeRaw === 'string' ? outcomeRaw : null;
  const validOutcomes = ['accepted', 'pending', 'rejected', 'timeout', 'ambiguous', 'unknown'];
  if (outcomeRaw !== undefined && (outcome === null || !validOutcomes.includes(outcome))) {
    add('submission.outcome', 'fail', `Unknown submission outcome: ${show(outcomeRaw)}.`, validOutcomes.join('|'), show(outcomeRaw));
  }
  const submissionAmbiguous = outcome === 'timeout' || outcome === 'ambiguous' || outcome === 'unknown';

  // --- Submission identity -------------------------------------------------
  const subUserOpHash = parseHash(submission['userOpHash']);
  const subTxHash = parseHash(submission['transactionHash']);
  if (subUserOpHash.kind === 'invalid' || subTxHash.kind === 'invalid') {
    add('submission.hash-format', 'fail', 'Submission hash is not bytes32 hex.');
  } else if (subUserOpHash.kind === 'missing' && subTxHash.kind === 'missing') {
    add('submission.hash-present', 'unknown', 'No userOpHash or transactionHash supplied; evidence cannot be bound to a submission.');
  } else {
    add('submission.hash-present', 'pass', 'Submission hash supplied.');
  }
  const subSender = parseAddress(submission['sender']);
  if (subSender.kind === 'invalid') add('submission.sender-format', 'fail', 'Submission sender is not an address.');
  const subNonce = parseWei(submission['nonce']);
  if (subNonce.kind === 'invalid' || (subNonce.kind === 'value' && subNonce.value < 0n)) {
    add('submission.nonce', 'fail', 'Submission nonce is malformed or negative.');
  }
  const expectedSuccess = parseSuccess(submission['expectedSuccess']);
  if (expectedSuccess.kind === 'invalid') {
    add('submission.expected-success', 'fail', 'expectedSuccess is not a boolean; refusing to coerce it.');
  }
  for (const key of ['expectedReserveWei', 'expectedQuotaDebitWei'] as const) {
    const parsed = parseWei(submission[key]);
    if (parsed.kind === 'invalid' || (parsed.kind === 'value' && parsed.value < 0n)) {
      add('submission.expected-amounts', 'fail', `${key} is malformed or negative.`);
    }
  }
  const expectedStatus = parseStatus(submission['expectedReceiptStatus']);
  if (expectedStatus.kind === 'invalid') {
    add('submission.expected-status', 'fail', `expectedReceiptStatus is not a valid status: ${show(submission['expectedReceiptStatus'])}.`);
  }

  // --- Chain receipt --------------------------------------------------------
  let chainStatus: Parsed<ReconcileReceiptStatus> = MISSING;
  let chainSuccess: Parsed<boolean> = MISSING;
  let chainTxHash: Parsed<string> = MISSING;
  let chainCost: Parsed<bigint> = MISSING;
  const decodedEvents: ExtractedEvent[] = [];
  const logEvents: ExtractedEvent[] = [];
  let logsPresent = false;
  let logsMalformed = false;

  if (chain === null) {
    add(
      'chain-receipt.present',
      req.chainReceipt ? 'unknown' : 'skipped',
      'No chain receipt supplied. Bundler/SDK claims alone can never reconcile; fetch the receipt via RPC and pass it in.',
    );
  } else {
    add('chain-receipt.present', 'pass', 'Chain receipt supplied by caller (authenticity is the caller/RPC boundary).');
    chainTxHash = parseHash(chain['transactionHash']);
    if (chainTxHash.kind === 'invalid') {
      add('chain-receipt.hash-format', 'fail', 'Chain receipt transactionHash is not bytes32 hex.');
    } else if (subTxHash.kind === 'value' && chainTxHash.kind === 'value') {
      add(
        'chain-receipt.hash-match',
        chainTxHash.value === subTxHash.value ? 'pass' : 'fail',
        chainTxHash.value === subTxHash.value
          ? 'Chain receipt hash matches submission.'
          : 'Chain receipt is for a different transaction than the submission.',
        subTxHash.value,
        chainTxHash.value,
      );
    } else if (subTxHash.kind === 'value' && chainTxHash.kind === 'missing') {
      add('chain-receipt.hash-match', 'unknown', 'Chain receipt has no transactionHash to bind to the submission.');
    }
    const chainUserOpHash = parseHash(chain['userOpHash']);
    if (chainUserOpHash.kind === 'invalid') {
      add('chain-receipt.userop-hash-format', 'fail', 'Chain receipt userOpHash is not bytes32 hex.');
    } else if (subUserOpHash.kind === 'value' && chainUserOpHash.kind === 'value') {
      add(
        'chain-receipt.userop-hash-match',
        chainUserOpHash.value === subUserOpHash.value ? 'pass' : 'fail',
        'Chain receipt userOpHash vs submission.',
        subUserOpHash.value,
        chainUserOpHash.value,
      );
    }

    chainStatus = parseStatus(chain['status']);
    if (chainStatus.kind === 'invalid') {
      add('chain-receipt.status-valid', 'fail', `Chain receipt status is garbage: ${show(chain['status'])}.`, 'success|reverted|0x0|0x1', show(chain['status']));
    } else if (chainStatus.kind === 'missing') {
      add('chain-receipt.status-valid', 'unknown', 'Chain receipt status missing.');
    } else {
      add('chain-receipt.status-valid', 'pass', `Chain receipt status is ${chainStatus.value}.`);
      if (expectedStatus.kind === 'value') {
        add(
          'chain-receipt.status-expected',
          chainStatus.value === expectedStatus.value ? 'pass' : 'fail',
          'Chain receipt status vs expected status.',
          expectedStatus.value,
          chainStatus.value,
        );
      }
    }

    chainSuccess = parseSuccess(chain['success']);
    if (chainSuccess.kind === 'invalid') {
      add('chain.success-boolean', 'fail', `Chain success is not a boolean: ${show(chain['success'])}; refusing to coerce it.`);
    }

    chainCost = parseWei(field(chain, 'actualGasCostWei', 'actualGasCost'));
    checkNonNegative(add, 'chain.cost-nonnegative', chainCost, 'Chain actualGasCost');
    checkNonNegative(add, 'chain.gas-used-nonnegative', parseWei(chain['gasUsed']), 'Chain gasUsed');
    checkNonNegative(add, 'chain.block-number', parseWei(chain['blockNumber']), 'Chain blockNumber');
    checkNonNegative(add, 'chain.fee-nonnegative', parseWei(chain['feeWei']), 'Chain fee');
    checkNonNegative(
      add, 'chain.gas-price-nonnegative',
      parseWei(chain['effectiveGasPriceWei']), 'Chain effectiveGasPrice',
    );
    checkAliases(add, 'chain.alias-conflict', chain, [['actualGasCostWei', 'actualGasCost']]);
    const chainSender = parseAddress(chain['sender']);
    if (chainSender.kind === 'invalid') {
      add('chain.sender-format', 'fail', 'Chain receipt sender is not an address.');
    } else if (
      chainSender.kind === 'value' && subSender.kind === 'value' &&
      chainSender.value !== subSender.value
    ) {
      add('chain.sender-match', 'fail', 'Chain receipt sender differs from submission sender.', subSender.value, chainSender.value);
    }
    const chainNonce = parseWei(chain['nonce']);
    if (chainNonce.kind === 'invalid' || (chainNonce.kind === 'value' && chainNonce.value < 0n)) {
      add('chain.nonce', 'fail', 'Chain receipt nonce is malformed or negative.');
    } else if (
      chainNonce.kind === 'value' && subNonce.kind === 'value' &&
      chainNonce.value !== subNonce.value
    ) {
      add('chain.nonce-match', 'fail', 'Chain receipt nonce differs from submission nonce.', subNonce.value.toString(), chainNonce.value.toString());
    }

    // Logs / events evidence.
    const rawLogs = chain['logs'];
    const rawEvents = chain['events'];
    if (rawLogs !== undefined && !Array.isArray(rawLogs)) {
      logsMalformed = true;
      add('logs.present', 'fail', 'Chain receipt logs is not an array.');
    }
    if (rawEvents !== undefined && !Array.isArray(rawEvents)) {
      logsMalformed = true;
      add('logs.events-shape', 'fail', 'Chain receipt events is not an array.');
    }
    if (Array.isArray(rawLogs)) {
      for (const raw of rawLogs) {
        const ev = extractRawLog(raw);
        if (ev !== null) logEvents.push(ev);
      }
      logsPresent = rawLogs.length > 0;
      checkLogIntegrity(add, rawLogs, subTxHash, chainTxHash);
    }
    if (Array.isArray(rawEvents)) {
      for (const raw of rawEvents) {
        const ev = extractDecodedEvent(raw);
        if (ev !== null) decodedEvents.push(ev);
      }
      if (rawEvents.length > 0) logsPresent = true;
    }
    const hasExpectations = expectedNames.length + expectedTopics.length + expectedAddresses.length > 0;
    if (!logsMalformed) {
      if (logsPresent) {
        add('logs.present', 'pass', 'Chain logs/events evidence present.');
      } else if (req.logs || hasExpectations) {
        const suppliedEmpty = Array.isArray(rawLogs) || Array.isArray(rawEvents);
        add(
          'logs.present',
          suppliedEmpty && req.logs ? 'fail' : 'unknown',
          suppliedEmpty
            ? 'Chain receipt logs/events supplied but empty; sponsored settlement evidence is missing.'
            : 'No chain logs/events supplied.',
        );
      } else {
        add('logs.present', 'skipped', 'Log evidence not required by caller options.');
      }
    }
    if (hasExpectations) {
      const all = [...decodedEvents, ...logEvents];
      for (const name of expectedNames) {
        const found = all.some((e) => e.name === name);
        add(
          `logs.expected-event.${name}`,
          found ? 'pass' : logsPresent ? 'fail' : 'unknown',
          found ? `Expected event ${name} present.` : `Expected event ${name} not found in supplied logs/events.`,
        );
      }
      for (const topic of expectedTopics) {
        const found = all.some((e) => e.topic0 === topic);
        add(
          'logs.expected-topic',
          found ? 'pass' : logsPresent ? 'fail' : 'unknown',
          found ? 'Expected log topic present.' : 'Expected log topic not found.',
          topic,
        );
      }
      for (const addr of expectedAddresses) {
        const found = all.some((e) => e.address === addr);
        add(
          'logs.expected-address',
          found ? 'pass' : logsPresent ? 'fail' : 'unknown',
          found ? 'Expected log address present.' : 'Expected log address not found.',
          addr,
        );
      }
    }
    // Event identity binding.
    for (const ev of [...decodedEvents, ...logEvents]) {
      if (ev.malformed.length > 0) {
        add(
          'logs.event-field-format',
          'fail',
          `Event ${ev.name ?? '(unnamed)'} has malformed field(s): ${ev.malformed.join(', ')}.`,
        );
      }
      if (ev.userOpHash.kind === 'value' && subUserOpHash.kind === 'value' && ev.userOpHash.value !== subUserOpHash.value) {
        add('logs.event-userop-hash-match', 'fail', `Event ${ev.name ?? '(unnamed)'} is for a different userOpHash.`, subUserOpHash.value, ev.userOpHash.value);
      }
      // Decoded events carry their own transactionHash; it must bind
      // to this receipt/submission, not a foreign transaction (M4).
      const txReference = chainTxHash.kind === 'value' ? chainTxHash : subTxHash;
      if (ev.transactionHash.kind === 'value' && txReference.kind === 'value' && ev.transactionHash.value !== txReference.value) {
        add('logs.event-transaction-hash-match', 'fail', `Event ${ev.name ?? '(unnamed)'} belongs to a different transaction.`, txReference.value, ev.transactionHash.value);
      }
      if (ev.sender.kind === 'value' && subSender.kind === 'value' && (ev.name === 'QuotaReserved' || ev.name === 'SpendSettled' || ev.name === 'UserOperationEvent') && ev.sender.value !== subSender.value) {
        add('logs.event-sender-match', 'fail', `Event ${ev.name} sender/user differs from submission sender.`, subSender.value, ev.sender.value);
      }
      if (ev.nonce.kind === 'value' && subNonce.kind === 'value' && ev.name === 'QuotaReserved' && ev.nonce.value !== subNonce.value) {
        add('logs.event-nonce-match', 'fail', 'QuotaReserved nonce differs from submission nonce.', subNonce.value.toString(), ev.nonce.value.toString());
      }
      // Sighting agreement, not first-wins (structural fix
      // 2026-12-16): inner-call success and EntryPoint actualGasCost
      // can be sighted in the receipt fields and in one or more
      // UserOperationEvent encodings. Every sighting of the same
      // fact must agree; taking the first and dropping a later
      // contradictory sighting let false evidence reconcile (the
      // settlement/reserve/fee paths already enforce this).
      if (ev.name === 'UserOperationEvent' && ev.success.kind !== 'missing') {
        if (ev.success.kind === 'invalid') {
          add('chain.success-boolean', 'fail', 'UserOperationEvent success is not a boolean; refusing to coerce it.');
        } else if (chainSuccess.kind === 'missing') {
          chainSuccess = ev.success;
        } else if (chainSuccess.kind === 'value' && chainSuccess.value !== ev.success.value) {
          add(
            'chain.success-event-match',
            'fail',
            'UserOperationEvent success contradicts the other chain success sighting; one inner call cannot both succeed and revert.',
            String(chainSuccess.value),
            String(ev.success.value),
          );
        }
      }
      if (ev.name === 'UserOperationEvent' && ev.actualGasCost.kind !== 'missing') {
        if (chainCost.kind === 'missing') {
          chainCost = ev.actualGasCost;
        } else if (
          chainCost.kind === 'value' &&
          ev.actualGasCost.kind === 'value' &&
          chainCost.value !== ev.actualGasCost.value
        ) {
          add(
            'chain.cost-event-match',
            'fail',
            'UserOperationEvent actualGasCost contradicts the other chain cost sighting; one UserOp cannot have two EntryPoint costs.',
            chainCost.value.toString(),
            ev.actualGasCost.value.toString(),
          );
        }
      }
    }
    // One submission has one UserOperationEvent per source; the
    // same event in decoded + raw form is one sighting, but two
    // within one source is duplicate evidence (structural fix
    // 2026-12-16, mirroring settlement.duplicate).
    const uoeDecoded = decodedEvents.filter((e) => e.name === 'UserOperationEvent').length;
    const uoeLogs = logEvents.filter((e) => e.name === 'UserOperationEvent').length;
    if (uoeDecoded > 1 || uoeLogs > 1) {
      add(
        'logs.event-duplicate',
        'fail',
        `Duplicate UserOperationEvent evidence for one submission: decoded x${uoeDecoded}, logs x${uoeLogs}.`,
        'at most 1 per source',
        `decoded=${uoeDecoded}, logs=${uoeLogs}`,
      );
    }
    // Receipt binding (bug-hunt 2026-12-16 daily round): a submission
    // identified only by userOpHash must not reconcile against an
    // unrelated transaction's receipt. The receipt binds via its own
    // userOpHash, a matching transactionHash, or an extracted event
    // (SpendSettled/UserOperationEvent log) carrying the userOpHash —
    // raw receipts have no userOpHash field, so the event path is the
    // legitimate one. Without any of these the receipt is unbound.
    if (subUserOpHash.kind === 'value' && chainUserOpHash.kind === 'missing') {
      const txBound =
        subTxHash.kind === 'value' && chainTxHash.kind === 'value' && chainTxHash.value === subTxHash.value;
      const eventBound = [...decodedEvents, ...logEvents].some(
        (ev) => ev.userOpHash.kind === 'value' && ev.userOpHash.value === subUserOpHash.value,
      );
      if (!txBound && !eventBound) {
        add(
          'chain-receipt.userop-hash-match',
          'unknown',
          'Chain receipt is not bound to the submission userOpHash (no receipt userOpHash, no matching transactionHash, no event carrying the userOpHash).',
          subUserOpHash.value,
          chainTxHash.kind === 'value' ? chainTxHash.value : '(missing)',
        );
      }
    }
  }

  if (chainSuccess.kind === 'value' && expectedSuccess.kind === 'value') {
    add(
      'chain.success-expected',
      chainSuccess.value === expectedSuccess.value ? 'pass' : 'fail',
      'Chain inner-call success vs expected success.',
      String(expectedSuccess.value),
      String(chainSuccess.value),
    );
  }
  // Success/status contradictions (fix-all M2, fail-only): a
  // successful inner call cannot live in a reverted transaction,
  // and for a direct transaction the expected call success is the
  // expected receipt status. (Inner revert inside a successful
  // bundle — success=false, status=success — stays consistent.)
  if (chainSuccess.kind === 'value' && chainSuccess.value === true && chainStatus.kind === 'value' && chainStatus.value === 'reverted') {
    add('chain.success-status', 'fail', 'Chain claims inner-call success inside a reverted transaction; both cannot be true.', 'reverted', 'success=true');
  }
  if (
    kind === 'directTransaction' &&
    expectedSuccess.kind === 'value' &&
    chainStatus.kind === 'value' &&
    expectedSuccess.value !== (chainStatus.value === 'success')
  ) {
    add('chain.success-expected-status', 'fail', 'Expected call success contradicts the direct-transaction receipt status.', String(expectedSuccess.value), chainStatus.value);
  }

  // --- Bundler claim ---------------------------------------------------------
  let bundlerSuccess: Parsed<boolean> = MISSING;
  if (bundler === null) {
    add('bundler.present', 'skipped', 'No bundler claim supplied; reconciliation rests on chain + accounting evidence.');
  } else {
    add('bundler.present', 'pass', 'Bundler claim supplied (treated as a claim, not truth).');
    const bHash = parseHash(bundler['userOpHash']);
    if (bHash.kind === 'invalid') {
      add('bundler.hash-format', 'fail', 'Bundler receipt userOpHash is not bytes32 hex.');
    } else if (subUserOpHash.kind === 'value') {
      if (bHash.kind === 'missing') {
        add('bundler.hash-match', 'unknown', 'Bundler receipt has no userOpHash to bind to the submission.');
      } else {
        add(
          'bundler.hash-match',
          bHash.value === subUserOpHash.value ? 'pass' : 'fail',
          bHash.value === subUserOpHash.value ? 'Bundler receipt hash matches submission.' : 'Bundler returned a receipt for a different UserOp.',
          subUserOpHash.value,
          bHash.value,
        );
      }
    }
    bundlerSuccess = parseSuccess(bundler['success']);
    if (bundlerSuccess.kind === 'invalid') {
      add('bundler.success-boolean', 'fail', `Bundler success is not a boolean: ${show(bundler['success'])}; refusing to coerce it (success:"false" is truthy).`);
    } else if (bundlerSuccess.kind === 'missing') {
      add('bundler.success-boolean', 'unknown', 'Bundler claim has no success field.');
    } else {
      add('bundler.success-boolean', 'pass', `Bundler claims success=${String(bundlerSuccess.value)}.`);
      if (expectedSuccess.kind === 'value' && bundlerSuccess.value !== expectedSuccess.value) {
        add('bundler.success-expected', 'fail', 'Bundler success claim contradicts expected success.', String(expectedSuccess.value), String(bundlerSuccess.value));
      }
    }
    checkAliases(add, 'bundler.alias-conflict', bundler, [['actualGasCostWei', 'actualGasCost']]);
    const bCost = parseWei(field(bundler, 'actualGasCostWei', 'actualGasCost'));
    checkNonNegative(add, 'bundler.cost-nonnegative', bCost, 'Bundler actualGasCost');
    checkNonNegative(add, 'bundler.gas-used-nonnegative', parseWei(bundler['actualGasUsed']), 'Bundler actualGasUsed');
    if (bCost.kind === 'value' && chainCost.kind === 'value') {
      add(
        'bundler-vs-chain.cost',
        bCost.value === chainCost.value ? 'pass' : 'fail',
        'Bundler actualGasCost vs chain actualGasCost.',
        chainCost.value.toString(),
        bCost.value.toString(),
      );
    }
    const bSender = parseAddress(bundler['sender']);
    if (bSender.kind === 'invalid') add('bundler.sender-format', 'fail', 'Bundler sender is not an address.');
    else if (bSender.kind === 'value' && subSender.kind === 'value' && bSender.value !== subSender.value) {
      add('bundler.sender-match', 'fail', 'Bundler sender differs from submission sender.', subSender.value, bSender.value);
    }
    const bNonce = parseWei(bundler['nonce']);
    if (bNonce.kind === 'invalid' || (bNonce.kind === 'value' && bNonce.value < 0n)) {
      add('bundler.nonce', 'fail', 'Bundler nonce is malformed or negative.');
    } else if (bNonce.kind === 'value' && subNonce.kind === 'value' && bNonce.value !== subNonce.value) {
      add('bundler.nonce-match', 'fail', 'Bundler nonce differs from submission nonce.', subNonce.value.toString(), bNonce.value.toString());
    }

    const bLogs = bundler['logs'];
    if (bLogs !== undefined && !Array.isArray(bLogs)) {
      add('bundler.logs-present', 'fail', 'Bundler receipt logs is not an array.');
    } else if (!Array.isArray(bLogs) || bLogs.length === 0) {
      add(
        'bundler.logs-present',
        req.bundlerLogs ? 'unknown' : 'skipped',
        Array.isArray(bLogs) ? 'Bundler receipt logs empty.' : 'Bundler receipt logs missing.',
      );
    } else if (bLogs.some((entry) => !isRecord(entry))) {
      // Present-but-garbage entries are malformed evidence, not log
      // evidence (fix-all L2). Shape beyond "record" is not pinned:
      // bundler log encodings vary.
      add('bundler.logs-present', 'fail', 'Bundler receipt logs contain a non-object entry; that is not log evidence.');
    } else {
      add('bundler.logs-present', 'pass', 'Bundler receipt logs present.');
    }

    const inner = isRecord(bundler['receipt']) ? (bundler['receipt'] as Record<string, unknown>) : null;
    if (bundler['receipt'] !== undefined && bundler['receipt'] !== null && inner === null) {
      add('bundler.receipt-shape', 'fail', 'Bundler inner receipt is not an object.');
    } else if (inner !== null) {
      const bStatus = parseStatus(inner['status']);
      if (bStatus.kind === 'invalid') {
        add('bundler.receipt-status-valid', 'fail', `Bundler inner receipt status is garbage: ${show(inner['status'])}.`, 'success|reverted|0x0|0x1', show(inner['status']));
      } else if (bStatus.kind === 'value') {
        add('bundler.receipt-status-valid', 'pass', `Bundler inner receipt status is ${bStatus.value}.`);
        if (expectedStatus.kind === 'value' && bStatus.value !== expectedStatus.value) {
          add('bundler.receipt-status-expected', 'fail', 'Bundler receipt status contradicts expected status.', expectedStatus.value, bStatus.value);
        }
        if (chainStatus.kind === 'value') {
          add(
            'bundler-vs-chain.status',
            bStatus.value === chainStatus.value ? 'pass' : 'fail',
            bStatus.value === chainStatus.value
              ? 'Bundler and chain receipt status agree.'
              : 'Bundler-vs-chain disagreement on receipt status; chain receipt is the evidence that must win investigation.',
            chainStatus.value,
            bStatus.value,
          );
        }
      }
      const bTxHash = parseHash(inner['transactionHash']);
      if (bTxHash.kind === 'invalid') {
        add('bundler.transaction-hash-format', 'fail', 'Bundler inner transactionHash is not bytes32 hex.');
      } else if (bTxHash.kind === 'value') {
        const reference = chainTxHash.kind === 'value' ? chainTxHash : subTxHash;
        if (reference.kind === 'value') {
          add(
            'bundler-vs-chain.transaction-hash',
            bTxHash.value === reference.value ? 'pass' : 'fail',
            'Bundler transactionHash vs chain/submission transactionHash.',
            reference.value,
            bTxHash.value,
          );
        }
      }
      checkNonNegative(add, 'bundler.receipt-gas-used-nonnegative', parseWei(inner['gasUsed']), 'Bundler receipt gasUsed');
      const bBlock = parseWei(inner['blockNumber']);
      if (bBlock.kind === 'invalid' || (bBlock.kind === 'value' && bBlock.value < 0n)) {
        add('bundler.receipt-block-number', 'fail', 'Bundler inner receipt blockNumber is malformed or negative.');
      }
    }
    // Bundler success vs chain inner success / tx status.
    if (bundlerSuccess.kind === 'value' && chainSuccess.kind === 'value') {
      add(
        'bundler-vs-chain.success',
        bundlerSuccess.value === chainSuccess.value ? 'pass' : 'fail',
        bundlerSuccess.value === chainSuccess.value
          ? 'Bundler and chain inner-call success agree.'
          : 'Bundler-vs-chain disagreement on inner-call success.',
        String(chainSuccess.value),
        String(bundlerSuccess.value),
      );
    } else if (bundlerSuccess.kind === 'value' && bundlerSuccess.value === true && chainStatus.kind === 'value' && chainStatus.value === 'reverted') {
      add('bundler-vs-chain.success', 'fail', 'Bundler claims success but the chain transaction reverted; a successful inner call cannot live in a reverted bundle.', 'reverted', 'success=true');
    }
    // success=false inside a successful handleOps tx is consistent (inner revert).
  }

  // --- Submission outcome vs evidence ---------------------------------------
  if (outcome === 'rejected') {
    // A rejected submission can never reconcile, even when the
    // caller waived the chain-receipt requirement (fix-all M3).
    add(
      'submission.outcome-vs-evidence',
      'fail',
      chain !== null || bundler !== null
        ? 'Submission was reported rejected but receipt evidence exists; investigate before any re-submit.'
        : 'Submission was reported rejected; there is no outcome to reconcile.',
    );
  } else if (outcome === 'pending' && chain === null) {
    add('submission.pending-resolved', 'unknown', 'Submission is still pending and no chain receipt has resolved it; pending is never reconciled.');
  } else if (submissionAmbiguous && chain !== null) {
    add('submission.ambiguous-resolved', 'pass', 'Ambiguous/timed-out submission resolved by the supplied chain receipt; do not re-submit.');
  } else if (submissionAmbiguous && chain === null) {
    add('submission.ambiguous-resolved', 'unknown', 'Submission outcome is ambiguous and no chain receipt has resolved it yet; check the chain before any re-submit (same-nonce re-submit is a replay).');
  }

  // --- Settlements (accounting records + SpendSettled events) ----------------
  const accountingSettlements: ReconcileSettlementInput[] = [];
  if (accounting !== null && accounting['settlements'] !== undefined) {
    if (!Array.isArray(accounting['settlements'])) {
      add('settlement.shape', 'fail', 'accounting.settlements is not an array.');
    } else {
      for (const s of accounting['settlements']) {
        if (isRecord(s)) accountingSettlements.push(s as ReconcileSettlementInput);
        else add('settlement.shape', 'fail', 'A settlement record is not an object.');
      }
    }
  }
  const decodedSettlements = decodedEvents.filter((e) => e.settlement !== null).map((e) => e.settlement as ReconcileSettlementInput);
  const logSettlements = logEvents.filter((e) => e.settlement !== null).map((e) => e.settlement as ReconcileSettlementInput);
  const quotaReservedDecoded = decodedEvents.filter((e) => e.name === 'QuotaReserved');
  const quotaReservedLogs = logEvents.filter((e) => e.name === 'QuotaReserved');

  // Duplicate detection is per evidence source: the same settlement seen as
  // both an accounting record and a chain event is one settlement, not two.
  const duplicateSources: Array<[string, number]> = [
    ['accounting.settlements', accountingSettlements.length],
    ['decoded SpendSettled events', decodedSettlements.length],
    ['SpendSettled logs', logSettlements.length],
    ['decoded QuotaReserved events', quotaReservedDecoded.length],
    ['QuotaReserved logs', quotaReservedLogs.length],
  ];
  const duplicates = duplicateSources.filter(([, n]) => n > 1);
  if (duplicates.length > 0) {
    add(
      'settlement.duplicate',
      'fail',
      `Duplicate settlement/reserve evidence for one submission: ${duplicates.map(([s, n]) => `${s} x${n}`).join(', ')}.`,
      'at most 1 per source',
      duplicates.map(([s, n]) => `${s}=${n}`).join(', '),
    );
  } else if (accountingSettlements.length + decodedSettlements.length + logSettlements.length + quotaReservedDecoded.length + quotaReservedLogs.length > 0) {
    add('settlement.duplicate', 'pass', 'No duplicate settlement/reserve evidence within any source.');
  }

  const allSettlements = [...accountingSettlements, ...decodedSettlements, ...logSettlements];
  if (req.settlement && allSettlements.length === 0) {
    add('settlement.present', 'unknown', 'Settlement evidence required but none supplied.');
  } else if (allSettlements.length > 0) {
    add('settlement.present', 'pass', 'Settlement evidence supplied.');
  }
  const settlementBinding: SettlementBinding = {
    subUserOpHash,
    txReference: chainTxHash.kind === 'value' ? chainTxHash : subTxHash,
    subSender,
    success: chainSuccess.kind === 'value' ? chainSuccess : bundlerSuccess,
    kind,
  };
  for (const s of allSettlements) checkSettlement(add, s, settlementBinding);
  checkSettlementCrossSource(add, [
    ...accountingSettlements.map((s): [string, ReconcileSettlementInput] => ['accounting.settlements', s]),
    ...decodedSettlements.map((s): [string, ReconcileSettlementInput] => ['decoded SpendSettled events', s]),
    ...logSettlements.map((s): [string, ReconcileSettlementInput] => ['SpendSettled logs', s]),
  ]);

  // --- Accounting -------------------------------------------------------------
  let quotaAfter: Parsed<bigint> = MISSING;
  if (accounting === null) {
    add(
      'accounting.present',
      req.accounting ? 'unknown' : 'skipped',
      req.accounting ? 'Accounting evidence required but none supplied.' : 'No accounting evidence supplied; quota/balance movement not checked.',
    );
  } else {
    const reserveWeiParsed = parseWei(accounting['reserveWei']);
    if (
      reserveWeiParsed.kind === 'invalid' ||
      (reserveWeiParsed.kind === 'value' && reserveWeiParsed.value < 0n)
    ) {
      add('accounting.reserve-nonnegative', 'fail', 'Accounting reserveWei is malformed or negative.');
    }
    const quotaBefore = parseWei(accounting['quotaBeforeWei']);
    quotaAfter = parseWei(accounting['quotaAfterWei']);
    checkNonNegative(add, 'accounting.quota-nonnegative', quotaBefore, 'Quota before');
    checkNonNegative(add, 'accounting.quota-nonnegative', quotaAfter, 'Quota after');

    let expectedDebit = parseWei(field(accounting, 'expectedQuotaDebitWei'));
    if (expectedDebit.kind === 'missing') expectedDebit = parseWei(submission['expectedQuotaDebitWei']);
    if (expectedDebit.kind === 'missing' && kind === 'directTransaction') {
      // ChallengeSponsor semantics: the reserve is debited from quota and
      // kept even when the target reverts.
      expectedDebit = parseWei(submission['expectedReserveWei']);
      if (expectedDebit.kind === 'missing') expectedDebit = parseWei(accounting['reserveWei']);
    }
    if (expectedDebit.kind === 'missing' && options.quotaDebitSource !== undefined && allSettlements.length > 0) {
      if (options.quotaDebitSource === 'reserve') {
        expectedDebit = parseWei(accounting['reserveWei']);
      } else {
        // Consensus derivation (A-Z S1): deriving from
        // allSettlements[0] only made the expected debit depend on
        // source ordering — a shell accounting record first hid a
        // decoded settlement's amount (derivation missing, quota
        // check flattered), and a derived settledCost that
        // disagreed with another source's explicit settledCost was
        // never compared. Every settlement that carries the source
        // quantity must agree; disagreement is malformed evidence.
        const derived: Array<Parsed<bigint>> = allSettlements.map((entry) => {
          const s = entry as unknown as Record<string, unknown>;
          return options.quotaDebitSource === 'basePortion'
            ? parseWei(field(s, 'basePortionWei', 'basePortion'))
            : settledCostOf(s);
        });
        const values = derived.filter(
          (d): d is { kind: 'value'; value: bigint } => d.kind === 'value',
        );
        if (derived.some((d) => d.kind === 'invalid')) {
          expectedDebit = INVALID;
        } else if (values.length > 0 && values.some((d) => d.value !== values[0]!.value)) {
          add(
            'accounting.quota-derivation',
            'fail',
            `Derived expected quota debit (${options.quotaDebitSource}) disagrees across settlement sources; one settlement cannot debit two amounts.`,
            values[0]!.value.toString(),
            values.find((d) => d.value !== values[0]!.value)!.value.toString(),
          );
          expectedDebit = INVALID;
        } else if (values.length > 0) {
          expectedDebit = values[0]!;
        }
      }
    }
    if (expectedDebit.kind === 'invalid' || (expectedDebit.kind === 'value' && expectedDebit.value < 0n)) {
      add('accounting.quota-delta', 'fail', 'Expected quota debit is malformed or negative.');
    } else if (quotaBefore.kind === 'value' && quotaAfter.kind === 'value') {
      const delta = quotaBefore.value - quotaAfter.value;
      if (expectedDebit.kind === 'value') {
        add(
          'accounting.quota-delta',
          delta === expectedDebit.value ? 'pass' : 'fail',
          delta === expectedDebit.value
            ? 'Quota delta equals expected reserve/debit exactly.'
            : 'Quota delta does not equal expected reserve/debit.',
          expectedDebit.value.toString(),
          delta.toString(),
        );
      } else if (req.accounting) {
        add('accounting.quota-delta', 'unknown', 'Quota before/after supplied but no expected debit to compare against.', undefined, delta.toString());
      } else {
        add('accounting.quota-delta', delta >= 0n ? 'pass' : 'fail', delta >= 0n ? 'Quota did not increase.' : 'Quota increased across a sponsored submission.', '>= 0', delta.toString());
      }
    } else if (quotaBefore.kind === 'invalid' || quotaAfter.kind === 'invalid') {
      add('accounting.quota-delta', 'fail', 'Quota before/after is malformed.');
    } else if (req.accounting || expectedDebit.kind === 'value') {
      add('accounting.quota-delta', 'unknown', 'Quota before/after evidence missing.');
    }

    checkDelta(add, accounting, 'senderBalanceBeforeWei', 'senderBalanceAfterWei', 'expectedSenderDeltaWei', 'accounting.sender-delta', 'Sender balance');
    checkDelta(add, accounting, 'sponsorBalanceBeforeWei', 'sponsorBalanceAfterWei', 'expectedSponsorDeltaWei', 'accounting.sponsor-delta', 'Sponsor balance');

    // Fee identity: gasUsed x effectiveGasPrice == fee, and sponsor delta == -fee.
    const fee = parseWei(field(accounting, 'feeWei') ?? (chain !== null ? chain['feeWei'] : undefined));
    checkNonNegative(add, 'accounting.fee-nonnegative', fee, 'Fee');
    // Accounting fee vs chain fee conflict (fix-all L3, fail-only):
    // preferring one silently would drop contradictory evidence.
    const accountingFee = parseWei(accounting['feeWei']);
    const chainFee = chain !== null ? parseWei(chain['feeWei']) : MISSING;
    if (accountingFee.kind === 'value' && chainFee.kind === 'value' && accountingFee.value !== chainFee.value) {
      add('accounting.fee-conflict', 'fail', 'Accounting feeWei disagrees with chain receipt feeWei.', chainFee.value.toString(), accountingFee.value.toString());
    }
    if (chain !== null) {
      const gasUsed = parseWei(chain['gasUsed']);
      const price = parseWei(chain['effectiveGasPriceWei']);
      if (gasUsed.kind === 'value' && price.kind === 'value' && fee.kind === 'value') {
        const computed = gasUsed.value * price.value;
        add(
          'accounting.fee-identity',
          computed === fee.value ? 'pass' : 'fail',
          'gasUsed x effectiveGasPrice vs fee.',
          fee.value.toString(),
          computed.toString(),
        );
      }
    }
    const sponsorBefore = parseWei(accounting['sponsorBalanceBeforeWei']);
    const sponsorAfter = parseWei(accounting['sponsorBalanceAfterWei']);
    if (sponsorBefore.kind === 'value' && sponsorAfter.kind === 'value' && fee.kind === 'value' && accounting['expectedSponsorDeltaWei'] === undefined) {
      const delta = sponsorAfter.value - sponsorBefore.value;
      add(
        'accounting.sponsor-fee',
        delta === -fee.value ? 'pass' : 'fail',
        'Sponsor/vault balance delta vs -fee.',
        (-fee.value).toString(),
        delta.toString(),
      );
    }

    // I1 identity where inputs provided.
    if (accounting['i1'] !== undefined && !isRecord(accounting['i1'])) {
      add('accounting.i1-identity', 'fail', 'accounting.i1 is not an object.');
    } else if (isRecord(accounting['i1'])) {
      checkAliases(add, 'accounting.i1-alias-conflict', accounting['i1'] as Record<string, unknown>, [
        ['actualGasCostWei', 'actualGasCost'],
        ['settledCostWei', 'settledCost'],
      ]);
      const i1 = accounting['i1'] as Record<string, unknown>;
      const actual = parseWei(field(i1, 'actualGasCostWei', 'actualGasCost'));
      const second = parseWei(field(i1, 'unspentReserveWei', 'basePortionWei'));
      const settled = parseWei(field(i1, 'settledCostWei', 'settledCost'));
      if (actual.kind === 'value' && second.kind === 'value' && settled.kind === 'value') {
        const sum = actual.value + second.value;
        const nonNeg = actual.value >= 0n && second.value >= 0n && settled.value >= 0n;
        add(
          'accounting.i1-identity',
          nonNeg && sum === settled.value ? 'pass' : 'fail',
          'I1 identity: actualGasCost + unspent/base portion = settledCost.',
          settled.value.toString(),
          sum.toString(),
        );
      } else if (actual.kind === 'invalid' || second.kind === 'invalid' || settled.kind === 'invalid') {
        add('accounting.i1-identity', 'fail', 'I1 identity inputs are malformed.');
      } else {
        add('accounting.i1-identity', 'unknown', 'I1 identity inputs incomplete.');
      }
    }
  }

  // QuotaReserved log vs expected reserve / quota-after.
  const reserveEvents = [...quotaReservedDecoded, ...quotaReservedLogs];
  if (reserveEvents.length > 0) {
    const ev = reserveEvents[0] as ExtractedEvent;
    const expectedReserve = parseWei(submission['expectedReserveWei'] ?? (accounting !== null ? accounting['reserveWei'] : undefined));
    if (ev.reservedWei.kind === 'invalid' || ev.remainingWei.kind === 'invalid') {
      add('accounting.reserve-log', 'fail', 'QuotaReserved log data is malformed (expected reserved + remaining words).');
    } else if (ev.reservedWei.kind === 'value') {
      if (ev.reservedWei.value < 0n) {
        add('accounting.reserve-log', 'fail', 'QuotaReserved reserved amount is negative.');
      } else if (expectedReserve.kind === 'invalid') {
        add('accounting.reserve-log', 'fail', 'Expected reserve is malformed.');
      } else if (expectedReserve.kind === 'value') {
        add(
          'accounting.reserve-log',
          ev.reservedWei.value === expectedReserve.value ? 'pass' : 'fail',
          'QuotaReserved reserved amount vs expected reserve.',
          expectedReserve.value.toString(),
          ev.reservedWei.value.toString(),
        );
      } else {
        add('accounting.reserve-log', 'pass', 'QuotaReserved log present with a non-negative reserve.');
      }
      if (ev.remainingWei.kind === 'value' && quotaAfter.kind === 'value') {
        add(
          'accounting.reserve-remaining',
          ev.remainingWei.value === quotaAfter.value ? 'pass' : 'fail',
          'QuotaReserved remaining vs quota-after accounting.',
          quotaAfter.value.toString(),
          ev.remainingWei.value.toString(),
        );
      }
    } else {
      add('accounting.reserve-log', 'unknown', 'QuotaReserved event supplied without reserved amount.');
    }
    // Cross-source reserve agreement (fix-all M1, fail-only): every
    // additional QuotaReserved sighting (decoded + raw log is one
    // reserve) must agree with the first and with expectations;
    // checking only reserveEvents[0] let a differing second
    // sighting reconcile.
    for (const other of reserveEvents.slice(1)) {
      if (
        other.reservedWei.kind === 'value' &&
        ((ev.reservedWei.kind === 'value' && other.reservedWei.value !== ev.reservedWei.value) ||
          (expectedReserve.kind === 'value' && other.reservedWei.value !== expectedReserve.value))
      ) {
        add(
          'accounting.reserve-cross-source',
          'fail',
          'QuotaReserved reserved amount disagrees across sources; one reserve cannot have two amounts.',
          (expectedReserve.kind === 'value' ? expectedReserve.value : (ev.reservedWei as { value: bigint }).value).toString(),
          other.reservedWei.value.toString(),
        );
      }
      if (
        other.remainingWei.kind === 'value' &&
        ((ev.remainingWei.kind === 'value' && other.remainingWei.value !== ev.remainingWei.value) ||
          (quotaAfter.kind === 'value' && other.remainingWei.value !== quotaAfter.value))
      ) {
        add(
          'accounting.reserve-cross-source',
          'fail',
          'QuotaReserved remaining amount disagrees across sources/accounting.',
          (quotaAfter.kind === 'value' ? quotaAfter.value : (ev.remainingWei as { value: bigint }).value).toString(),
          other.remainingWei.value.toString(),
        );
      }
    }
  }

  const outcomeRecord: ReconcileOutcome = {
    transactionHash:
      chainTxHash.kind === 'value' ? chainTxHash.value : subTxHash.kind === 'value' ? subTxHash.value : null,
    userOpHash: subUserOpHash.kind === 'value' ? subUserOpHash.value : null,
    receiptStatus: chainStatus.kind === 'value' ? chainStatus.value : null,
    success: chainSuccess.kind === 'value' ? chainSuccess.value : bundlerSuccess.kind === 'value' && chain !== null ? bundlerSuccess.value : null,
  };
  return finish(checks, outcomeRecord, submissionAmbiguous && chain === null);
}

function checkNonNegative(
  add: (id: string, status: ReconcileCheckStatus, detail: string, expected?: string, actual?: string) => void,
  id: string,
  parsed: Parsed<bigint>,
  label: string,
): void {
  if (parsed.kind === 'invalid') {
    add(id, 'fail', `${label} is malformed.`);
  } else if (parsed.kind === 'value' && parsed.value < 0n) {
    add(id, 'fail', `${label} is negative.`, '>= 0', parsed.value.toString());
  } else if (parsed.kind === 'value') {
    add(id, 'pass', `${label} is non-negative.`);
  }
}

function checkLogIntegrity(
  add: (id: string, status: ReconcileCheckStatus, detail: string, expected?: string, actual?: string) => void,
  rawLogs: readonly unknown[],
  subTxHash: Parsed<string>,
  chainTxHash: Parsed<string>,
): void {
  let problem: string | null = null;
  for (const raw of rawLogs) {
    if (!isRecord(raw)) {
      problem = 'A chain log entry is not an object.';
      break;
    }
    if (raw['removed'] === true) {
      problem = 'A chain log is marked removed (reorg); receipt evidence is not settled.';
      break;
    }
    if (raw['removed'] !== undefined && typeof raw['removed'] !== 'boolean') {
      // removed:"true" is malformed evidence, never coerced (L3).
      problem = 'A chain log removed flag is not a boolean; refusing to coerce it.';
      break;
    }
    if (raw['address'] === undefined || parseAddress(raw['address']).kind !== 'value') {
      problem = 'A chain log has no valid address; it is not log evidence.';
      break;
    }
    if (!Array.isArray(raw['topics']) || raw['topics'].length === 0) {
      problem = 'A chain log has no topics (no topic0); it is not settlement evidence.';
      break;
    }
    if (typeof raw['data'] !== 'string' || !/^0x(?:[0-9a-fA-F]{2})*$/.test(raw['data'])) {
      problem = 'A chain log data field is not hex bytes.';
      break;
    }
    if (Array.isArray(raw['topics'])) {
      for (const t of raw['topics']) {
        if (typeof t !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(t)) {
          problem = 'A chain log topic is not bytes32 hex.';
          break;
        }
      }
      if (problem !== null) break;
    }
    const logTx = parseHash(raw['transactionHash']);
    if (logTx.kind === 'invalid') {
      problem = 'A chain log transactionHash is not bytes32 hex.';
      break;
    }
    const reference = chainTxHash.kind === 'value' ? chainTxHash : subTxHash;
    if (logTx.kind === 'value' && reference.kind === 'value' && logTx.value !== reference.value) {
      problem = 'A chain log belongs to a different transaction.';
      break;
    }
  }
  if (problem !== null) add('logs.integrity', 'fail', problem);
  else if (rawLogs.length > 0) add('logs.integrity', 'pass', 'Chain logs are well-formed and bound to this transaction.');
}

function settledCostOf(s: Record<string, unknown>): Parsed<bigint> {
  const settled = parseWei(field(s, 'settledCostWei', 'settledCost'));
  if (settled.kind !== 'missing') return settled;
  const stream = parseWei(field(s, 'streamPortionWei', 'streamPortion'));
  const base = parseWei(field(s, 'basePortionWei', 'basePortion'));
  if (stream.kind === 'value' && base.kind === 'value') return { kind: 'value', value: stream.value + base.value };
  return MISSING;
}

/**
 * Two names for one quantity must agree. Silently preferring the
 * first alias would let a conflicting second value — present-but-
 * contradictory evidence — reconcile as if it were never supplied.
 */
function checkAliases(
  add: (id: string, status: ReconcileCheckStatus, detail: string, expected?: string, actual?: string) => void,
  id: string,
  obj: Record<string, unknown>,
  pairs: readonly (readonly [string, string])[],
): void {
  for (const [a, b] of pairs) {
    if (obj[a] === undefined || obj[a] === null || obj[b] === undefined || obj[b] === null) {
      continue;
    }
    const pa = parseWei(obj[a]);
    const pb = parseWei(obj[b]);
    if (pa.kind !== 'value' || pb.kind !== 'value' || pa.value !== pb.value) {
      add(
        id,
        'fail',
        `Conflicting aliases ${a} and ${b} for one quantity; neither is silently dropped.`,
        show(obj[a]),
        show(obj[b]),
      );
    }
  }
}

interface SettlementBinding {
  subUserOpHash: Parsed<string>;
  /** Chain receipt hash when known, else submission hash. */
  txReference: Parsed<string>;
  subSender: Parsed<string>;
  /** Effective inner-call success (chain, else bundler), if evidenced. */
  success: Parsed<boolean>;
  kind: string | null;
}

function checkSettlement(
  add: (id: string, status: ReconcileCheckStatus, detail: string, expected?: string, actual?: string) => void,
  raw: ReconcileSettlementInput,
  binding: SettlementBinding,
): void {
  const s = raw as unknown as Record<string, unknown>;
  const hash = parseHash(s['userOpHash']);
  if (hash.kind === 'invalid') {
    add('settlement.hash-format', 'fail', 'Settlement userOpHash is not bytes32 hex.');
  } else if (hash.kind === 'value' && binding.subUserOpHash.kind === 'value' && hash.value !== binding.subUserOpHash.value) {
    add('settlement.hash-match', 'fail', 'Settlement is for a different userOpHash.', binding.subUserOpHash.value, hash.value);
  } else if (hash.kind === 'value' && binding.subUserOpHash.kind === 'missing' && binding.kind === 'userOperation') {
    // A UserOp settlement cannot bind to a submission that never
    // named its userOpHash (fix-all M4). Direct transactions bind
    // by transactionHash instead, so they are not flagged here.
    add('settlement.hash-match', 'unknown', 'Settlement carries a userOpHash but the submission supplied none to bind it to.', undefined, hash.value);
  }
  const sTxHash = parseHash(s['transactionHash']);
  if (sTxHash.kind === 'invalid') {
    add('settlement.transaction-hash-format', 'fail', 'Settlement transactionHash is not bytes32 hex.');
  } else if (sTxHash.kind === 'value' && binding.txReference.kind === 'value' && sTxHash.value !== binding.txReference.value) {
    add('settlement.transaction-hash-match', 'fail', 'Settlement belongs to a different transaction.', binding.txReference.value, sTxHash.value);
  }
  const sUser = parseAddress(s['user']);
  if (sUser.kind === 'invalid') {
    add('settlement.user-format', 'fail', 'Settlement user is not an address.');
  } else if (sUser.kind === 'value' && binding.subSender.kind === 'value' && sUser.value !== binding.subSender.value) {
    add('settlement.user-match', 'fail', 'Settlement user differs from submission sender.', binding.subSender.value, sUser.value);
  }
  checkAliases(add, 'settlement.alias-conflict', s, [
    ['actualGasCostWei', 'actualGasCost'],
    ['streamPortionWei', 'streamPortion'],
    ['basePortionWei', 'basePortion'],
    ['postOpGasReserveCostWei', 'postOpGasReserveCost'],
    ['settledCostWei', 'settledCost'],
  ]);
  const mode = s['mode'];
  if (mode !== undefined && mode !== 'opSucceeded' && mode !== 'opReverted' && mode !== 'postOpReverted' && mode !== 0 && mode !== 1 && mode !== 2) {
    add('settlement.mode-valid', 'fail', `Settlement mode is unknown: ${show(mode)}.`);
  }
  // Mode vs evidenced inner-call success (fix-all M2, fail-only).
  // postOpReverted (2) says nothing about the inner call, so it is
  // never flagged here.
  const modeNumber = settlementModeNumber(mode);
  if (
    binding.success.kind === 'value' &&
    ((modeNumber === 1 && binding.success.value === true) ||
      (modeNumber === 0 && binding.success.value === false))
  ) {
    add('settlement.mode-success', 'fail', 'Settlement mode contradicts the evidenced inner-call success.', String(binding.success.value), show(mode));
  }
  const actual = parseWei(field(s, 'actualGasCostWei', 'actualGasCost'));
  const stream = parseWei(field(s, 'streamPortionWei', 'streamPortion'));
  const base = parseWei(field(s, 'basePortionWei', 'basePortion'));
  const reserve = parseWei(field(s, 'postOpGasReserveCostWei', 'postOpGasReserveCost'));
  const settled = parseWei(field(s, 'settledCostWei', 'settledCost'));
  const parts: Array<[string, Parsed<bigint>]> = [
    ['actualGasCost', actual],
    ['streamPortion', stream],
    ['basePortion', base],
    ['postOpGasReserveCost', reserve],
    ['settledCost', settled],
  ];
  for (const [label, p] of parts) {
    if (p.kind === 'invalid') add('settlement.cost-nonnegative', 'fail', `Settlement ${label} is malformed.`);
    else if (p.kind === 'value' && p.value < 0n) add('settlement.cost-nonnegative', 'fail', `Settlement ${label} is negative.`, '>= 0', p.value.toString());
  }
  // Contract invariant: streamPortion + basePortion == actualGasCost + postOpGasReserveCost.
  // Note settlement actualGasCost is measured before postOp; it is NOT
  // compared against the UserOperationEvent/bundler actualGasCost.
  if (stream.kind === 'value' && base.kind === 'value' && actual.kind === 'value' && reserve.kind === 'value') {
    const lhs = stream.value + base.value;
    const rhs = actual.value + reserve.value;
    add(
      'settlement.identity',
      lhs === rhs ? 'pass' : 'fail',
      'SpendSettled identity: streamPortion + basePortion = actualGasCost + postOpGasReserveCost.',
      rhs.toString(),
      lhs.toString(),
    );
    if (settled.kind === 'value') {
      add(
        'settlement.settled-cost',
        lhs === settled.value ? 'pass' : 'fail',
        'streamPortion + basePortion vs settledCost.',
        settled.value.toString(),
        lhs.toString(),
      );
    }
  } else if (stream.kind === 'value' && base.kind === 'value' && settled.kind === 'value') {
    const lhs = stream.value + base.value;
    add(
      'settlement.identity',
      lhs === settled.value ? 'pass' : 'fail',
      'streamPortion + basePortion = settledCost.',
      settled.value.toString(),
      lhs.toString(),
    );
  } else if ([stream, base, actual, reserve, settled].some((p) => p.kind === 'value')) {
    add('settlement.identity', 'unknown', 'Settlement identity inputs incomplete; cannot verify stream/base split.');
  } else if (![stream, base, actual, reserve, settled].some((p) => p.kind === 'invalid')) {
    // An empty-shell settlement (name/hash only) is not settlement
    // evidence (fix-all L1).
    add('settlement.identity', 'unknown', 'Settlement carries no amounts; there is no settlement evidence to verify.');
  }
}

function settlementModeNumber(mode: unknown): number | null {
  if (mode === 0 || mode === 'opSucceeded') return 0;
  if (mode === 1 || mode === 'opReverted') return 1;
  if (mode === 2 || mode === 'postOpReverted') return 2;
  return null;
}

/**
 * Cross-source agreement (fix-all M1, fail-only): the same
 * settlement seen in two sources is one settlement, so every field
 * present in both must agree exactly. Per-source identity checks
 * alone let two internally-consistent but different settlements
 * reconcile.
 */
function checkSettlementCrossSource(
  add: (id: string, status: ReconcileCheckStatus, detail: string, expected?: string, actual?: string) => void,
  sourced: Array<[string, ReconcileSettlementInput]>,
): void {
  const fields: Array<[string, string[]]> = [
    ['actualGasCost', ['actualGasCostWei', 'actualGasCost']],
    ['streamPortion', ['streamPortionWei', 'streamPortion']],
    ['basePortion', ['basePortionWei', 'basePortion']],
    ['postOpGasReserveCost', ['postOpGasReserveCostWei', 'postOpGasReserveCost']],
    ['settledCost', ['settledCostWei', 'settledCost']],
  ];
  for (let i = 0; i < sourced.length; i++) {
    for (let j = i + 1; j < sourced.length; j++) {
      const [sourceA, a] = sourced[i] as [string, ReconcileSettlementInput];
      const [sourceB, b] = sourced[j] as [string, ReconcileSettlementInput];
      if (sourceA === sourceB) continue;
      const ra = a as unknown as Record<string, unknown>;
      const rb = b as unknown as Record<string, unknown>;
      for (const [label, names] of fields) {
        const pa = parseWei(field(ra, ...names));
        const pb = parseWei(field(rb, ...names));
        if (pa.kind === 'value' && pb.kind === 'value' && pa.value !== pb.value) {
          add(
            'settlement.cross-source',
            'fail',
            `Settlement ${label} disagrees across sources (${sourceA} vs ${sourceB}); one settlement cannot have two amounts.`,
            pa.value.toString(),
            pb.value.toString(),
          );
        }
      }
      const modeA = settlementModeNumber(ra['mode']);
      const modeB = settlementModeNumber(rb['mode']);
      if (modeA !== null && modeB !== null && modeA !== modeB) {
        add('settlement.cross-source', 'fail', `Settlement mode disagrees across sources (${sourceA} vs ${sourceB}).`, String(modeA), String(modeB));
      }
    }
  }
}

function checkDelta(
  add: (id: string, status: ReconcileCheckStatus, detail: string, expected?: string, actual?: string) => void,
  accounting: Record<string, unknown>,
  beforeKey: string,
  afterKey: string,
  expectedKey: string,
  id: string,
  label: string,
): void {
  const before = parseWei(accounting[beforeKey]);
  const after = parseWei(accounting[afterKey]);
  const expected = parseWei(accounting[expectedKey]);
  if (before.kind === 'invalid' || after.kind === 'invalid' || expected.kind === 'invalid') {
    add(id, 'fail', `${label} delta inputs are malformed.`);
    return;
  }
  if (
    (before.kind === 'value' && before.value < 0n) ||
    (after.kind === 'value' && after.value < 0n)
  ) {
    add(id, 'fail', `${label} balance is negative.`, '>= 0',
      (before.kind === 'value' && before.value < 0n ? before.value : (after as { value: bigint }).value).toString());
    return;
  }
  if (before.kind === 'value' && after.kind === 'value') {
    const delta = after.value - before.value;
    if (expected.kind === 'value') {
      add(
        id,
        delta === expected.value ? 'pass' : 'fail',
        `${label} delta (after - before) vs expected.`,
        expected.value.toString(),
        delta.toString(),
      );
    } else {
      add(id, 'pass', `${label} delta recorded.`, undefined, delta.toString());
    }
  } else if (expected.kind === 'value' || before.kind === 'value' || after.kind === 'value') {
    add(id, 'unknown', `${label} before/after evidence incomplete.`);
  }
}

function finish(checks: ReconcileCheck[], outcome: ReconcileOutcome, ambiguousUnresolved: boolean): ReconcileResult {
  const failedChecks = checks.filter((c) => c.status === 'fail');
  const unknownChecks = checks.filter((c) => c.status === 'unknown');
  let verdict: ReconcileVerdict;
  let summary: string;
  if (failedChecks.length > 0) {
    verdict = 'mismatch';
    summary = `Mismatch: ${failedChecks.length} check(s) failed (${failedChecks.map((c) => c.id).join(', ')}). Do not trust the claimed outcome; investigate before any re-submit.`;
  } else if (ambiguousUnresolved) {
    verdict = 'ambiguous';
    summary = 'Ambiguous: submission outcome unknown and no chain receipt has resolved it. Check the chain by hash/nonce before any re-submit.';
  } else if (unknownChecks.length > 0) {
    verdict = 'inconclusive';
    summary = `Inconclusive: ${unknownChecks.length} check(s) lack evidence (${unknownChecks.map((c) => c.id).join(', ')}). Missing evidence is never treated as success.`;
  } else {
    verdict = 'reconciled';
    // Scope honesty (deep hunt): skipped evidence did not "agree";
    // name what was actually checked and what was waived.
    const skipped = checks.filter((c) => c.status === 'skipped');
    summary =
      skipped.length === 0
        ? 'Reconciled: submission, chain receipt, logs/events, and supplied accounting agree exactly.'
        : `Reconciled within the requested scope: every required check passed; ${skipped.length} check(s) were skipped by caller options (${skipped.map((c) => c.id).join(', ')}) and are not evidence of agreement.`;
  }
  return { verdict, summary, checks, failedChecks, unknownChecks, outcome };
}

/** Convenience predicate: true only for a fully reconciled verdict. */
export function isReconciled(result: ReconcileResult): boolean {
  return result.verdict === 'reconciled';
}
