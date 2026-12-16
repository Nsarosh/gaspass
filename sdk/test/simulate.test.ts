/**
 * simulate.test.ts — policy simulation / dry-run (Phase 8.5.88 S3, S2).
 *
 * Parity fixtures are the Session 2 ChallengeSponsor evidence cases
 * (evidence/challenge-sponsor/RESULTS.md + STEP0_GATE.md, block
 * 34,405,378): maxGasLimitPerTx 300,000, allowedTarget ReferenceApp,
 * allowedSelector run(uint256) 0xa444f5e9, paused=false; wallet A quota
 * 0.02 PROS granted, B 0.01 granted, C 0 not granted. Expected decisions
 * are the recorded checkPayment outcomes — not re-derived here.
 */
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../src/errors.js';
import {
  simulatePolicy,
  type SimulatePolicyInput,
  type SimulationSnapshot,
} from '../src/simulate.js';
import { UNLIMITED } from '../src/types.js';

const A = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54';
const B = '0xEf2a814B2e8Ac9343A641f81C66622C826a256eF';
const C = '0x2562062283089520b89c9D62401B26e9D5C4E375';
const REFERENCE_APP = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const RUN_SELECTOR = '0xa444f5e9';
const NOW = 1_800_000_000n;
const GWEI = 1_000_000_000n;
const PROS = 10n ** 18n;

function challengeSnapshot(quotaWei: bigint, granted: boolean): SimulationSnapshot {
  return {
    kind: 'challenge-sponsor',
    maxGasLimit: 300_000n,
    quotaRemainingWei: quotaWei,
    capturedAt: NOW,
    source: 'evidence',
    blockNumber: 34_405_378n,
    allowedTargets: [REFERENCE_APP],
    allowedSelectors: [RUN_SELECTOR],
    authorized: granted,
    paused: false,
  };
}

function simulate(wallet: string, quotaWei: bigint, granted: boolean, gasLimit: bigint, maxFeePerGas: bigint) {
  return simulatePolicy({
    wallet: wallet as never,
    snapshot: challengeSnapshot(quotaWei, granted),
    gasLimit,
    maxFeePerGas,
    target: REFERENCE_APP,
    selector: RUN_SELECTOR,
    amountWei: 0n,
    nowSeconds: NOW,
  });
}

