/**
 * nativeVerify.ts — pure, offline verification of a native (type 0x53)
 * sponsored transaction from supplied evidence.
 *
 * The headline native claim is "sender delta 0 wei": the sponsor, not
 * the sender, paid the gas. This function lets anyone re-verify that
 * claim from tx/receipt/balance evidence instead of trusting a table.
 * Missing evidence is `inconclusive`, never `verified`. Execution
 * status is reported, never required to be success: a reverted target
 * call (the boundary run(0) case) can still be a correctly sponsored
 * transaction whose reserve was kept.
 */
import type { Address } from 'viem';
import { assertNoUnknownKeys, assertNonZeroAddress, assertUint256Amount } from './validation.js';
import { ValidationError } from './errors.js';

/** Evidence supplied for native sponsored-tx verification. */
export interface NativeSponsoredTxEvidence {
  /** Transaction type as reported by the node, e.g. '0x53'. */
  txType?: string;
  /** Sponsor named in the transaction. */
  txSponsor?: Address;
  /** Sponsor the verifier expects. */
  expectedSponsor?: Address;
  /** Receipt status: '0x1' success or '0x0' reverted target call. */
  status?: '0x0' | '0x1';
  /** Native value carried by the call, wei (sender-funded). */
  valueWei?: bigint;
  /** Sender balance before the tx block, wei. */
  senderBalanceBeforeWei?: bigint;
  /** Sender balance after the tx block, wei. */
  senderBalanceAfterWei?: bigint;
  /** Reserve recorded for the tx, wei. */
  reserveWei?: bigint;
  /** Declared gas limit of the tx. */
  gasLimit?: bigint;
  /** Max fee per gas of the tx, wei. */
  maxFeePerGasWei?: bigint;
  /** Sponsor approval evidence (WillPayApproved log or Decision 0). */
  willPayApproved?: boolean;
}

/** One named verification check outcome. */
export interface NativeSponsoredTxCheck {
  id: 'tx-type' | 'receipt-status' | 'sponsor-match' | 'sender-delta' | 'reserve-arithmetic' | 'approval-evidence';
  status: 'pass' | 'fail' | 'unknown';
  detail: string;
}

/** Verification verdict: any fail mismatches, any unknown is inconclusive. */
export type NativeSponsoredTxVerdict = 'verified' | 'mismatch' | 'inconclusive';

/** Verification result with per-check detail and the exact sender delta. */
export interface NativeSponsoredTxVerification {
  verdict: NativeSponsoredTxVerdict;
  /** Receipt status as supplied, or null when not supplied. */
  executionStatus: '0x0' | '0x1' | null;
  /** Value-adjusted sender gas delta, wei; null when unprovable. */
  senderDeltaWei: bigint | null;
  checks: NativeSponsoredTxCheck[];
}

const EVIDENCE_KEYS = [
  'txType', 'txSponsor', 'expectedSponsor', 'status', 'valueWei',
  'senderBalanceBeforeWei', 'senderBalanceAfterWei', 'reserveWei',
  'gasLimit', 'maxFeePerGasWei', 'willPayApproved',
] as const;

/**
 * Verify a native sponsored tx from supplied evidence. Pure and
 * offline; a status-0 (reverted target) tx can still verify.
 */
