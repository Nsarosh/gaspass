/**
 * policySimulation.test.ts — dashboard policy simulation (Phase 8.5.88
 * Session 3, S2). Runnable without a framework:
 *   node src/policySimulation.test.ts
 *
 * Parity fixtures are the Session 2 ChallengeSponsor evidence cases
 * (evidence/challenge-sponsor/RESULTS.md + STEP0_GATE.md, block
 * 34,405,378) — the same table pinned in sdk/test/simulate.test.ts, so
 * the app mirror and the SDK cannot silently drift on these boundaries.
 */
import {
  SimulationInputError,
  simulatePolicy,
  type SimulationSnapshot,
} from './policySimulation.ts';
import { explainRejectionCode, explainSimulationResult } from './quotaExplainability.ts';
import { REJECTION_REASONS } from './rejections.ts';

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL - ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function eq<T>(a: T, b: T, msg: string): void {
  if (a !== b) throw new Error(`${msg} (got ${String(a)}, want ${String(b)})`);
}

const A = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54' as const;
const B = '0xEf2a814B2e8Ac9343A641f81C66622C826a256eF' as const;
const C = '0x2562062283089520b89c9D62401B26e9D5C4E375' as const;
const REFERENCE_APP = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983' as const;
const RUN = '0xa444f5e9' as const;
const NOW = 1_800_000_000n;
const GWEI = 1_000_000_000n;
const PROS = 10n ** 18n;

function snap(quotaWei: bigint, granted: boolean): SimulationSnapshot {
  return {
    kind: 'challenge-sponsor',
    maxGasLimit: 300_000n,
    quotaRemainingWei: quotaWei,
    capturedAt: NOW,
    source: 'evidence',
    blockNumber: 34_405_378n,
    allowedTargets: [REFERENCE_APP],
    allowedSelectors: [RUN],
    authorized: granted,
    paused: false,
  };
}
function sim(wallet: `0x${string}`, quota: bigint, granted: boolean, gas: bigint, fee: bigint) {
  return simulatePolicy({
    wallet, snapshot: snap(quota, granted), gasLimit: gas, maxFeePerGas: fee,
    target: REFERENCE_APP, selector: RUN, amountWei: 0n, nowSeconds: NOW,
  });
}

// Session 2 parity table: case -> recorded checkPayment decision.
test('A planned 150k x 1gwei, quota 0.02 -> Decision 0, leaves 0.01985', () => {
  const r = sim(A, PROS / 50n, true, 150_000n, GWEI);
  eq(r.verdict, 'accept', 'verdict'); eq(r.decisionCode, 0, 'decision');
  eq(r.reserveWei, 150_000_000_000_000n, 'reserve');
  eq(r.quotaRemainingAfterWei, 19_850_000_000_000_000n, 'remaining after');
});
test('B planned 150k x 1gwei, quota 0.01 -> Decision 0, leaves 0.00985', () => {
  const r = sim(B, PROS / 100n, true, 150_000n, GWEI);
  eq(r.decisionCode, 0, 'decision');
  eq(r.quotaRemainingAfterWei, 9_850_000_000_000_000n, 'remaining after');
});
test('C zero quota -> reject; quota boundary records Decision-9 condition', () => {
  const r = sim(C, 0n, false, 150_000n, GWEI);
  eq(r.verdict, 'reject', 'verdict');
  eq(r.checks.find((c) => c.id === 'quota')?.status, 'fail', 'quota check');
  eq(sim(C, 0n, true, 150_000n, GWEI).decisionCode, 9, 'isolated quota decision');
});
test('A gasLimit 300,001 -> Decision 8; 300,000 passes the bound', () => {
  eq(sim(A, PROS / 50n, true, 300_001n, GWEI).decisionCode, 8, 'over bound');
  eq(sim(A, PROS / 50n, true, 300_000n, GWEI).verdict, 'accept', 'at bound');
});
test('A exact edge 100k x 200gwei == quota -> Decision 0 at boundary', () => {
  const r = sim(A, PROS / 50n, true, 100_000n, 200n * GWEI);
  eq(r.decisionCode, 0, 'decision'); eq(r.atQuotaBoundary, true, 'at boundary');
  eq(r.quotaRemainingAfterWei, 0n, 'nothing left');
});
test('A over edge fee +1 wei -> Decision 9, shortfall 100,000 wei', () => {
  const r = sim(A, PROS / 50n, true, 100_000n, 200n * GWEI + 1n);
  eq(r.decisionCode, 9, 'decision');
  eq(r.quotaRemainingAfterWei, -100_000n, 'shortfall');
  eq(r.maxAffordableFeePerGas, 200n * GWEI, 'max affordable fee');
});
test('stale snapshot -> limited with age labelled; reject stays reject', () => {
  const stale = { ...snap(PROS / 50n, true), capturedAt: NOW - 3600n };
  const r = simulatePolicy({ wallet: A, snapshot: stale, gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN, nowSeconds: NOW });
  eq(r.verdict, 'limited', 'verdict'); eq(r.provenance.stale, true, 'stale');
  eq(r.provenance.ageSeconds, 3600n, 'age');
  assert(r.warnings.join(' ').includes('stale'), 'stale warning present');
});
test('unknown boundary -> limited, never silent accept', () => {
  const partial = { ...snap(PROS / 50n, true), allowedTargets: undefined };
  const r = simulatePolicy({ wallet: A, snapshot: partial, gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN, nowSeconds: NOW });
  eq(r.verdict, 'limited', 'verdict');
});
test('malformed inputs throw SimulationInputError', () => {
  const good = { wallet: A, snapshot: snap(PROS / 50n, true), gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN, nowSeconds: NOW };
  for (const bad of [
    { ...good, wallet: '0x1234' },
    { ...good, gasLimit: 0n },
    { ...good, gasLimit: -1n },
    { ...good, maxFeePerGas: '1' },
    { ...good, selector: '0xa444' },
    { ...good, snapshot: { ...snap(0n, true), quotaRemainingWei: -1n } },
    { ...good, snapshot: { ...snap(0n, true), capturedAt: NOW + 10_000n } },
  ]) {
    let threw = false;
    try { simulatePolicy(bad as never); } catch (e) { threw = e instanceof SimulationInputError; }
    assert(threw, `expected SimulationInputError for ${JSON.stringify(bad, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 80)}`);
  }
});
test('summary always carries the no-transaction-sent label', () => {
  assert(sim(A, PROS / 50n, true, 150_000n, GWEI).explanation.summary.includes('no transaction sent'), 'label');
  assert(sim(A, PROS / 50n, true, 300_001n, GWEI).explanation.summary.includes('no transaction sent'), 'label on reject');
});

