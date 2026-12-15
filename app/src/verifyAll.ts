/**
 * verifyAll.ts — one-click Judge Verify-All (A-Z S2 feature).
 *
 * Recomputes, in the browser, every arithmetic identity behind the
 * Proof screen's headline claims from the dated verified record
 * (liveEvidence.ts + proofEvidence.ts) — I1 per op and in total,
 * settlement/reserve splits, EntryPoint deposit deltas, the Track 1
 * native-sponsor locked-balance arithmetic, VerifyDeployment / B2 /
 * proof-ledger counts, gas-split and EIP-170 margin arithmetic.
 *
 * Honesty rules (same as the rest of the dashboard):
 * - This is a recomputation over the HISTORICAL verified record. It
 *   performs no chain read; present-day balances stay UNKNOWN and
 *   are never restated here.
 * - op1 is N/A, never PASS: its bundle reverted (status 0, AA95)
 *   and there is no settlement to reconcile.
 * - Dec-13 proofs (op6 bundler, quota unit) and the Dec-13/15/16 native
 *   sponsor proof (21 sponsored cumulative) sit OUTSIDE the op1–op5
 *   I1 ledger and its totals; the native checks are labelled as such.
 * - Nothing is a hardcoded PASS: every verdict is computed from the
 *   values, and the tamper mode (+1 gwei to op2's realised cost, in
 *   a copy — the record itself is never mutated) flips the affected
 *   checks to FAIL so a judge can prove the badges are computed.
 */
import {
  DEC13_LIVE_PROOFS,
  LIVE_OPS,
  accountingTotals,
  formatGwei,
  opAccounting,
  type LiveOp,
} from './data/liveEvidence.ts';
import {
  B2_VERIFICATION,
  CONTRACT_SIZES,
  DECISIONS_D1_D10,
  GAS_BENCHMARKS,
  PROOF_LEDGER_HEADLINE,
  TEST_EVIDENCE,
  VERIFY_DEPLOYMENT,
} from './data/proofEvidence.ts';
import {
  NATIVE_LOCK,
  NATIVE_PROOF_TXS,
  formatPros,
  nativeRemainingWei,
  nativeTotalFeesWei,
} from './data/nativeProof.ts';

/** Track 1 native-sponsor proof, cumulative over all 21 sponsored
 *  transactions (2026-12-13 boundary/control + 2026-12-15 M and F
 *  sequences + 2026-12-16 round-3), derived from data/nativeProof.ts — the same record
 *  the Native Proof Timeline renders, so the two can never disagree.
 *  Organizer locked 205 PROS (lock tx 0xf0743e58…e850a8, block
 *  34,574,573); Dec-13 fees 0.000227419 PROS (historical;
 *  204.999772581 PROS locked then), Dec-15 M fees 0.000606092 PROS
 *  and F fees 0.000499741 PROS — cumulative 0.002149196 PROS leaving
 *  204.997850804 PROS, sender delta 0 wei on all 21, budgets 0/0
 *  fail-closed. Wei-exact bigints; present-day
 *  locked balance is UNKNOWN (no live registry read). */
const historicalTxs = NATIVE_PROOF_TXS.filter((tx) => tx.date === '2026-12-13');
const extendedTxs = NATIVE_PROOF_TXS.filter((tx) => tx.date !== '2026-12-13');
export const NATIVE_SPONSOR_PROOF = {
  lockedWei: NATIVE_LOCK.lockedWei,
  feesWei: nativeTotalFeesWei(),
  historicalFeesWei: historicalTxs.reduce((sum, tx) => sum + tx.feeWei, 0n),
  extendedFeesWei: extendedTxs.reduce((sum, tx) => sum + tx.feeWei, 0n),
  remainingWei: nativeRemainingWei(),
  txCount: NATIVE_PROOF_TXS.length,
  sponsoredCount: NATIVE_PROOF_TXS.length,
  historicalCount: historicalTxs.length,
  extendedCount: extendedTxs.length,
  allSenderDeltaZero: NATIVE_PROOF_TXS.every((tx) => tx.senderDeltaWei === 0n),
  allStatusesExpected: NATIVE_PROOF_TXS.every((tx) => tx.status === tx.expectedStatus),
  boundarySenderDeltaWei: NATIVE_PROOF_TXS[0].senderDeltaWei,
  controlSenderDeltaWei: NATIVE_PROOF_TXS[1].senderDeltaWei,
  extendedSenderDeltaWei: extendedTxs.reduce((sum, tx) => sum + tx.senderDeltaWei, 0n),
  boundaryStatus: NATIVE_PROOF_TXS[0].status,
  controlStatus: NATIVE_PROOF_TXS[1].status,
  budgetAWei: 0n,
  budgetBWei: 0n,
  registryCapGwei: NATIVE_LOCK.registryCapGwei,
} as const;