export function verifyNativeSponsoredTx(
  evidence: NativeSponsoredTxEvidence,
): NativeSponsoredTxVerification {
  if (evidence === null || typeof evidence !== 'object' || Array.isArray(evidence)) {
    throw new ValidationError('verifyNativeSponsoredTx evidence must be an object.', {
      details: { evidence: typeof evidence },
    });
  }
  assertNoUnknownKeys(evidence, 'verifyNativeSponsoredTx evidence', EVIDENCE_KEYS);
  // Non-zero (bughunt-s1): a zero tx sponsor "matching" a zero
  // expected sponsor verified a tx no sponsor could have paid for.
  const txSponsor = evidence.txSponsor === undefined
    ? undefined
    : assertNonZeroAddress(evidence.txSponsor, 'evidence.txSponsor');
  const expectedSponsor = evidence.expectedSponsor === undefined
    ? undefined
    : assertNonZeroAddress(evidence.expectedSponsor, 'evidence.expectedSponsor');
  if (evidence.status !== undefined && evidence.status !== '0x0' && evidence.status !== '0x1') {
    throw new ValidationError(
      `evidence.status must be '0x0' or '0x1', got ${typeof evidence.status === 'number' ? String(evidence.status) : typeof evidence.status}.`,
      { details: { status: evidence.status } },
    );
  }
  if (evidence.txType !== undefined && typeof evidence.txType !== 'string') {
    throw new ValidationError(`evidence.txType must be a string, got ${typeof evidence.txType}.`, {
      details: { txType: evidence.txType },
    });
  }
  if (evidence.willPayApproved !== undefined && typeof evidence.willPayApproved !== 'boolean') {
    throw new ValidationError(
      `evidence.willPayApproved must be a boolean, got ${typeof evidence.willPayApproved}.`,
      { details: { willPayApproved: evidence.willPayApproved } },
    );
  }
  const amount = (value: bigint | undefined, name: string) =>
    value === undefined ? undefined : assertUint256Amount(value, name);
  const valueWei = amount(evidence.valueWei, 'evidence.valueWei');
  const before = amount(evidence.senderBalanceBeforeWei, 'evidence.senderBalanceBeforeWei');
  const after = amount(evidence.senderBalanceAfterWei, 'evidence.senderBalanceAfterWei');
  const reserveWei = amount(evidence.reserveWei, 'evidence.reserveWei');
  const gasLimit = amount(evidence.gasLimit, 'evidence.gasLimit');
  const maxFeePerGasWei = amount(evidence.maxFeePerGasWei, 'evidence.maxFeePerGasWei');

  const checks: NativeSponsoredTxCheck[] = [];
  const add = (id: NativeSponsoredTxCheck['id'], status: NativeSponsoredTxCheck['status'], detail: string) =>
    checks.push({ id, status, detail });

  add(
    'tx-type',
    evidence.txType === undefined
      ? 'unknown'
      : evidence.txType.toLowerCase() === '0x53'
        ? 'pass'
        : 'fail',
    evidence.txType === undefined
      ? 'tx type not supplied'
      : `type=${evidence.txType} (native sponsored=0x53)`,
  );
  // Receipt status is evidence too (bughunt-s1): without it the
  // verdict could be 'verified' for a tx never shown to be mined.
  // Either status passes — status 0 can still be correctly
  // sponsored — but absence is unknown, never verified.
  add(
    'receipt-status',
    evidence.status === undefined ? 'unknown' : 'pass',
    evidence.status === undefined
      ? 'receipt status not supplied — mined-ness unproven'
      : `receipt status=${evidence.status}`,
  );
  add(
    'sponsor-match',
    txSponsor === undefined || expectedSponsor === undefined
      ? 'unknown'
      : txSponsor.toLowerCase() === expectedSponsor.toLowerCase()
        ? 'pass'
        : 'fail',
    txSponsor === undefined || expectedSponsor === undefined
      ? 'tx sponsor and/or expected sponsor not supplied'
      : `tx sponsor=${txSponsor}, expected=${expectedSponsor}`,
  );

  // Value is sender-funded, so on SUCCESS it is added back: delta 0
  // means the sender paid no gas. On REVERT the value never moved,
  // so adding it back fabricated a 0 delta for a sender who paid
  // exactly valueWei in gas (deep hunt 2026-12-15, false-verified).
  // Without status, a value-carrying delta is unprovable either way.
  let senderDeltaWei: bigint | null = null;
  if (before === undefined || after === undefined || valueWei === undefined) {
    add(
      'sender-delta',
      'unknown',
      'before/after sender balances and/or call value not supplied — delta cannot be proven',
    );
  } else if (evidence.status === undefined && valueWei > 0n) {
    add(
      'sender-delta',
      'unknown',
      'receipt status not supplied for a value-carrying tx — whether the value moved is unproven, so the gas delta cannot be proven',
    );
  } else {
    senderDeltaWei = after - before + (evidence.status === '0x0' ? 0n : valueWei);
    add(
      'sender-delta',
      senderDeltaWei === 0n ? 'pass' : 'fail',
      `sender gas delta=${senderDeltaWei} wei (${evidence.status === '0x0' ? 'reverted: value did not move, no add-back' : 'value-adjusted'}; 0 = sender paid no gas)`,
    );
  }

  if (reserveWei === undefined || gasLimit === undefined || maxFeePerGasWei === undefined) {
    add('reserve-arithmetic', 'unknown', 'reserve inputs not supplied');
  } else {
    const want = gasLimit * maxFeePerGasWei;
    // Degenerate zero (bughunt-s1): gasLimit 0 / maxFee 0 / reserve 0
    // satisfied the identity and verified a tx that cannot exist.
    // Above uint64 (deep hunt): checkPayment's gasLimit is uint64,
    // so a larger limit is evidence no native tx could produce.
    const degenerate = gasLimit === 0n || maxFeePerGasWei === 0n;
    const overUint64 = gasLimit > (1n << 64n) - 1n;
    add(
      'reserve-arithmetic',
      !degenerate && !overUint64 && reserveWei === want ? 'pass' : 'fail',
      degenerate
        ? `gasLimit=${gasLimit}, maxFeePerGas=${maxFeePerGasWei} wei — a sponsored tx needs both positive`
        : overUint64
          ? `gasLimit=${gasLimit} exceeds uint64 — no native checkPayment context can carry it`
          : `reserve=${reserveWei} wei, gasLimit x maxFeePerGas=${want} wei (exact, no buffer)`,
    );
  }

  add(
    'approval-evidence',
    evidence.willPayApproved === undefined
      ? 'unknown'
      : evidence.willPayApproved
        ? 'pass'
        : 'fail',
    evidence.willPayApproved === undefined
      ? 'WillPayApproved log / pre-checkPayment Decision 0 not supplied'
      : evidence.willPayApproved
        ? 'sponsor approval evidence present'
        : 'sponsor approval evidence says not approved',
  );

  const verdict: NativeSponsoredTxVerdict = checks.some((c) => c.status === 'fail')
    ? 'mismatch'
    : checks.some((c) => c.status === 'unknown')
      ? 'inconclusive'
      : 'verified';
  return {
    verdict,
    executionStatus: evidence.status ?? null,
    senderDeltaWei,
    checks,
  };
}

