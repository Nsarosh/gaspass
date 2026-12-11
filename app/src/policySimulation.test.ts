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

console.log(`\npolicySimulation: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} policySimulation test(s) failed`);
