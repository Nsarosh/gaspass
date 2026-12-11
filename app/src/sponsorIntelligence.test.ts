/**
 * sponsorIntelligence.test.ts — tests for the Sponsor Intelligence
 * derivations (Feature 4, Phase 8.5.78).
 *
 * Runnable WITHOUT any test framework or new dependency:
 *   node src/sponsorIntelligence.test.ts
 * (Node >= 22.18 strips types natively.)
 *
 * Coverage:
 * - I1 status boundaries against the paymaster constants (FUNDING_DELTA
 *   0.001 ether, FUNDING_HALT_BOUND 0.06 ether), including the live-proof
 *   residues (+807 / +2,517 gwei → healthy) and the sign convention
 *   (positive residue = unaccounted outflow, negative = unattributed
 *   surplus) — verified against contracts/GasPassPaymaster.sol
 *   `expectedDeposit()` / `shortObserved()` and the Phase 8.5.76 live
 *   proof, not against a hardcoded copy.
 * - Budget utilization: exact arithmetic, zero-total and unlimited
 *   policies, overspent clamping.
 * - Stream summary: disabled (no stream linked), lifecycle mapping,
 *   flag fallback when the controller was unreadable.
 * - Quota-violation code filter set and rejected-attempt classification.
 */
import {
  FUNDING_DELTA_WEI,
  FUNDING_HALT_BOUND_WEI,
  QUOTA_VIOLATION_CODES,
  computeBudgetUtilization,
  computeI1Status,
  isQuotaViolationCode,
  isRejectedAttempt,
  summarizeStreamStatus,
} from './sponsorIntelligence.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function eq<T>(name: string, actual: T, expected: T): void {
  check(name, actual === expected, `expected ${String(expected)}, got ${String(actual)}`);
}

// ---- Constants match the paymaster (GasPassPaymaster.sol:619/630) ----
eq('FUNDING_DELTA is 0.001 ether', FUNDING_DELTA_WEI, 1_000_000_000_000_000n);
eq('FUNDING_HALT_BOUND is 0.06 ether', FUNDING_HALT_BOUND_WEI, 60_000_000_000_000_000n);

// ---- I1 status ----
{
  // Exact match: clean mediated-only flow.
  const exact = computeI1Status(1_000_000_000_000_000_000n, 1_000_000_000_000_000_000n);
  eq('exact residue is 0', exact.residueWei, 0n);
  eq('exact direction', exact.direction, 'exact');
  eq('exact status is healthy', exact.status, 'healthy');

  // Live-proof residues: expected ABOVE actual by 807 / 2,517 gwei
  // (Phase 8.5.76: unit +2,517 gwei, singleton +807 gwei) — healthy,
  // ~4 orders of magnitude inside the halt bound.
  for (const residue of [807n, 2_517n]) {
    const s = computeI1Status(1_000_000_000_000_000_000n + residue * 1_000_000_000n, 1_000_000_000_000_000_000n);
    eq(`live residue +${residue} gwei is healthy`, s.status, 'healthy');
    eq(`live residue +${residue} gwei direction`, s.direction, 'unaccounted-outflow');
    eq(`live residue +${residue} gwei abs`, s.absResidueWei, residue * 1_000_000_000n);
  }

  // Boundary: exactly at the delta is still healthy; 1 wei over is attention.
  const atDelta = computeI1Status(1_000_000_000_000_000_000n + FUNDING_DELTA_WEI, 1_000_000_000_000_000_000n);
  eq('residue == FUNDING_DELTA is healthy', atDelta.status, 'healthy');
  const overDelta = computeI1Status(1_000_000_000_000_000_000n + FUNDING_DELTA_WEI + 1n, 1_000_000_000_000_000_000n);
  eq('residue == FUNDING_DELTA + 1 is attention', overDelta.status, 'attention');

  // Boundary: exactly at the halt bound is attention; 1 wei over is halt.
  const atHalt = computeI1Status(1_000_000_000_000_000_000n + FUNDING_HALT_BOUND_WEI, 1_000_000_000_000_000_000n);
  eq('residue == FUNDING_HALT_BOUND is attention', atHalt.status, 'attention');
  const overHalt = computeI1Status(1_000_000_000_000_000_000n + FUNDING_HALT_BOUND_WEI + 1n, 1_000_000_000_000_000_000n);
  eq('residue == FUNDING_HALT_BOUND + 1 is halt', overHalt.status, 'halt');

  // Negative residue: unattributed surplus (a direct deposit bypassed
  // the mediated ledger) — same magnitude rules, opposite direction.
  const surplus = computeI1Status(1_000_000_000_000_000_000n, 1_000_000_000_000_000_000n + 500_000_000_000_000n);
  eq('negative residue direction is surplus', surplus.direction, 'unattributed-surplus');
  eq('small surplus is healthy', surplus.status, 'healthy');
  const bigSurplus = computeI1Status(0n, 1_000_000_000_000_000_000n);
  eq('1-ether surplus is halt', bigSurplus.status, 'halt');
  eq('1-ether surplus abs', bigSurplus.absResidueWei, 1_000_000_000_000_000_000n);
}

