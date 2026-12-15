/**
 * liveEvidence.test.ts — tests for the live-evidence base (op1–op5)
 * (Phase 8.5.79, Sergeant 2).
 *
 * Runnable WITHOUT any test framework or new dependency:
 *   node src/data/liveEvidence.test.ts
 * (Node >= 22.18 strips types natively.)
 *
 * Coverage:
 * - I1 identity realised + unspent == settled, computed per op (op2/op3/op4/op5),
 *   and op1 has no settlement to reconcile.
 * - SpendSettled internal consistency (pre + reserve == base) and the
 *   reserve split (reserve == EP postOp share + unspent).
 * - EntryPoint deposit delta == realised cost per op (wei-exact).
 * - All settled live ops settled base-only (stream portion 0 — streams OFF).
 * - Residues (+2,517 / +807 / −826 gwei) are inside FUNDING_DELTA (healthy)
 *   via the production computeI1Status, not a hardcoded verdict.
 * - Monitor snapshot consistency: storm breakdown sums to the storm
 *   count, UOE 2, PostOp 0, window ordering.
 * - Wallet A reconciliation: before − after == total spend (wei-exact).
 * - Shape guards: every hash is a full 0x + 64 hex chars (no truncated
 *   hashes smuggled in as evidence).
 */
import {
  DEC13_LIVE_PROOFS,
  FULL_STACK_UNIT,
  LIVE_ADDRESSES,
  LIVE_OPS,
  MONITOR_SNAPSHOT,
  OPEN_LIMITATIONS,
  accountingTotals,
  formatGwei,
  formatGweiAsPhrs,
  formatWeiExact,
  gweiToWei,
  opAccounting,
  verifyLiveEvidence,
} from './liveEvidence.ts';
import { computeI1Status, FUNDING_DELTA_WEI } from '../sponsorIntelligence.ts';

/* No @types/node in this app (see sponsorIntelligence.test.ts): local
 * check helpers, throw at the end on any failure. */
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

function match(name: string, value: string, re: RegExp): void {
  check(name, re.test(value), `value ${value} does not match ${re}`);
}

const HEX64 = /^0x[0-9a-f]{64}$/;
const ADDR = /^0x[0-9a-fA-F]{40}$/;

const op2 = LIVE_OPS.find((o) => o.tag === 'op2-unit')!;
const op3 = LIVE_OPS.find((o) => o.tag === 'op3-singleton')!;
const op1 = LIVE_OPS.find((o) => o.tag === 'op1-singleton')!;
const op4 = LIVE_OPS.find((o) => o.tag === 'op4-unit')!;
const op5 = LIVE_OPS.find((o) => o.tag === 'op5-full-stack')!;

// --- inventory: five I1-ledger ops; Dec-13 proofs outside it ---------
eq('I1 ledger is op1/op2/op3/op4/op5', LIVE_OPS.length, 5);
eq('op6 bundle tx pinned', DEC13_LIVE_PROOFS.op6Bundler.bundleTx,
  '0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c');
eq('op6 block pinned', DEC13_LIVE_PROOFS.op6Bundler.block, 34_537_038);
check('op6 scope: own shim, no public bundler',
  DEC13_LIVE_PROOFS.op6Bundler.scope.includes('self-hosted loopback shim') &&
  DEC13_LIVE_PROOFS.op6Bundler.scope.includes('no public bundler') &&
  DEC13_LIVE_PROOFS.op6Bundler.senderSpentWei === 0n);
eq('quota-unit paymaster pinned', DEC13_LIVE_PROOFS.quotaUnit.paymaster,
  '0x73570EC757E9d7a717E1f5B485874C8146299D2A');
check('quota unit live, streams OFF, consumed pinned',
  DEC13_LIVE_PROOFS.quotaUnit.isLive &&
  !DEC13_LIVE_PROOFS.quotaUnit.streamsEnabled &&
  DEC13_LIVE_PROOFS.quotaUnit.consumedWei === 1_018_738_000_000_000n);
check('Dec-13 proofs are not ledger entries',
  LIVE_OPS.every((o) => o.handleOpsTx.hash !== DEC13_LIVE_PROOFS.op6Bundler.bundleTx &&
    o.paymaster !== DEC13_LIVE_PROOFS.quotaUnit.paymaster));