/** Render a native sponsored-tx verification as plain text. */
export function formatNativeSponsoredTxVerification(
  verification: NativeSponsoredTxVerification,
): string {
  // Tamper guard (bug-hunt integration 2026-12-16): the other
  // format* renderers refuse a foreign/tampered result object; this
  // one rendered any verdict verbatim — a hand-built
  // { verdict: 'verified', checks: [{status:'fail',...}] } printed
  // as verified. Refuse unknown verdicts/statuses and any verdict
  // that contradicts its own checks.
  if (
    verification === null || typeof verification !== 'object' ||
    !['verified', 'mismatch', 'inconclusive'].includes(verification.verdict) ||
    !(verification.executionStatus === null || verification.executionStatus === '0x0' || verification.executionStatus === '0x1') ||
    !(verification.senderDeltaWei === null || typeof verification.senderDeltaWei === 'bigint') ||
    !Array.isArray(verification.checks) ||
    // Empty-checks guard (A-Z S1): checks: [] derived 'verified'
    // from no evidence; id/detail rendered verbatim (forging).
    verification.checks.length === 0 ||
    verification.checks.some(
      (c) =>
        c === null || typeof c !== 'object' ||
        !['pass', 'fail', 'unknown'].includes(c.status) ||
        typeof c.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(c.id) ||
        typeof c.detail !== 'string' || /[\u0000-\u001f\u007f]/.test(c.detail),
    )
  ) {
    throw new ValidationError('formatNativeSponsoredTxVerification expects a well-formed verification; refusing to render it.');
  }
  const derivedVerdict = verification.checks.some((c) => c.status === 'fail')
    ? 'mismatch'
    : verification.checks.some((c) => c.status === 'unknown')
      ? 'inconclusive'
      : 'verified';
  if (verification.verdict !== derivedVerdict) {
    throw new ValidationError(
      `verification verdict '${verification.verdict}' contradicts its checks (derived '${derivedVerdict}'); refusing to render it.`,
    );
  }
  const lines = [
    `Native sponsored tx verification: ${verification.verdict}` +
      `  executionStatus=${verification.executionStatus ?? 'unknown'}` +
      `  senderDeltaWei=${verification.senderDeltaWei === null ? 'unknown' : verification.senderDeltaWei.toString()}`,
    ...verification.checks.map((c) => `[${c.status}] ${c.id}: ${c.detail}`),
    'Status 0 (reverted target) can still be correctly sponsored; missing evidence is inconclusive, never verified.',
  ];
  return lines.join('\n');
}
