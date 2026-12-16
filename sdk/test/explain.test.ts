/**
 * explain.test.ts — quota explainability (Phase 8.5.89 Session 4, S1).
 *
 * Parity fixtures are the Session 2 ChallengeSponsor evidence cases
 * (evidence/challenge-sponsor/RESULTS.md + results.json, block
 * 34,405,378): A quota 0.02 PROS, B 0.01, C 0 not granted,
 * maxGasLimitPerTx 300,000, reserve = gasLimit x maxFeePerGas.
 * Recorded checkPayment decisions: planned A/B 150k x 1gwei -> 0,
 * C 150k x 1gwei -> 9, A 300,001 -> 8, A exact edge
 * 100k x 200gwei == 0.02 -> 0, over edge +1 wei fee -> 9.
 */
import { describe, expect, it } from 'vitest';
import {
  GasPassErrorCode,
  QuotaExceededError,
  RateLimitedError,
  UserOpTimeoutError,
  decodeSponsorshipError,
} from '../src/errors.js';
import {
  CHALLENGE_SPONSOR_DECISIONS,
  explainChallengeSponsorDecision,
  explainGasPassRejection,
  explainSimulation,
  formatQuotaExplanation,
  isKnownChallengeSponsorDecision,
} from '../src/explain.js';
import { simulatePolicy, type SimulationSnapshot } from '../src/simulate.js';
import { UNLIMITED } from '../src/types.js';

const GWEI = 1_000_000_000n;
const PROS = 10n ** 18n;
const NOW = 1_800_000_000n;
const BOUND = 300_000n;

describe('ChallengeSponsor parity with Session 2 evidence', () => {
  it('planned A run(0): Decision 0, reserve 0.00015, quota 0.02 -> 0.01985', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 0, gasLimit: 150_000n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: PROS / 50n, authorized: true,
      provenance: { source: 'evidence', capturedAt: NOW, blockNumber: 34_405_378n, nowSeconds: NOW },
    });
    expect(e.outcome).toBe('accepted');
    expect(e.confidence).toBe('cross-checked');
    expect(e.reserve?.reserveWei).toBe(150_000_000_000_000n);
    expect(e.quota.remainingBeforeWei).toBe(20_000_000_000_000_000n);
    expect(e.quota.remainingAfterWei).toBe(19_850_000_000_000_000n);
    expect(e.raw.decisionCode).toBe(0);
    expect(e.raw.decisionName).toBe('Approved');
    expect(e.provenance.blockNumber).toBe(34_405_378n);
    expect(e.provenance.stale).toBe(false);
    expect(e.triggeredRule).toBeNull();
  });

  it('planned B run(1): Decision 0 against 0.01 quota leaves 0.00985', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 0n, gasLimit: 150_000n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: PROS / 100n, authorized: true,
    });
    expect(e.outcome).toBe('accepted');
    expect(e.quota.remainingAfterWei).toBe(9_850_000_000_000_000n);
  });

  it('C zero quota, not granted: Decision 9, shortfall = full reserve, zero stays zero', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 9, gasLimit: 150_000n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: 0n, authorized: false,
    });
    expect(e.outcome).toBe('rejected');
    expect(e.triggeredRule).toBe('quota');
    expect(e.quota.remainingBeforeWei).toBe(0n); // genuine zero, not unknown
    expect(e.quota.shortfallWei).toBe(150_000_000_000_000n);
    expect(e.remediation?.additionalQuotaWei).toBe(150_000_000_000_000n);
    expect(e.remediation?.maxGasLimit).toBe(0n);
    expect(e.boundaries.find((b) => b.rule === 'authorized')?.status).toBe('fail');
    expect(e.warnings.join(' ')).toContain('no grant');
  });

  it('gasLimit 300,000 passes the bound; 300,001 -> Decision 8, excess 1', () => {
    const at = explainChallengeSponsorDecision({
      decisionCode: 0, gasLimit: 300_000n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: PROS / 50n,
    });
    expect(at.boundaries.find((b) => b.rule === 'gas-limit')?.status).toBe('pass');
    expect(at.outcome).toBe('accepted');
    const over = explainChallengeSponsorDecision({
      decisionCode: 8, gasLimit: 300_001n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: PROS / 50n,
    });
    expect(over.outcome).toBe('rejected');
    expect(over.triggeredRule).toBe('gas-limit');
    const gas = over.boundaries.find((b) => b.rule === 'gas-limit')!;
    expect(gas.current).toBe(300_001n);
    expect(gas.limit).toBe(300_000n);
    expect(gas.excess).toBe(1n);
    expect(over.remediation?.maxGasLimit).toBe(300_000n);
    expect(over.remediation?.detail).toContain('300000');
  });

  it('exact edge reserve == quota -> Decision 0, nothing left, not a shortfall', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 0, gasLimit: 100_000n, maxFeePerGasWei: 200n * GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: PROS / 50n,
    });
    expect(e.outcome).toBe('accepted');
    expect(e.quota.remainingAfterWei).toBe(0n);
    expect(e.quota.shortfallWei).toBeNull();
    expect(e.boundaries.find((b) => b.rule === 'quota')?.message).toContain('exact edge');
  });

  it('over edge by 1 wei of fee -> Decision 9, shortfall 100,000 wei, max fee 200 gwei', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 9, gasLimit: 100_000n, maxFeePerGasWei: 200n * GWEI + 1n,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: PROS / 50n,
    });
    expect(e.outcome).toBe('rejected');
    expect(e.quota.shortfallWei).toBe(100_000n);
    expect(e.remediation?.maxFeePerGasWei).toBe(200n * GWEI);
    expect(e.remediation?.additionalQuotaWei).toBe(100_000n);
  });

  it('over edge by exactly 1 wei of reserve -> shortfall 1 wei', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 9, gasLimit: 1n, maxFeePerGasWei: PROS / 50n + 1n,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: PROS / 50n,
    });
    expect(e.quota.shortfallWei).toBe(1n);
    expect(e.remediation?.additionalQuotaWei).toBe(1n);
  });
});