eq('op1 failed on-chain', op1.handleOpsTx.status, 0);
eq('op2 succeeded', op2.handleOpsTx.status, 1);
eq('op3 succeeded', op3.handleOpsTx.status, 1);
eq('op4 succeeded', op4.handleOpsTx.status, 1);
eq('op5 succeeded', op5.handleOpsTx.status, 1);
eq('op1 block', op1.handleOpsTx.block, 34_355_831);
eq('op2 block', op2.handleOpsTx.block, 34_356_572);
eq('op3 block', op3.handleOpsTx.block, 34_356_647);
eq('op4 block', op4.handleOpsTx.block, 34_421_761);
eq('op5 block', op5.handleOpsTx.block, 34_440_348);
eq('op4 handleOps hash', op4.handleOpsTx.hash, '0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168');
check('op4 outcome: direct handleOps for this op, op6 shim later, no public bundler', op4.outcome.includes('direct EntryPoint.handleOps for this op') && op4.outcome.includes('op6') && op4.outcome.includes('no public bundler') && !op4.outcome.includes('remains unproven'));
eq('op5 handleOps hash', op5.handleOpsTx.hash, '0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1');
check('op5 outcome: direct handleOps for this op, op6 shim later, no public bundler', op5.outcome.includes('direct EntryPoint.handleOps for this op') && op5.outcome.includes('op6') && op5.outcome.includes('no public bundler') && !op5.outcome.includes('remains unproven'));

// --- deployment addresses cross-check (main repo filled record) --------
match('NFT address shape', LIVE_ADDRESSES.nft, ADDR);
eq('NFT address', LIVE_ADDRESSES.nft, '0xe87176463ce09285a129d05a7eacca053b15d739');
eq('streams OFF: controller is the zero address', LIVE_ADDRESSES.streamController, '0x0000000000000000000000000000000000000000');

// --- I1 identity, computed per op --------------------------------------
const a2 = opAccounting(op2)!;
eq('op2 realised', a2.realisedGwei, 677_057n);
eq('op2 unspent', a2.unspentGwei, 241_184n);
eq('op2 settled', a2.settledGwei, 918_241n);
eq('op2 identity difference is 0', a2.differenceGwei, 0n);
check('op2 identity holds', a2.identityHolds);
check('op2 pre + reserve == base', a2.settlementConsistent);
check('op2 reserve splits into EP share + unspent', a2.reserveSplitHolds);
eq('op2 released = worst-case minus settled', a2.releasedGwei, 1_170_000n - 918_241n);

const a3 = opAccounting(op3)!;
eq('op3 realised', a3.realisedGwei, 644_597n);
eq('op3 unspent', a3.unspentGwei, 256_574n);
eq('op3 settled', a3.settledGwei, 901_171n);
eq('op3 identity difference is 0', a3.differenceGwei, 0n);
check('op3 identity holds', a3.identityHolds);
check('op3 pre + reserve == base', a3.settlementConsistent);
check('op3 reserve splits into EP share + unspent', a3.reserveSplitHolds);
eq('op3 released = worst-case minus settled', a3.releasedGwei, 1_170_000n - 901_171n);

const a4 = opAccounting(op4)!;
eq('op4 realised', a4.realisedGwei, 534_051n);
eq('op4 unspent', a4.unspentGwei, 378_071n);
eq('op4 settled', a4.settledGwei, 912_122n);
eq('op4 identity difference is 0', a4.differenceGwei, 0n);
check('op4 identity holds', a4.identityHolds);
check('op4 pre + reserve == base', a4.settlementConsistent);
check('op4 reserve splits into EP share + unspent', a4.reserveSplitHolds);
eq('op4 released = worst-case minus settled', a4.releasedGwei, 1_170_000n - 912_122n);

const a5 = opAccounting(op5)!;
eq('op5 realised', a5.realisedGwei, 680_425n);
eq('op5 unspent', a5.unspentGwei, 243_420n);
eq('op5 settled', a5.settledGwei, 923_845n);
eq('op5 identity difference is 0', a5.differenceGwei, 0n);
check('op5 identity holds', a5.identityHolds);
check('op5 pre + reserve == base', a5.settlementConsistent);
check('op5 reserve splits into EP share + unspent', a5.reserveSplitHolds);
eq('op5 released = worst-case minus settled', a5.releasedGwei, 1_170_000n - 923_845n);

eq('op1 has no accounting (no settlement)', opAccounting(op1), null);
eq('op1 has no UserOperationEvent (0 logs)', op1.uoe, null);
eq('op1 has no settlement', op1.settlement, null);