// --- Quota explainability mirror (Phase 8.5.89 Session 4, S1) ---
// Same Session 2 parity cases, explained through the structured layer
// the Policy Engine / Transactions / Security Center surfaces render.
test('explain: A planned Decision 0, quota 0.02 -> 0.01985, provenance kept', () => {
  const e = explainSimulationResult(sim(A, PROS / 50n, true, 150_000n, GWEI));
  eq(e.outcome, 'accepted', 'outcome'); eq(e.raw.decisionCode, 0, 'decision');
  eq(e.quota.remainingBeforeWei, 20_000_000_000_000_000n, 'before');
  eq(e.quota.remainingAfterWei, 19_850_000_000_000_000n, 'after');
  eq(e.reserve?.reserveWei, 150_000_000_000_000n, 'reserve');
  eq(e.provenance.source, 'evidence', 'source'); eq(e.provenance.stale, false, 'fresh');
  eq(e.triggeredRule, null, 'no triggered rule on accept');
});
test('explain: B planned leaves 0.00985; C zero quota Decision 9 shortfall, zero stays zero', () => {
  eq(explainSimulationResult(sim(B, PROS / 100n, true, 150_000n, GWEI)).quota.remainingAfterWei, 9_850_000_000_000_000n, 'B after');
  const c = explainSimulationResult(sim(C, 0n, true, 150_000n, GWEI));
  eq(c.outcome, 'rejected', 'C outcome'); eq(c.raw.decisionCode, 9, 'C decision');
  eq(c.quota.remainingBeforeWei, 0n, 'genuine zero quota');
  eq(c.quota.shortfallWei, 150_000_000_000_000n, 'C shortfall');
});
test('explain: 300,000 passes, 300,001 Decision 8 excess 1 with remediation', () => {
  eq(explainSimulationResult(sim(A, PROS / 50n, true, 300_000n, GWEI)).outcome, 'accepted', 'at bound');
  const over = explainSimulationResult(sim(A, PROS / 50n, true, 300_001n, GWEI));
  eq(over.raw.decisionCode, 8, 'decision'); eq(over.triggeredRule, 'gas-limit', 'rule');
  eq(over.boundaries.find((b) => b.rule === 'gas-limit')?.excess, 1n, 'excess');
  assert(over.remediation?.detail.includes('300000'), 'remediation names bound');
});
test('explain: exact edge accepted nothing left; over edge shortfall 100,000 wei', () => {
  const edge = explainSimulationResult(sim(A, PROS / 50n, true, 100_000n, 200n * GWEI));
  eq(edge.outcome, 'accepted', 'edge outcome'); eq(edge.quota.remainingAfterWei, 0n, 'edge after');
  eq(edge.quota.shortfallWei, null, 'no shortfall at exact edge');
  const over = explainSimulationResult(sim(A, PROS / 50n, true, 100_000n, 200n * GWEI + 1n));
  eq(over.raw.decisionCode, 9, 'over decision'); eq(over.quota.shortfallWei, 100_000n, 'over shortfall');
});
test('explain: stale snapshot -> limited, stale label preserved', () => {
  const stale = { ...snap(PROS / 50n, true), capturedAt: NOW - 3600n };
  const r = simulatePolicy({ wallet: A, snapshot: stale, gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN, nowSeconds: NOW });
  const e = explainSimulationResult(r);
  eq(e.outcome, 'limited', 'outcome'); eq(e.provenance.stale, true, 'stale');
  assert(e.warnings.join(' ').includes('stale'), 'stale warning');
});
test('explain: omitted boundary -> limited unknown, never a pass', () => {
  const partial = { ...snap(PROS / 50n, true), authorized: undefined };
  const r = simulatePolicy({ wallet: A, snapshot: partial, gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN, nowSeconds: NOW });
  const e = explainSimulationResult(r);
  eq(e.outcome, 'limited', 'outcome');
  eq(e.boundaries.find((b) => b.rule === 'authorized')?.status, 'unknown', 'unknown boundary');
  eq(e.boundaries.find((b) => b.rule === 'authorized')?.current, null, 'unknown not zero');
});
test('explain: malformed result -> inconclusive, never throws', () => {
  for (const bad of [null, undefined, 42, {}, { verdict: 'maybe', checks: [] }]) {
    eq(explainSimulationResult(bad as never).outcome, 'inconclusive', 'inconclusive');
  }
});
test('explainRejectionCode: every reference code mapped; unknown inconclusive', () => {
  for (const r of REJECTION_REASONS) {
    const e = explainRejectionCode(r.code);
    assert(e.triggeredRule !== null, `${r.code} has a rule`);
    assert((e.remediation?.action.length ?? 0) > 0, `${r.code} has remediation`);
    eq(e.quota.remainingBeforeWei, null, `${r.code} quota unknown, not zero`);
  }
  eq(explainRejectionCode('UNKNOWN_ERROR').outcome, 'inconclusive', 'fallback inconclusive');
  eq(explainRejectionCode('USEROP_RECEIPT_TIMEOUT').outcome, 'inconclusive', 'timeout inconclusive');
  eq(explainRejectionCode('SOME_FUTURE_CODE').outcome, 'inconclusive', 'unknown code');
  eq(explainRejectionCode(undefined).outcome, 'inconclusive', 'missing code');
  eq(explainRejectionCode('QUOTA_EXCEEDED').triggeredRule, 'quota', 'quota rule');
});
test('explainRejectionCode: daily/window reset timing, unknown without context', () => {
  const daily = explainRejectionCode('DAILY_SPEND_EXCEEDED', { window: { nowSeconds: NOW } });
  eq(daily.boundaries[0]?.window?.resetsAt, (NOW / 86_400n + 1n) * 86_400n, 'daily reset');
  assert(daily.boundaries[0]?.window?.basis.includes('rollover'), 'rollover caveat');
  const win = explainRejectionCode('RATE_LIMITED', { window: { nowSeconds: NOW, windowSeconds: 3600n } });
  eq(win.boundaries[0]?.window?.resetsAt, (NOW / 3600n + 1n) * 3600n, 'window reset');
  eq(explainRejectionCode('RATE_LIMITED').boundaries[0]?.window?.resetsAt, null, 'reset unknown, not guessed');
});

test('S2 typo guard: unknown input/snapshot keys throw, never silently drop', () => {
  const base = { wallet: A, snapshot: snap(PROS / 50n, true), gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN, nowSeconds: NOW };
  for (const bad of [
    { ...base, amountWeii: PROS, maxValuePerTxWei: 1n },
    { ...base, amountWei: PROS, maxValuePerTxWeii: 1n },
    { ...base, snapshot: { ...snap(PROS / 50n, true), dailySpendRemainingWeii: 0n } },
  ]) {
    let threw = false;
    try { simulatePolicy(bad as never); } catch (e) { threw = e instanceof SimulationInputError; }
    assert(threw, 'typo key must throw SimulationInputError');
  }
});

console.log(`\npolicySimulation: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} policySimulation test(s) failed`);