describe('ChallengeSponsor unknown / malformed / contradictory input', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 10, 42, 255])(
    'undocumented Decision %i -> inconclusive, no invented semantics',
    (code) => {
      const e = explainChallengeSponsorDecision({ decisionCode: code });
      expect(e.outcome).toBe('inconclusive');
      expect(e.confidence).toBe('inconclusive');
      expect(e.raw.decisionCode).toBe(code);
      expect(e.raw.decisionName).toBeNull();
      expect(e.summary).toContain('not documented');
    },
  );

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5, 256])(
    'malformed Decision %s -> inconclusive, raw preserved',
    (code) => {
      const e = explainChallengeSponsorDecision({ decisionCode: code });
      expect(e.outcome).toBe('inconclusive');
      expect(e.raw.decisionCode).toBeNull();
      expect(e.raw.decisionCodeRaw).toBe(String(code));
    },
  );

  it('known-code registry contains exactly the verified codes', () => {
    expect(Object.keys(CHALLENGE_SPONSOR_DECISIONS).sort()).toEqual(['0', '8', '9']);
    expect(isKnownChallengeSponsorDecision(8)).toBe(true);
    expect(isKnownChallengeSponsorDecision(7)).toBe(false);
    expect(isKnownChallengeSponsorDecision('8')).toBe(false);
  });

  it('code-only Decision 9: rejected but shortfall unknown, never zero', () => {
    const e = explainChallengeSponsorDecision({ decisionCode: 9 });
    expect(e.outcome).toBe('rejected');
    expect(e.confidence).toBe('reported');
    expect(e.quota.remainingBeforeWei).toBeNull();
    expect(e.quota.shortfallWei).toBeNull();
    expect(e.reserve).toBeNull();
    expect(formatQuotaExplanation(e)).toContain('unknown');
    expect(formatQuotaExplanation(e)).not.toContain('shortfall 0');
  });

  it('omitted gas bound: boundary unknown, code still reported', () => {
    const e = explainChallengeSponsorDecision({ decisionCode: 8, gasLimit: 300_001n });
    expect(e.outcome).toBe('rejected');
    expect(e.confidence).toBe('reported');
    expect(e.boundaries.find((b) => b.rule === 'gas-limit')?.status).toBe('unknown');
    expect(e.boundaries.find((b) => b.rule === 'gas-limit')?.limit).toBeNull();
  });

  it('contradiction: Approved but reserve over quota -> inconclusive', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 0, gasLimit: 150_000n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: 0n,
    });
    expect(e.outcome).toBe('inconclusive');
    expect(e.warnings.join(' ')).toContain('Contradiction');
  });

  it('contradiction: GasLimitTooHigh but gas within bound -> inconclusive', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 8, gasLimit: 150_000n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: PROS,
    });
    expect(e.outcome).toBe('inconclusive');
  });

  it('contradiction: InsufficientBudget but reserve fits -> inconclusive', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 9, gasLimit: 150_000n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: PROS,
    });
    expect(e.outcome).toBe('inconclusive');
  });

  it('Decision 8 with quota also failing: gas first, both boundaries shown', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 8, gasLimit: 300_001n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: 0n,
    });
    expect(e.outcome).toBe('rejected');
    expect(e.triggeredRule).toBe('gas-limit');
    expect(e.boundaries.find((b) => b.rule === 'quota')?.status).toBe('fail');
  });

  it('negative / float / NaN context values become unknown with warnings', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 9,
      gasLimit: -5n,
      maxFeePerGasWei: Number.NaN as never,
      quotaRemainingWei: 1.5 as never,
    });
    expect(e.outcome).toBe('rejected'); // code known; arithmetic unproven
    expect(e.confidence).toBe('reported');
    expect(e.quota.remainingBeforeWei).toBeNull();
    expect(e.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('unlimited quota: accepted, unlimited flagged, no fabricated remaining', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 0, gasLimit: 150_000n, maxFeePerGasWei: GWEI,
      maxGasLimitPerTx: BOUND, quotaRemainingWei: UNLIMITED,
    });
    expect(e.outcome).toBe('accepted');
    expect(e.quota.unlimited).toBe(true);
    expect(e.quota.remainingBeforeWei).toBeNull();
    expect(e.quota.remainingAfterWei).toBeNull();
  });

  it('stale provenance is labelled stale; missing provenance freshness unknown', () => {
    const stale = explainChallengeSponsorDecision({
      decisionCode: 0,
      provenance: { source: 'live-read', capturedAt: NOW - 3600n, nowSeconds: NOW },
    });
    expect(stale.provenance.stale).toBe(true);
    expect(stale.provenance.ageSeconds).toBe(3600n);
    expect(stale.warnings.join(' ')).toContain('stale');
    const unknown = explainChallengeSponsorDecision({ decisionCode: 0 });
    expect(unknown.provenance.stale).toBeNull();
    expect(unknown.provenance.capturedAt).toBeNull();
  });

  it('future capturedAt beyond skew: freshness unknown, not fresh', () => {
    const e = explainChallengeSponsorDecision({
      decisionCode: 0,
      provenance: { capturedAt: NOW + 10_000n, nowSeconds: NOW },
    });
    expect(e.provenance.stale).toBeNull();
    expect(e.provenance.ageSeconds).toBeNull();
  });
});