// --- EP deposit delta == realised cost (wei-exact) -----------------------
for (const op of [op2, op3, op4, op5]) {
  const s = op.settlement!;
  const a = opAccounting(op)!;
  eq(
    `${op.tag}: EP deposit delta == realised cost`,
    s.depositBeforeWei - s.depositAfterWei,
    gweiToWei(a.realisedGwei),
  );
  eq(`${op.tag}: base-only settlement (streams OFF)`, s.streamPortionGwei, 0n);
}

// --- totals, computed (op2–op5 only; Dec-13 proofs excluded) ------------
const t = accountingTotals();
eq('4 settled ops', t.settledOps, 4);
eq('total realised', t.realisedGwei, 677_057n + 644_597n + 534_051n + 680_425n);
eq('total unspent', t.unspentGwei, 241_184n + 256_574n + 378_071n + 243_420n);
eq('total settled', t.settledGwei, 918_241n + 901_171n + 912_122n + 923_845n);
eq('totals: realised + unspent == settled', t.realisedGwei + t.unspentGwei, t.settledGwei);
eq('total residue', t.residueGwei, 2_517n + 807n - 826n - 878n);
// N1 pin: +2,517 gwei is the UNIT residue (op2); +807 is the singleton's
// (op3). UI copy once misattributed +2,517 to the singleton.
eq('op2-unit residue is +2,517 gwei', LIVE_OPS.find((o) => o.tag === 'op2-unit')!.settlement!.residueGwei, 2_517n);
eq('op3-singleton residue is +807 gwei', LIVE_OPS.find((o) => o.tag === 'op3-singleton')!.settlement!.residueGwei, 807n);
eq('op4-unit residue is -826 gwei', op4.settlement!.residueGwei, -826n);
eq('op5-full-stack residue is -878 gwei', op5.settlement!.residueGwei, -878n);

// --- residues are healthy per the production I1 status function ---------
for (const op of [op2, op3, op4, op5]) {
  const residueWei = gweiToWei(op.settlement!.residueGwei);
  const i1 = computeI1Status(residueWei, 0n);
  eq(`${op.tag}: I1 residue`, i1.residueWei, residueWei);
  eq(`${op.tag}: residue status is healthy`, i1.status, 'healthy');
  check(`${op.tag}: residue inside FUNDING_DELTA`, i1.absResidueWei <= FUNDING_DELTA_WEI);
}

// --- full invariant sweep ------------------------------------------------
eq('verifyLiveEvidence finds no failures', verifyLiveEvidence().length, 0);

// --- monitor snapshot consistency ---------------------------------------
const storm = MONITOR_SNAPSHOT.storm;
const breakdownSum = Object.values(storm.breakdown).reduce((a, b) => a + b, 0);
eq('storm breakdown sums to storm count', breakdownSum, storm.count);
eq('storm count', storm.count, 1);
eq('storm threshold', storm.threshold, 10);
eq('storm not detected', storm.detected, false);
eq('UOE count', MONITOR_SNAPSHOT.uoeCount, 2);
eq('PostOpRevertReason count', MONITOR_SNAPSHOT.postOpRevertCount, 0);
eq('malformed logs', MONITOR_SNAPSHOT.malformedLogs, 0);
eq('monitor verdict', MONITOR_SNAPSHOT.verdict, 'HEALTHY');
check('scan window ordered; snapshot dated and detector copy is browser-local/bounded (never no-feed/unwired)',
  MONITOR_SNAPSHOT.window.fromBlock < MONITOR_SNAPSHOT.window.toBlock &&
    MONITOR_SNAPSHOT.runDateDhaka === '2026-12-11' &&
    OPEN_LIMITATIONS.detectorFeed.body.includes('browser') &&
    OPEN_LIMITATIONS.detectorFeed.body.includes('Sponsor Intelligence / Risk Signals') &&
    OPEN_LIMITATIONS.detectorFeed.body.includes('singleton') &&
    OPEN_LIMITATIONS.detectorFeed.body.includes('unit') &&
    OPEN_LIMITATIONS.detectorFeed.body.includes('proof') &&
    OPEN_LIMITATIONS.detectorFeed.body.includes('D2') &&
    OPEN_LIMITATIONS.detectorFeed.body.includes('2026-12-11') &&
    OPEN_LIMITATIONS.r23.title.includes('CLOSED on closure unit only') &&
    OPEN_LIMITATIONS.r23.body.includes('OPEN-but-unarmed') &&
    !/no detector feed|unwired/i.test(`${OPEN_LIMITATIONS.detectorFeed.title} ${OPEN_LIMITATIONS.detectorFeed.body} ${OPEN_LIMITATIONS.liveAdapter.title} ${OPEN_LIMITATIONS.liveAdapter.body}`));