// ---- Budget utilization ----
{
  const u = computeBudgetUtilization({ total: 1_000n, spent: 237n, reservedForQueriedUser: 43n, unlimited: false });
  eq('remaining = total − spent − reserved', u.remaining, 720n);
  eq('utilizationPct 23.7', u.utilizationPct, 23.7);

  const unlimited = computeBudgetUtilization({ total: 0n, spent: 100n, reservedForQueriedUser: 0n, unlimited: true });
  eq('unlimited remaining is null', unlimited.remaining, null);
  eq('unlimited pct is null', unlimited.utilizationPct, null);

  const zeroTotal = computeBudgetUtilization({ total: 0n, spent: 0n, reservedForQueriedUser: 0n, unlimited: false });
  eq('zero-total pct is null (no divide by zero)', zeroTotal.utilizationPct, null);

  const overspent = computeBudgetUtilization({ total: 100n, spent: 90n, reservedForQueriedUser: 50n, unlimited: false });
  eq('overspent remaining clamps to 0', overspent.remaining, 0n);
  eq('overspent pct can exceed 100', overspent.utilizationPct, 90);
}

// ---- Stream summary ----
{
  const disabled = summarizeStreamStatus({ streamId: null, streamAccrued: 0n, streamCancelled: false, streamPaused: false }, null);
  eq('no linked stream → disabled', disabled.mode, 'disabled');
  eq('disabled streamId is null', disabled.streamId, null);

  const accruing = summarizeStreamStatus(
    { streamId: '0xabc', streamAccrued: 125n, streamCancelled: false, streamPaused: false },
    'ACCRUING',
  );
  eq('lifecycle ACCRUING → accruing', accruing.mode, 'accruing');
  eq('accruing keeps accrued quota', accruing.accruedQuota, 125n);

  const paused = summarizeStreamStatus(
    { streamId: '0xabc', streamAccrued: 125n, streamCancelled: false, streamPaused: true },
    'PAUSED',
  );
  eq('lifecycle PAUSED → paused', paused.mode, 'paused');

  const cancelled = summarizeStreamStatus(
    { streamId: '0xabc', streamAccrued: 0n, streamCancelled: true, streamPaused: false },
    'CANCELLED',
  );
  eq('lifecycle CANCELLED → cancelled', cancelled.mode, 'cancelled');

  const ended = summarizeStreamStatus(
    { streamId: '0xabc', streamAccrued: 0n, streamCancelled: false, streamPaused: false },
    'ENDED',
  );
  eq('lifecycle ENDED → ended', ended.mode, 'ended');

  const notStarted = summarizeStreamStatus(
    { streamId: '0xabc', streamAccrued: 0n, streamCancelled: false, streamPaused: false },
    'NOT_STARTED',
  );
  eq('lifecycle NOT_STARTED → not-started', notStarted.mode, 'not-started');

  // No lifecycle (controller unreadable): flags decide.
  const flagPaused = summarizeStreamStatus(
    { streamId: '0xabc', streamAccrued: 5n, streamCancelled: false, streamPaused: true },
    null,
  );
  eq('flag fallback: paused without lifecycle', flagPaused.mode, 'paused');
  const flagAccruing = summarizeStreamStatus(
    { streamId: '0xabc', streamAccrued: 5n, streamCancelled: false, streamPaused: false },
    null,
  );
  eq('flag fallback: accruing without lifecycle', flagAccruing.mode, 'accruing');
}

// ---- Quota-violation codes & rejected attempts ----
{
  check('quota-violation set has 6 codes', QUOTA_VIOLATION_CODES.length === 6);
  for (const code of ['QUOTA_EXCEEDED', 'DAILY_SPEND_EXCEEDED', 'RATE_LIMITED', 'MAX_SPEND_PER_TX_EXCEEDED', 'SPONSOR_BUDGET_EXHAUSTED', 'PAYMASTER_DEPOSIT_TOO_LOW']) {
    check(`isQuotaViolationCode(${code})`, isQuotaViolationCode(code));
  }
  check('TARGET_NOT_ALLOWED is not a quota violation', !isQuotaViolationCode('TARGET_NOT_ALLOWED'));
  check('undefined is not a quota violation', !isQuotaViolationCode(undefined));

  check('rejected-preflight is a rejected attempt', isRejectedAttempt('rejected-preflight'));
  check('rejected-onchain is a rejected attempt', isRejectedAttempt('rejected-onchain'));
  check('reverted is a rejected attempt', isRejectedAttempt('reverted'));
  check('included is not a rejected attempt', !isRejectedAttempt('included'));
}

console.log(`\nsponsorIntelligence.test.ts: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.error('Failures:\n' + failures.map((f) => ` - ${f}`).join('\n'));
  // Throw (not process.exit): the app has no @types/node, and this is
  // the convention rejections.test.ts / engine.test.ts use — a throw
  // still fails the run.
  throw new Error(`${failed} sponsor-intelligence test(s) failed`);
}