describe('GasPass rejections', () => {
  it('QUOTA_EXCEEDED with revert args: current/limit/shortfall exact', () => {
    const err = new QuotaExceededError('over', GasPassErrorCode.QUOTA_EXCEEDED, {
      details: { worstCaseCost: 1_000n, available: 999n },
      revertName: 'InsufficientQuota',
    });
    const e = explainGasPassRejection({ error: err, gasLimit: 100n, maxFeePerGasWei: 10n });
    expect(e.outcome).toBe('rejected');
    expect(e.triggeredRule).toBe('quota');
    expect(e.confidence).toBe('cross-checked');
    expect(e.quota.remainingBeforeWei).toBe(999n);
    expect(e.quota.shortfallWei).toBe(1n);
    expect(e.remediation?.additionalQuotaWei).toBe(1n);
    expect(e.remediation?.maxGasLimit).toBe(99n); // floor(999/10)
    expect(e.raw.errorCode).toBe('QUOTA_EXCEEDED');
    expect(e.raw.revertName).toBe('InsufficientQuota');
  });

  it('decoded on-chain InsufficientBudget revert -> sponsor-budget boundary', () => {
    // InsufficientBudget(uint256,uint256) selector via decode path is
    // covered in errors.test.ts; here a plain record exercises mapping.
    const e = explainGasPassRejection({
      error: { code: 'SPONSOR_BUDGET_EXHAUSTED', revertName: 'InsufficientBudget', message: 'budget', details: { worstCaseCost: 5n, available: 0n } },
    });
    expect(e.triggeredRule).toBe('sponsor-budget');
    // A sponsor-budget shortfall is not a quota shortfall
    // (bug-hunt 2026-12-16 10:30).
    expect(e.quota.shortfallWei).toBeNull();
    expect(e.remediation?.additionalQuotaWei).toBeNull();
    expect(e.boundaries[0]?.limit).toBe(0n); // genuine zero budget
  });

  it('MAX_SPEND_PER_TX shortfall is not reported as quota shortfall (bug-hunt 2026-12-16 10:30)', () => {
    const e = explainGasPassRejection({
      error: { code: 'MAX_SPEND_PER_TX_EXCEEDED', details: { worstCaseCost: 1_000n, maxSpendPerTx: 999n } },
    });
    expect(e.triggeredRule).toBe('max-spend-per-tx');
    expect(e.boundaries[0]?.excess).toBe(1n);
    expect(e.quota.shortfallWei).toBeNull();
    expect(e.remediation?.additionalQuotaWei).toBeNull();
  });

  it('GAS_BOUND_EXCEEDED component cap pair', () => {
    const e = explainGasPassRejection({
      error: { code: 'GAS_BOUND_EXCEEDED', details: { callGasLimit: 300_001n, cap: 300_000n } },
    });
    expect(e.boundaries[0]?.current).toBe(300_001n);
    expect(e.boundaries[0]?.excess).toBe(1n);
    expect(e.remediation?.maxGasLimit).toBe(300_000n);
  });

  it('gas floor (minimum direction): declared below floor, shortfall exact', () => {
    const e = explainGasPassRejection({
      error: { code: 'PM_POST_OP_GAS_TOO_LOW', details: { declared: 649_999n, floor: 650_000n } },
    });
    expect(e.boundaries[0]?.shortfall).toBe(1n);
    expect(e.boundaries[0]?.remainingAfter).toBe(-1n);
    expect(e.confidence).toBe('cross-checked');
  });

  it('DAILY_SPEND_EXCEEDED carries daily window reset (earliest, rollover caveat)', () => {
    const dayStart = (NOW / 86_400n) * 86_400n;
    const e = explainGasPassRejection({
      error: { code: 'DAILY_SPEND_EXCEEDED', details: { worstCaseCost: 10n, available: 0n } },
      window: { nowSeconds: NOW },
    });
    const w = e.boundaries[0]?.window;
    expect(w?.kind).toBe('daily');
    expect(w?.resetsAt).toBe(dayStart + 86_400n);
    expect(w?.secondsUntilReset).toBe(dayStart + 86_400n - NOW);
    expect(w?.basis).toContain('rollover');
    expect(e.remediation?.waitUntil).toBe(dayStart + 86_400n);
  });

  it('RATE_LIMITED window reset from windowSeconds; unknown without it', () => {
    const withWin = explainGasPassRejection({
      error: new RateLimitedError('rl'),
      window: { nowSeconds: NOW, windowSeconds: 3600n },
    });
    expect(withWin.boundaries[0]?.window?.resetsAt).toBe((NOW / 3600n + 1n) * 3600n);
    const without = explainGasPassRejection({ error: new RateLimitedError('rl') });
    expect(without.boundaries[0]?.window?.resetsAt).toBeNull();
    expect(without.boundaries[0]?.window?.basis).toContain('unknown');
  });

  it('past explicit reset time: seconds-until-reset unknown + warning', () => {
    const e = explainGasPassRejection({
      error: { code: 'DAILY_SPEND_EXCEEDED', details: { worstCaseCost: 10n, available: 0n } },
      window: { nowSeconds: NOW, dailyResetsAt: NOW - 1n },
    });
    expect(e.boundaries[0]?.window?.secondsUntilReset).toBeNull();
    expect(e.warnings.join(' ')).toContain('not in the future');
  });

  it('UNKNOWN_ERROR and receipt timeout are inconclusive, not rejections', () => {
    const unknown = explainGasPassRejection({ error: { code: 'UNKNOWN_ERROR', message: '?' } });
    expect(unknown.outcome).toBe('inconclusive');
    const timeout = explainGasPassRejection({ error: new UserOpTimeoutError('no receipt') });
    expect(timeout.outcome).toBe('inconclusive');
    expect(timeout.remediation?.detail).toContain('UNKNOWN');
  });

  it('unknown code string -> inconclusive, raw preserved, no invented rule', () => {
    const e = explainGasPassRejection({ error: { code: 'SOME_FUTURE_CODE', message: 'x' } });
    expect(e.outcome).toBe('inconclusive');
    expect(e.raw.errorCode).toBe('SOME_FUTURE_CODE');
    expect(e.triggeredRule).toBeNull();
  });

  it('missing error -> inconclusive; malformed details -> unknown numbers', () => {
    expect(explainGasPassRejection({ error: undefined }).outcome).toBe('inconclusive');
    expect(explainGasPassRejection({ error: null }).outcome).toBe('inconclusive');
    const e = explainGasPassRejection({
      error: { code: 'QUOTA_EXCEEDED', details: { worstCaseCost: Number.POSITIVE_INFINITY, available: -1n } },
    });
    expect(e.outcome).toBe('rejected');
    expect(e.boundaries[0]?.current).toBeNull();
    expect(e.boundaries[0]?.limit).toBeNull();
    expect(e.quota.shortfallWei).toBeNull();
    expect(e.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('every GasPassErrorCode has an explanation rule (exhaustive)', () => {
    for (const code of Object.values(GasPassErrorCode)) {
      const e = explainGasPassRejection({ error: { code, message: 'm' } });
      expect(e.raw.errorCode).toBe(code);
      expect(e.boundaries.length).toBe(1);
      expect(e.remediation?.action.length).toBeGreaterThan(0);
      // Inconclusive by design: unknown decode, receipt/batch
      // timeouts (not failure verdicts), and wallet-provider errors
      // (no sponsorship verdict exists). Everything else is a plain
      // rejection.
      const inconclusive = [
        'UNKNOWN_ERROR',
        'USEROP_RECEIPT_TIMEOUT',
        'WALLET_PROVIDER_ERROR',
        'WALLET_CALLS_TIMEOUT',
      ];
      expect(e.outcome).toBe(inconclusive.includes(code) ? 'inconclusive' : 'rejected');
    }
  });

  it('unknown failure value is decoded first (AA25 -> replay)', () => {
    const decoded = decodeSponsorshipError(new Error('AA25 invalid account nonce'));
    const e = explainGasPassRejection({ error: new Error('AA25 invalid account nonce') });
    expect(e.raw.errorCode).toBe(decoded.code);
    expect(e.triggeredRule).toBe('nonce');
  });
});

describe('simulation unification', () => {
  const A = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54';
  const REFERENCE_APP = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
  const snap = (over: Partial<SimulationSnapshot> = {}): SimulationSnapshot => ({
    kind: 'challenge-sponsor',
    maxGasLimit: BOUND,
    quotaRemainingWei: PROS / 50n,
    capturedAt: NOW,
    source: 'evidence',
    blockNumber: 34_405_378n,
    allowedTargets: [REFERENCE_APP],
    allowedSelectors: ['0xa444f5e9'],
    authorized: true,
    paused: false,
    ...over,
  });
  const sim = (gas: bigint, fee: bigint, over: Partial<SimulationSnapshot> = {}, now = NOW) =>
    simulatePolicy({
      wallet: A as never, snapshot: snap(over), gasLimit: gas, maxFeePerGas: fee,
      target: REFERENCE_APP, selector: '0xa444f5e9', amountWei: 0n, nowSeconds: now,
    });

  it('accept parity: Decision 0 preserved, quota after exact', () => {
    const e = explainSimulation(sim(150_000n, GWEI));
    expect(e.outcome).toBe('accepted');
    expect(e.confidence).toBe('derived');
    expect(e.raw.decisionCode).toBe(0);
    expect(e.quota.remainingAfterWei).toBe(19_850_000_000_000_000n);
    expect(e.provenance.source).toBe('evidence');
    expect(e.provenance.stale).toBe(false);
  });

  it('reject parity: 300,001 -> Decision 8; over-edge -> Decision 9 shortfall', () => {
    const gas = explainSimulation(sim(300_001n, GWEI));
    expect(gas.outcome).toBe('rejected');
    expect(gas.raw.decisionCode).toBe(8);
    expect(gas.triggeredRule).toBe('gas-limit');
    const quota = explainSimulation(sim(100_000n, 200n * GWEI + 1n));
    expect(quota.raw.decisionCode).toBe(9);
    expect(quota.quota.shortfallWei).toBe(100_000n);
    expect(quota.boundaries.find((b) => b.rule === 'quota')?.shortfall).toBe(100_000n);
  });

  it('stale snapshot -> limited outcome, stale label preserved', () => {
    const e = explainSimulation(sim(150_000n, GWEI, {}, NOW + 3600n));
    expect(e.outcome).toBe('limited');
    expect(e.provenance.stale).toBe(true);
    expect(e.warnings.join(' ')).toContain('stale');
  });

  it('omitted boundary -> limited with unknown boundary, not a pass', () => {
    const e = explainSimulation(sim(150_000n, GWEI, { authorized: undefined }));
    expect(e.outcome).toBe('limited');
    expect(e.boundaries.find((b) => b.rule === 'authorized')?.status).toBe('unknown');
    expect(e.triggeredRule).toBe('authorized');
  });

  it('daily/window boundaries get reset timing from window context', () => {
    const gaspass = simulatePolicy({
      wallet: A as never,
      snapshot: {
        kind: 'gaspass-policy', maxGasLimit: 2_000_000n, quotaRemainingWei: PROS,
        capturedAt: NOW, source: 'manual', maxSpendPerTxWei: 0n,
        sponsorBudgetRemainingWei: PROS, dailySpendRemainingWei: 0n,
        dailyTxRemaining: 5n, windowTxRemaining: 0n,
        allowedTargets: [REFERENCE_APP], allowedSelectors: ['0xa444f5e9'],
        authorized: true, policyStatus: 'ACTIVE', policyExpiry: 0n,
      },
      gasLimit: 150_000n, maxFeePerGas: GWEI, target: REFERENCE_APP,
      selector: '0xa444f5e9', nowSeconds: NOW,
    });
    const e = explainSimulation(gaspass, { window: { nowSeconds: NOW, windowSeconds: 3600n } });
    expect(e.outcome).toBe('rejected');
    expect(e.triggeredRule).toBe('daily-spend');
    const daily = e.boundaries.find((b) => b.rule === 'daily-spend')!;
    expect(daily.window?.resetsAt).toBe((NOW / 86_400n + 1n) * 86_400n);
    expect(daily.remediation?.waitUntil).toBe(daily.window?.resetsAt);
    const win = e.boundaries.find((b) => b.rule === 'window-tx-count')!;
    expect(win.window?.resetsAt).toBe((NOW / 3600n + 1n) * 3600n);
    expect(win.shortfall).toBe(1n); // 1 tx against 0 remaining
  });

  it('malformed simulation result -> inconclusive, never throws', () => {
    for (const bad of [null, undefined, 42, 'x', {}, { verdict: 'maybe', checks: [] }, { verdict: 'accept' }]) {
      const e = explainSimulation(bad as never);
      expect(e.outcome).toBe('inconclusive');
      expect(e.quota.remainingBeforeWei).toBeNull();
    }
  });

  it('format: exact values, unknowns as unknown, raw + provenance lines', () => {
    const text = formatQuotaExplanation(explainSimulation(sim(100_000n, 200n * GWEI + 1n)));
    expect(text).toContain('decision=9 (InsufficientBudget)');
    expect(text).toContain('shortfall 100000 wei');
    expect(text).toContain('source=evidence');
    expect(text).toContain('stale=false');
  });
});