describe('parity with Session 2 checkPayment evidence', () => {
  it('planned A run(0): 150,000 x 1 gwei -> Decision 0 Approved, reserve 0.00015 PROS', () => {
    const r = simulate(A, PROS / 50n, true, 150_000n, GWEI); // quota 0.02
    expect(r.verdict).toBe('accept');
    expect(r.decisionCode).toBe(0);
    expect(r.decisionName).toBe('Approved');
    expect(r.reserveWei).toBe(150_000_000_000_000n);
    // On-chain A quota went 0.02 -> 0.01985 PROS (tx 0xda5df4e6...520d).
    expect(r.quotaRemainingAfterWei).toBe(19_850_000_000_000_000n);
    expect(r.simulation).toBe(true);
  });

  it('planned B run(1): 150,000 x 1 gwei against 0.01 quota -> Decision 0, leaves 0.00985', () => {
    const r = simulate(B, PROS / 100n, true, 150_000n, GWEI);
    expect(r.verdict).toBe('accept');
    expect(r.decisionCode).toBe(0);
    expect(r.quotaRemainingAfterWei).toBe(9_850_000_000_000_000n);
  });

  it('C zero-quota (granted=false): -> Decision 9 InsufficientBudget boundary also fails', () => {
    const r = simulate(C, 0n, false, 150_000n, GWEI);
    expect(r.verdict).toBe('reject');
    // Authorization fails first in validation order, so no numeric code is
    // claimed; the quota boundary itself must still record the Decision-9
    // condition (reserve > remaining 0).
    const quota = r.checks.find((c) => c.id === 'quota')!;
    expect(quota.status).toBe('fail');
    expect(quota.remaining).toBe(-150_000_000_000_000n);
    expect(r.checks.find((c) => c.id === 'authorized')!.status).toBe('fail');
  });

  it('C quota boundary in isolation (granted) -> Decision 9 exactly', () => {
    const r = simulate(C, 0n, true, 150_000n, GWEI);
    expect(r.verdict).toBe('reject');
    expect(r.decisionCode).toBe(9);
    expect(r.decisionName).toBe('InsufficientBudget');
  });

  it('A gasLimit 300,001 -> Decision 8 GasLimitTooHigh (bound is inclusive at 300,000)', () => {
    const over = simulate(A, PROS / 50n, true, 300_001n, GWEI);
    expect(over.verdict).toBe('reject');
    expect(over.decisionCode).toBe(8);
    expect(over.decisionName).toBe('GasLimitTooHigh');
    expect(over.explanation.remediation).toContain('300000');
    const atBound = simulate(A, PROS / 50n, true, 300_000n, GWEI);
    expect(atBound.checks.find((c) => c.id === 'gas-limit')!.status).toBe('pass');
    expect(atBound.verdict).toBe('accept');
  });

  it('A exact edge: 100,000 x 200 gwei == remaining 0.02 -> Decision 0, at boundary', () => {
    const r = simulate(A, PROS / 50n, true, 100_000n, 200n * GWEI);
    expect(r.verdict).toBe('accept');
    expect(r.decisionCode).toBe(0);
    expect(r.reserveWei).toBe(20_000_000_000_000_000n);
    expect(r.quotaRemainingAfterWei).toBe(0n);
    expect(r.atQuotaBoundary).toBe(true);
  });

  it('A over edge: fee +1 wei -> reserve 0.02 PROS + 100,000 wei -> Decision 9', () => {
    const r = simulate(A, PROS / 50n, true, 100_000n, 200n * GWEI + 1n);
    expect(r.verdict).toBe('reject');
    expect(r.decisionCode).toBe(9);
    expect(r.reserveWei).toBe(20_000_000_000_100_000n);
    expect(r.quotaRemainingAfterWei).toBe(-100_000n);
    expect(r.maxAffordableFeePerGas).toBe(200n * GWEI);
    expect(r.explanation.remediation).toContain('200000000000');
  });

  it('post-tx A/B quota states: a second identical call still fits, reserve unchanged', () => {
    // After Session 2: A 0.01985, B 0.00985 remaining.
    expect(simulate(A, 19_850_000_000_000_000n, true, 150_000n, GWEI).quotaRemainingAfterWei).toBe(19_700_000_000_000_000n);
    expect(simulate(B, 9_850_000_000_000_000n, true, 150_000n, GWEI).verdict).toBe('accept');
  });
});