eq('pinned block', MONITOR_SNAPSHOT.pinnedBlock, 34_357_252);
eq('spend-rate watch would not trip', MONITOR_SNAPSHOT.spendRateWatch.wouldTrip, false);
eq('breaker not tripped', MONITOR_SNAPSHOT.spendRateWatch.breakerTripped, false);
check(
  'observed spend rate below threshold',
  MONITOR_SNAPSHOT.spendRateWatch.observedWeiPerSecond <
    MONITOR_SNAPSHOT.spendRateWatch.thresholdWeiPerSecond,
);

// --- wallet A reconciliation (wei-exact) ---------------------------------
const w = MONITOR_SNAPSHOT.walletA;
eq('wallet A: before - after == total spend', w.balanceBeforeWei - w.balanceAfterWei, w.totalSpendWei);
eq('wallet A total spend', w.totalSpendWei, 2_449_603_003_771_257n);
eq('wallet A nonce before', w.nonceBefore, 35);
eq('wallet A nonce after', w.nonceAfter, 46);

// --- shape guards: no truncated hashes -----------------------------------
for (const op of LIVE_OPS) {
  match(`${op.tag}: userOpHash full length`, op.userOpHash, HEX64);
  match(`${op.tag}: reserve tx hash full length`, op.reserveTx.hash, HEX64);
  match(`${op.tag}: handleOps tx hash full length`, op.handleOpsTx.hash, HEX64);
  match(`${op.tag}: paymaster address shape`, op.paymaster, ADDR);
  match(`${op.tag}: policyId full length`, op.policyId, HEX64);
}

// --- formatters: exact, no float rounding --------------------------------
eq('formatGwei', formatGwei(677_057n), '677,057 gwei');
eq('formatWeiExact', formatWeiExact(677_057_000_000_000n), '677,057,000,000,000 wei');
eq('formatGweiAsPhrs', formatGweiAsPhrs(677_057n), '0.000677057 PHRS');
eq('formatGweiAsPhrs worst case', formatGweiAsPhrs(1_170_000n), '0.00117 PHRS');

// --- full-stack unit (2026-12-12, grant + op5 proven) ---------------------
for (const [name, addr] of Object.entries({
  lib: FULL_STACK_UNIT.lib,
  registry: FULL_STACK_UNIT.registry,
  scopedAuthorization: FULL_STACK_UNIT.scopedAuthorization,
  defender: FULL_STACK_UNIT.defender,
  paymaster: FULL_STACK_UNIT.paymaster,
  reservation: FULL_STACK_UNIT.reservation,
})) {
  match(`full-stack ${name} address shape`, addr, ADDR);
}
match('full-stack policyId full length', FULL_STACK_UNIT.policyId, HEX64);
eq('full-stack grant registered', FULL_STACK_UNIT.grantRegistered, true);
eq('full-stack one sponsored UserOp claimed (op5)', FULL_STACK_UNIT.sponsoredUserOpsClaimed, 1);
eq('full-stack streams OFF', FULL_STACK_UNIT.streamsEnabled, false);
eq('full-stack isLive', FULL_STACK_UNIT.isLive, true);
eq('full-stack EP deposit after op5', FULL_STACK_UNIT.entryPointDepositWei, 99_319_575_000_000_000n);
check('full-stack outlay within 0.13 cap', FULL_STACK_UNIT.totalOutlayWei <= FULL_STACK_UNIT.outlayCapWei);
eq('full-stack verification 67/67', FULL_STACK_UNIT.verificationChecksPassed, FULL_STACK_UNIT.verificationChecksTotal);
eq('full-stack deploy tx count', FULL_STACK_UNIT.deployTxCount, 18);

if (failed > 0) {
  throw new Error(`liveEvidence.test.ts: ${failed} check(s) failed, ${passed} passed:\n${failures.join('\n')}`);
}
console.log(
  `liveEvidence.test.ts: all ${passed} checks passed — I1 identity holds for op2/op3/op4/op5 ` +
    `(realised ${formatGwei(t.realisedGwei)} + unspent ${formatGwei(t.unspentGwei)} = ` +
    `settled ${formatGwei(t.settledGwei)}), monitor HEALTHY storm ${storm.count}/${storm.threshold}.`,
);