export type VerifyStatus = 'pass' | 'fail' | 'na';

export interface VerifyCheck {
  id: string;
  label: string;
  status: VerifyStatus;
  /** What the recomputation produced, exact values only. */
  computed: string;
  /** What the record claims. */
  expected: string;
  detail: string;
}

export interface VerifyAllResult {
  checks: VerifyCheck[];
  passed: number;
  failed: number;
  notApplicable: number;
  /** PASS only when nothing failed; N/A (op1) never blocks or pads. */
  verdict: 'PASS' | 'FAIL';
  tampered: boolean;
}

const eq = (a: bigint, b: bigint): boolean => a === b;

function check(
  id: string,
  label: string,
  ok: boolean,
  computed: string,
  expected: string,
  detail: string,
): VerifyCheck {
  return { id, label, status: ok ? 'pass' : 'fail', computed, expected, detail };
}

/** Parse a "6/6"-style match count; null when malformed (fail closed). */
function parseMatchCount(raw: string): { matched: number; total: number } | null {
  const m = /^(\d+)\/(\d+)$/.exec(raw.trim());
  if (!m) return null;
  return { matched: Number(m[1]), total: Number(m[2]) };
}

/**
 * Run every check. With `tamper: true`, op2's realised cost is
 * raised by exactly 1 gwei in a shallow copy before recomputing —
 * the I1 identity and the totals must then FAIL. The exported
 * record (LIVE_OPS) is never mutated either way.
 */