describe('GasPass policy boundaries', () => {
  const gaspass = (over: Partial<SimulationSnapshot> = {}): SimulationSnapshot => ({
    kind: 'gaspass-policy',
    maxGasLimit: 2_000_000n,
    quotaRemainingWei: PROS,
    capturedAt: NOW,
    source: 'manual',
    maxSpendPerTxWei: PROS / 2n,
    sponsorBudgetRemainingWei: 10n * PROS,
    dailySpendRemainingWei: PROS,
    dailyTxRemaining: 5n,
    windowTxRemaining: 2n,
    allowedTargets: [REFERENCE_APP],
    allowedSelectors: [RUN_SELECTOR],
    authorized: true,
    policyStatus: 'ACTIVE',
    policyExpiry: 0n,
    ...over,
  });
  const run = (snap: SimulationSnapshot, gasLimit = 150_000n, fee = GWEI) =>
    simulatePolicy({ wallet: A, snapshot: snap, gasLimit, maxFeePerGas: fee, target: REFERENCE_APP, selector: RUN_SELECTOR, nowSeconds: NOW });

  it('accepts when every GasPass boundary passes; no checkPayment code invented beyond Approved', () => {
    const r = run(gaspass());
    expect(r.verdict).toBe('accept');
    expect(r.checks.every((c) => c.status === 'pass')).toBe(true);
  });

  it('maxSpendPerTx 0 = unlimited; a finite cap below the reserve rejects', () => {
    expect(run(gaspass({ maxSpendPerTxWei: 0n })).verdict).toBe('accept');
    const r = run(gaspass({ maxSpendPerTxWei: 1n }));
    expect(r.verdict).toBe('reject');
    expect(r.decisionCode).toBeNull(); // GasPass-only boundary: no invented code
    expect(r.explanation.boundary).toContain('maxSpendPerTx');
  });

  it('UNLIMITED quota/budget/daily pass with null remaining; exhausted counts reject', () => {
    const r = run(gaspass({ quotaRemainingWei: UNLIMITED, sponsorBudgetRemainingWei: UNLIMITED, dailySpendRemainingWei: UNLIMITED, dailyTxRemaining: UNLIMITED, windowTxRemaining: UNLIMITED }));
    expect(r.verdict).toBe('accept');
    expect(r.quotaRemainingAfterWei).toBeNull();
    expect(r.maxAffordableGasLimit).toBeNull();
    expect(run(gaspass({ dailyTxRemaining: 0n })).verdict).toBe('reject');
    expect(run(gaspass({ windowTxRemaining: 0n })).explanation.boundary).toContain('window');
  });

  it('paused/non-ACTIVE/expired/unauthorized/non-allowlisted each reject with remediation', () => {
    for (const snap of [
      gaspass({ policyStatus: 'PAUSED' }),
      gaspass({ policyStatus: 'REVOKED' }),
      gaspass({ policyExpiry: NOW - 1n }),
      gaspass({ authorized: false }),
      gaspass({ allowedTargets: [] }),
      gaspass({ allowedSelectors: ['0xdeadbeef'] }),
    ]) {
      const r = run(snap);
      expect(r.verdict).toBe('reject');
      expect(r.explanation.remediation).toBeTruthy();
    }
    // Expiry is valid through the expiry second itself.
    expect(run(gaspass({ policyExpiry: NOW })).verdict).toBe('accept');
  });

  it('omitted optional state is unknown -> limited, never a silent accept', () => {
    const r = run(gaspass({ dailyTxRemaining: undefined, allowedTargets: undefined }));
    expect(r.verdict).toBe('limited');
    expect(r.decisionCode).toBeNull();
    expect(r.checks.filter((c) => c.status === 'unknown').length).toBe(2);
  });

  it('value is excluded from the reserve; a non-zero value with no cap is unknown, not a pass', () => {
    const base = { wallet: A, snapshot: gaspass(), gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN_SELECTOR, nowSeconds: NOW } as const;
    const noCap = simulatePolicy({ ...base, amountWei: 5n * PROS });
    expect(noCap.reserveWei).toBe(150_000_000_000_000n);
    // A-Z S1: previously 'accept' — no boundary had evaluated the value.
    expect(noCap.verdict).toBe('limited');
    expect(noCap.checks.find((c) => c.id === 'value')?.status).toBe('unknown');
    expect(simulatePolicy({ ...base, amountWei: 5n * PROS, maxValuePerTxWei: PROS }).verdict).toBe('reject');
  });
});