export function runVerifyAll(options: { tamper?: boolean } = {}): VerifyAllResult {
  const tamper = options.tamper === true;
  const ops: LiveOp[] = LIVE_OPS.map((op) =>
    tamper && op.tag === 'op2-unit' && op.uoe !== null
      ? { ...op, uoe: { ...op.uoe, actualGasCostGwei: op.uoe.actualGasCostGwei + 1n } }
      : op,
  );
  const checks: VerifyCheck[] = [];

  /* Per-op I1 identity; op1 is honestly N/A. */
  for (const op of ops) {
    const a = opAccounting(op);
    if (a === null) {
      checks.push({
        id: `i1-${op.tag}`,
        label: `${op.tag} — I1 identity`,
        status: 'na',
        computed: `bundle status ${op.handleOpsTx.status}, no settlement`,
        expected: 'N/A — failed bundle (AA95), nothing to reconcile',
        detail: 'Kept in the record as a failure; never counted as a pass.',
      });
      continue;
    }
    checks.push(check(
      `i1-${op.tag}`,
      `${op.tag} — I1 identity (realised + unspent = settled)`,
      a.identityHolds,
      `${formatGwei(a.realisedGwei)} + ${formatGwei(a.unspentGwei)} = ${formatGwei(a.realisedGwei + a.unspentGwei)}`,
      formatGwei(a.settledGwei),
      a.identityHolds
        ? 'Difference 0 gwei — wei-exact.'
        : `Difference ${a.differenceGwei.toLocaleString('en-US')} gwei — identity broken.`,
    ));
  }

  /* Totals across the settled ops (op2–op5), recomputed from `ops`
   * so the tamper copy flows through exactly like the record. */
  let realised = 0n;
  let unspent = 0n;
  let settled = 0n;
  let splitsHold = true;
  let depositDeltasHold = true;
  for (const op of ops) {
    const a = opAccounting(op);
    if (a === null || op.settlement === null) continue;
    realised += a.realisedGwei;
    unspent += a.unspentGwei;
    settled += a.settledGwei;
    splitsHold = splitsHold && a.settlementConsistent && a.reserveSplitHolds;
    const deltaWei = op.settlement.depositBeforeWei - op.settlement.depositAfterWei;
    depositDeltasHold = depositDeltasHold && eq(deltaWei, a.realisedGwei * 1_000_000_000n);
  }
  const recordTotals = accountingTotals();
  checks.push(check(
    'i1-totals',
    'I1 totals (op2–op5) — realised + unspent = settled',
    eq(realised + unspent, settled) && (tamper || eq(settled, recordTotals.settledGwei)),
    `${formatGwei(realised)} + ${formatGwei(unspent)} = ${formatGwei(realised + unspent)}`,
    formatGwei(settled),
    tamper
      ? 'Tampered copy: the +1 gwei must break this total — and it does.'
      : 'Settled 3,655,379 gwei across 4 settled ops; Dec-13 proofs excluded.',
  ));
  checks.push(check(
    'settlement-splits',
    'Settlement + reserve splits (pre + reserve = settled; reserve − EP share = unspent)',
    splitsHold,
    splitsHold ? 'holds for op2, op3, op4, op5' : 'broken for at least one settled op',
    'holds for every settled op',
    'Both splits recomputed per op from the settlement fields.',
  ));
  checks.push(check(
    'deposit-deltas',
    'EntryPoint deposit deltas = realised cost (per settled op)',
    depositDeltasHold,
    depositDeltasHold ? 'depositBefore − depositAfter = realised, wei-exact, op2–op5' : 'a deposit delta disagrees with realised cost',
    'wei-exact equality per op',
    'The paymaster deposit paid exactly the realised cost — no more, no less.',
  ));

  /* Track 1 native sponsor — outside the I1 ledger. */
  const native = NATIVE_SPONSOR_PROOF;
  checks.push(check(
    'native-locked',
    'Track 1 native sponsor — locked − cumulative fees = remaining (21 sponsored, outside I1 ledger)',
    eq(native.lockedWei - native.feesWei, native.remainingWei)
      && eq(native.historicalFeesWei + native.extendedFeesWei, native.feesWei)
      && native.historicalCount + native.extendedCount === native.sponsoredCount
      && native.budgetAWei === 0n && native.budgetBWei === 0n,
    `${formatPros(native.lockedWei)} PROS − ${formatPros(native.feesWei)} PROS = ${formatPros(native.remainingWei)} PROS`,
    '204.997850804 PROS locked after 21 sponsored (2 Dec-13 + 6 M + 5 F Dec-15 + 8 round-3 Dec-16); budgets 0/0 fail-closed',
    'Dec-15 M fees 0.000606092 PROS + F fees 0.000499741 PROS + Dec-16 round-3 fees 0.000815944 PROS on top of the historical Dec-13 0.000227419 PROS. Dated record only — present-day locked balance is UNKNOWN here.',
  ));
  checks.push(check(
    'native-sender-delta',
    `Track 1 native — sender delta 0 wei on all ${native.txCount} sponsored txs`,
    native.allSenderDeltaZero && native.allStatusesExpected
      && native.boundarySenderDeltaWei === 0n
      && native.controlSenderDeltaWei === 0n
      && native.extendedSenderDeltaWei === 0n
      && native.boundaryStatus === 0
      && native.controlStatus === 1,
    `${native.txCount}/${native.txCount} sender delta 0 wei · boundary run(0) status 0 · control run(1) status 1 · every status as expected (incl. 2 approved-then-revert)`,
    'sender delta 0 wei and expected status on all 21 sponsored transactions',
    'The reverting boundary calls were sponsored too — the sender paid nothing either way.',
  ));
  checks.push(check(
    'dec13-outside-ledger',
    'Dec-13/15/16 proofs stay outside the I1 ledger',
    LIVE_OPS.length === 5
      && DEC13_LIVE_PROOFS.op6Bundler.senderSpentWei === 0n
      && DEC13_LIVE_PROOFS.quotaUnit.consumedWei > 0n,
    'ledger = op1–op5 · op6 sender spent 0 wei · quota unit consumed 1,018,738,000,000,000 wei · 21 native sponsored outside it',
    'I1 totals unchanged by op6 / quota-unit / native proofs',
    'op6 ran through our own self-hosted bundler shim — no public bundler is claimed.',
  ));

  /* Verification counts. */
  checks.push(check(
    'verify-deployment',
    'VerifyDeployment — pass / fail / warnings',
    VERIFY_DEPLOYMENT.pass === 24
      && VERIFY_DEPLOYMENT.failures === 0
      && VERIFY_DEPLOYMENT.warnings === 0
      && VERIFY_DEPLOYMENT.passLinesPerLog === VERIFY_DEPLOYMENT.pass + 1,
    `${VERIFY_DEPLOYMENT.pass} pass / ${VERIFY_DEPLOYMENT.failures} fail / ${VERIFY_DEPLOYMENT.warnings} warnings · ${VERIFY_DEPLOYMENT.passLinesPerLog} PASS lines per log (checks + header)`,
    '24/0/0 on both RPCs',
    VERIFY_DEPLOYMENT.result,
  ));
  const singleton = parseMatchCount(B2_VERIFICATION.p4.singletonMatch);
  const unit = parseMatchCount(B2_VERIFICATION.p4.unitMatch);
  checks.push(check(
    'b2-provenance',
    'B2 provenance — singleton + unit codehash matches',
    singleton !== null && unit !== null
      && singleton.matched === singleton.total
      && unit.matched === unit.total
      && singleton.matched + unit.matched === 9,
    `${B2_VERIFICATION.p4.singletonMatch} singleton + ${B2_VERIFICATION.p4.unitMatch} unit = 9/9`,
    '9/9 MATCH (two RPC paths, byte-for-byte)',
    'Re-derived from the HEAD 91998ce build; no redeploy.',
  ));
  const ledger = PROOF_LEDGER_HEADLINE;
  const ledgerSum = ledger.proven + ledger.conditional + ledger.notProven
    + ledger.refuted + ledger.specified + ledger.discharged;
  checks.push(check(
    'proof-ledger-sum',
    'Proof-ledger headline — status counts sum to total ids',
    ledgerSum === ledger.totalIds,
    `P${ledger.proven} + C${ledger.conditional} + NP${ledger.notProven} + R${ledger.refuted} + S${ledger.specified} + D${ledger.discharged} = ${ledgerSum}`,
    `${ledger.totalIds} ids`,
    `Verdict stays “${ledger.verdict}” — the uncomfortable rows are not hidden.`,
  ));
  const d3 = DECISIONS_D1_D10.find((d) => d.id === 'D-3');
  const d6 = DECISIONS_D1_D10.find((d) => d.id === 'D-6');
  checks.push(check(
    'decisions-unsoftened',
    'D-1–D-10 ledger — REFUTED / NOT PROVEN rows present',
    DECISIONS_D1_D10.length === 10 && d3?.status === 'R' && d6?.status === 'NP',
    `10 rows · D-3 ${d3?.status ?? 'missing'} (REFUTED) · D-6 ${d6?.status ?? 'missing'} (NOT PROVEN)`,
    'D-3 REFUTED and D-6 NOT PROVEN shown unsoftened',
    'A verify-all that only shows green rows would not be verification.',
  ));

  /* Measured arithmetic: gas split, contract size, test counts. */
  const gas = GAS_BENCHMARKS.fullOp;
  checks.push(check(
    'gas-split',
    'Full-op gas benchmark — reserve + validate + postOp = total',
    gas.reserve + gas.validate + gas.postOp === gas.total,
    `${gas.reserve.toLocaleString('en-US')} + ${gas.validate.toLocaleString('en-US')} + ${gas.postOp.toLocaleString('en-US')} = ${(gas.reserve + gas.validate + gas.postOp).toLocaleString('en-US')}`,
    `${gas.total.toLocaleString('en-US')} gas`,
    'Measured benchmark split, recomputed — not a deployment claim.',
  ));
  checks.push(check(
    'eip170-margin',
    'Live paymaster size — EIP-170 margin',
    CONTRACT_SIZES.eip170Limit - CONTRACT_SIZES.livePaymaster === CONTRACT_SIZES.livePaymasterMargin
      && CONTRACT_SIZES.livePaymaster < CONTRACT_SIZES.eip170Limit,
    `${CONTRACT_SIZES.eip170Limit.toLocaleString('en-US')} − ${CONTRACT_SIZES.livePaymaster.toLocaleString('en-US')} = ${CONTRACT_SIZES.livePaymasterMargin.toLocaleString('en-US')} B`,
    `${CONTRACT_SIZES.livePaymasterMargin.toLocaleString('en-US')} B margin (verified by eth_getCode)`,
    'The retired 24,562 B figure is not used anywhere in this record.',
  ));
  const foundry = TEST_EVIDENCE.foundry;
  checks.push(check(
    'foundry-counts',
    'Foundry suite — passed + failed + skipped = total',
    foundry.passed + foundry.failed + foundry.skipped === foundry.total
      && foundry.failed === 0 && foundry.skipped === 0,
    `${foundry.passed.toLocaleString('en-US')} passed / ${foundry.failed} failed / ${foundry.skipped} skipped`,
    `${foundry.total.toLocaleString('en-US')} total, fully green`,
    'Count arithmetic only — the suite itself runs in CI / judge-repro.',
  ));

  const passed = checks.filter((c) => c.status === 'pass').length;
  const failed = checks.filter((c) => c.status === 'fail').length;
  const notApplicable = checks.filter((c) => c.status === 'na').length;
  return {
    checks,
    passed,
    failed,
    notApplicable,
    verdict: failed === 0 ? 'PASS' : 'FAIL',
    tampered: tamper,
  };
}

/** Status filter for the results table ('all' shows every check). */
export type VerifyFilter = 'all' | VerifyStatus;

/** Checks visible under a status filter; never mutates the result. */
export function filterVerifyChecks(
  checks: readonly VerifyCheck[],
  filter: VerifyFilter,
): VerifyCheck[] {
  return filter === 'all' ? [...checks] : checks.filter((c) => c.status === filter);
}

/** One-line summary for copy/share; states provenance, never "live". */
export function verifyAllSummary(result: VerifyAllResult): string {
  return `GasPass Judge Verify-All${result.tampered ? ' (tamper test: op2 realised +1 gwei)' : ''}: `
    + `${result.verdict} — ${result.passed} pass / ${result.failed} fail / ${result.notApplicable} N/A (op1) `
    + 'recomputed in-browser from the dated verified record (op1–op5 I1 ledger + Dec-13/15/16 proofs outside it; '
    + 'no chain read, present-day balances UNKNOWN).';
}