describe('provenance, staleness, boundary arithmetic', () => {
  it('stale snapshot downgrades accept to limited and labels age/source/block', () => {
    const snap = { ...challengeSnapshot(PROS / 50n, true), capturedAt: NOW - 3600n };
    const r = simulatePolicy({ wallet: A, snapshot: snap, gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN_SELECTOR, nowSeconds: NOW });
    expect(r.verdict).toBe('limited');
    expect(r.provenance).toMatchObject({ source: 'evidence', ageSeconds: 3600n, stale: true, blockNumber: 34_405_378n });
    expect(r.warnings.join(' ')).toContain('stale');
    // A reject stays a reject even when stale (failures are not softened).
    const rej = simulatePolicy({ wallet: A, snapshot: snap, gasLimit: 300_001n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN_SELECTOR, nowSeconds: NOW });
    expect(rej.verdict).toBe('reject');
    expect(rej.decisionCode).toBe(8);
  });

  it('zero fee -> reserve 0 but verdict limited (pricing unproven)', () => {
    const r = simulate(A, 0n, true, 150_000n, 0n);
    expect(r.reserveWei).toBe(0n);
    expect(r.verdict).toBe('limited');
    expect(r.maxAffordableGasLimit).toBeNull();
  });

  it('maxAffordableGasLimit floors exactly at the quota edge', () => {
    // quota 0.02, fee 3 gwei: floor(2e16 / 3e9) = 6,666,666 (reserve 19,999,998,000,000,000 <= quota; +1 gas exceeds)
    const r = simulate(A, PROS / 50n, true, 100_000n, 3n * GWEI);
    expect(r.maxAffordableGasLimit).toBe(6_666_666n);
    expect(6_666_666n * 3n * GWEI <= PROS / 50n).toBe(true);
    expect(6_666_667n * 3n * GWEI > PROS / 50n).toBe(true);
  });

  it('is deterministic and does not mutate its input', () => {
    const snap = challengeSnapshot(PROS / 50n, true);
    const before = JSON.stringify(snap, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    const args = { wallet: A, snapshot: snap, gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP, selector: RUN_SELECTOR, nowSeconds: NOW } as const;
    expect(simulatePolicy(args)).toEqual(simulatePolicy(args));
    expect(JSON.stringify(snap, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).toBe(before);
  });
});

describe('malformed input -> typed ValidationError, never silent accept', () => {
  const good = (): SimulatePolicyInput => ({
    wallet: A,
    snapshot: challengeSnapshot(PROS / 50n, true),
    gasLimit: 150_000n,
    maxFeePerGas: GWEI,
    target: REFERENCE_APP,
    selector: RUN_SELECTOR,
    nowSeconds: NOW,
  });
  const bad: Array<[string, () => unknown]> = [
    ['null input', () => simulatePolicy(null as never)],
    ['bad wallet', () => simulatePolicy({ ...good(), wallet: '0x1234' as never })],
    ['zero wallet', () => simulatePolicy({ ...good(), wallet: '0x0000000000000000000000000000000000000000' as never })],
    ['zero target', () => simulatePolicy({ ...good(), target: '0x0000000000000000000000000000000000000000' as never })],
    ['short selector', () => simulatePolicy({ ...good(), selector: '0xa444' as never })],
    ['long selector', () => simulatePolicy({ ...good(), selector: '0xa444f5e900' as never })],
    ['zero gasLimit', () => simulatePolicy({ ...good(), gasLimit: 0n })],
    ['negative gasLimit', () => simulatePolicy({ ...good(), gasLimit: -1n })],
    ['float gasLimit', () => simulatePolicy({ ...good(), gasLimit: 150_000 as never })],
    ['string fee', () => simulatePolicy({ ...good(), maxFeePerGas: '1' as never })],
    ['negative amount', () => simulatePolicy({ ...good(), amountWei: -1n })],
    ['missing snapshot', () => simulatePolicy({ ...good(), snapshot: undefined as never })],
    ['missing quota', () => simulatePolicy({ ...good(), snapshot: { ...challengeSnapshot(0n, true), quotaRemainingWei: undefined as never } })],
    ['negative quota', () => simulatePolicy({ ...good(), snapshot: challengeSnapshot(-1n, true) })],
    ['zero maxGasLimit', () => simulatePolicy({ ...good(), snapshot: { ...challengeSnapshot(0n, true), maxGasLimit: 0n } })],
    ['unknown source', () => simulatePolicy({ ...good(), snapshot: { ...challengeSnapshot(0n, true), source: 'live' as never } })],
    ['unknown kind', () => simulatePolicy({ ...good(), snapshot: { ...challengeSnapshot(0n, true), kind: 'other' as never } })],
    ['bad allowlist entry', () => simulatePolicy({ ...good(), snapshot: { ...challengeSnapshot(0n, true), allowedTargets: ['nope' as never] } })],
    ['future snapshot', () => simulatePolicy({ ...good(), snapshot: { ...challengeSnapshot(0n, true), capturedAt: NOW + 10_000n } })],
    ['reserve overflows uint256', () => simulatePolicy({ ...good(), gasLimit: 2n ** 200n, maxFeePerGas: 2n ** 100n })],
    // Bug-hunt 2026-12-16: snapshot bound itself was uncapped, and a
    // zero allowlist target is impossible evidence (zero-selector parity).
    ['maxGasLimit overflows uint256', () => simulatePolicy({ ...good(), snapshot: { ...challengeSnapshot(0n, true), maxGasLimit: 2n ** 256n } })],
    ['zero allowed target', () => simulatePolicy({ ...good(), snapshot: { ...challengeSnapshot(0n, true), allowedTargets: ['0x0000000000000000000000000000000000000000' as never] } })],
  ];
  for (const [name, fn] of bad) {
    it(name, () => expect(fn).toThrow(ValidationError));
  }
});
