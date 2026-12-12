import { describe, expect, it } from 'vitest';
import {
  SPONSOR_RISK_INDICATOR_IDS,
  assessSponsorRisk,
  formatSponsorRiskAssessment,
  type AssessSponsorRiskInput,
} from '../src/sponsorRisk.js';

/** Complete, healthy evidence — every indicator judged, all low. */
const HEALTHY: AssessSponsorRiskInput = {
  paymasterLive: true,
  paymasterPaused: false,
  depositWei: 10_000n,
  reservedWei: 1_000n,
  budgetTotalWei: 10_000n,
  budgetSpentWei: 1_000n,
  defenderConfigured: true,
  defenderTripped: false,
  defenderHalted: false,
  spendRateWeiPerSecond: 10n,
  spendRateThresholdWeiPerSecond: 100n,
  failedAttempts: 1n,
  totalAttempts: 100n,
  reconciledOps: 50n,
  mismatchedOps: 0n,
  observedAtSeconds: 1_000n,
  nowSeconds: 1_100n,
  provenance: { source: 'on-chain reads', detail: 'test fixture' },
};

const byId = (a: ReturnType<typeof assessSponsorRisk>, id: string) =>
  a.indicators.find((i) => i.id === id)!;

describe('assessSponsorRisk — honesty rules', () => {
  it('empty evidence: everything UNKNOWN, overall UNKNOWN, no score', () => {
    const a = assessSponsorRisk({});
    expect(a.overallLevel).toBe('unknown');
    expect(a.worstKnownLevel).toBeNull();
    expect(a.completeness).toEqual({ known: 0, unknown: 8, total: 8, coverageBps: 0 });
    expect(a.confidence).toBe('low');
    expect(a.indicators.map((i) => i.id)).toEqual([...SPONSOR_RISK_INDICATOR_IDS]);
    expect(a.indicators.every((i) => i.level === 'unknown' && i.value === null)).toBe(true);
    expect(a.indicators.every((i) => i.missingInputs.length > 0)).toBe(true);
    expect('score' in a).toBe(false);
    expect(formatSponsorRiskAssessment(a)).toContain('sponsorRisk=UNKNOWN');
  });

  it('complete healthy evidence: overall low, high confidence', () => {
    const a = assessSponsorRisk(HEALTHY);
    expect(a.overallLevel).toBe('low');
    expect(a.completeness.coverageBps).toBe(10_000);
    expect(a.confidence).toBe('high');
    expect(a.unknownIndicators).toEqual([]);
    expect(a.indicators.every((i) => i.level === 'low' && i.remediation === null)).toBe(true);
    expect(a.indicators.every((i) => i.provenance.source === 'on-chain reads')).toBe(true);
  });

  it('all-low but incomplete evidence is UNKNOWN overall, never low', () => {
    const { reconciledOps: _r, mismatchedOps: _m, ...rest } = HEALTHY;
    const a = assessSponsorRisk(rest);
    expect(a.worstKnownLevel).toBe('low');
    expect(a.overallLevel).toBe('unknown');
    expect(a.unknownIndicators).toEqual(['settlement-integrity']);
    expect(a.summary).toContain('UNKNOWN');
    expect(a.notes.join(' ')).toContain('not low');
  });

  it('a critical indicator is never averaged away by healthy ones', () => {
    const a = assessSponsorRisk({ ...HEALTHY, paymasterPaused: true });
    expect(a.overallLevel).toBe('critical');
    expect(a.drivers).toEqual(['paymaster-liveness']);
  });

  it('known impairment stands even with unknown indicators', () => {
    const a = assessSponsorRisk({ defenderConfigured: false });
    expect(a.overallLevel).toBe('elevated');
    expect(a.drivers).toEqual(['defender-protection']);
    expect(a.unknownIndicators).toHaveLength(7);
    expect(a.confidence).toBe('low');
  });

  it('zero denominators are UNKNOWN, not 0%', () => {
    const a = assessSponsorRisk({
      failedAttempts: 0n, totalAttempts: 0n,
      budgetTotalWei: 0n, budgetSpentWei: 0n,
      reconciledOps: 0n, mismatchedOps: 0n,
    });
    expect(byId(a, 'failure-rate').level).toBe('unknown');
    expect(byId(a, 'failure-rate').explanation).toContain('not a 0% failure rate');
    expect(byId(a, 'budget-utilization').level).toBe('unknown');
    expect(byId(a, 'budget-utilization').explanation).toContain('unlimited');
    expect(byId(a, 'settlement-integrity').level).toBe('unknown');
  });

  it('null means not read; 0/false are observations', () => {
    const unread = assessSponsorRisk({ paymasterLive: null, paymasterPaused: null });
    expect(byId(unread, 'paymaster-liveness').level).toBe('unknown');
    const observed = assessSponsorRisk({ paymasterLive: false });
    expect(byId(observed, 'paymaster-liveness').level).toBe('critical');
    expect(byId(observed, 'paymaster-liveness').missingInputs).toEqual(['paymasterPaused']);
  });
});

describe('assessSponsorRisk — indicator thresholds', () => {
  it('deposit coverage boundaries', () => {
    const lvl = (depositWei: bigint, reservedWei: bigint) =>
      byId(assessSponsorRisk({ depositWei, reservedWei }), 'deposit-coverage').level;
    expect(lvl(999n, 1_000n)).toBe('critical');
    expect(lvl(1_000n, 1_000n)).toBe('elevated');
    expect(lvl(1_500n, 1_000n)).toBe('moderate');
    expect(lvl(3_000n, 1_000n)).toBe('low');
    expect(lvl(0n, 0n)).toBe('moderate');
    expect(lvl(5n, 0n)).toBe('low');
  });

  it('reserved scope is labelled as an upper bound', () => {
    const a = assessSponsorRisk({
      depositWei: 10_000n, reservedWei: 1_000n,
      reservedScope: "queried user's remaining quota only",
    });
    expect(byId(a, 'deposit-coverage').explanation).toContain('upper bound');
  });

  it('budget utilization boundaries', () => {
    const lvl = (spent: bigint) =>
      byId(assessSponsorRisk({ budgetTotalWei: 10_000n, budgetSpentWei: spent }),
        'budget-utilization').level;
    expect(lvl(6_999n)).toBe('low');
    expect(lvl(7_000n)).toBe('moderate');
    expect(lvl(8_500n)).toBe('elevated');
    expect(lvl(9_500n)).toBe('critical');
    expect(lvl(12_000n)).toBe('critical'); // overspend >100% still judged
  });

  it('defender: tripped critical, absent elevated, partial unknown', () => {
    expect(byId(assessSponsorRisk({ defenderTripped: true }), 'defender-protection').level)
      .toBe('critical');
    expect(byId(assessSponsorRisk({ defenderConfigured: false }), 'defender-protection').level)
      .toBe('elevated');
    expect(byId(assessSponsorRisk({ defenderConfigured: true }), 'defender-protection').level)
      .toBe('unknown');
  });

  it('spend velocity: disabled cap moderate, at threshold critical', () => {
    const lvl = (rate: bigint, cap: bigint) =>
      byId(assessSponsorRisk({ spendRateWeiPerSecond: rate, spendRateThresholdWeiPerSecond: cap }),
        'spend-velocity').level;
    expect(lvl(10n, 0n)).toBe('moderate');
    expect(lvl(49n, 100n)).toBe('low');
    expect(lvl(50n, 100n)).toBe('moderate');
    expect(lvl(80n, 100n)).toBe('elevated');
    expect(lvl(100n, 100n)).toBe('critical');
  });

  it('failure rate boundaries + thin-sample caveat', () => {
    const lvl = (f: bigint, t: bigint) =>
      byId(assessSponsorRisk({ failedAttempts: f, totalAttempts: t }), 'failure-rate');
    expect(lvl(9n, 100n).level).toBe('low');
    expect(lvl(10n, 100n).level).toBe('moderate');
    expect(lvl(25n, 100n).level).toBe('elevated');
    expect(lvl(50n, 100n).level).toBe('critical');
    expect(lvl(1n, 2n).explanation).toContain('Thin sample');
  });

  it('settlement integrity: any mismatch elevated, >=10% critical', () => {
    const lvl = (r: bigint, m: bigint) =>
      byId(assessSponsorRisk({ reconciledOps: r, mismatchedOps: m }), 'settlement-integrity').level;
    expect(lvl(50n, 0n)).toBe('low');
    expect(lvl(99n, 1n)).toBe('elevated');
    expect(lvl(90n, 10n)).toBe('critical');
  });

  it('freshness: stale evidence is judged and caps confidence', () => {
    const stale = assessSponsorRisk({
      ...HEALTHY, observedAtSeconds: 0n, nowSeconds: 100_000n,
    });
    expect(byId(stale, 'evidence-freshness').level).toBe('critical');
    expect(stale.overallLevel).toBe('critical');
    expect(stale.confidence).toBe('low');
    expect(stale.notes.join(' ')).toContain('stale');
    const aging = assessSponsorRisk({ observedAtSeconds: 0n, nowSeconds: 3_600n });
    expect(byId(aging, 'evidence-freshness').level).toBe('moderate');
  });

  it('every indicator states threshold + explanation + remediation when not low', () => {
    const a = assessSponsorRisk({ ...HEALTHY, budgetSpentWei: 9_900n });
    for (const i of a.indicators) {
      expect(i.threshold.length).toBeGreaterThan(0);
      expect(i.explanation.length).toBeGreaterThan(0);
      if (i.level !== 'low') expect(i.remediation).toBeTruthy();
    }
    expect(byId(a, 'budget-utilization').ratioBps).toBe(9_900);
  });
});

describe('assessSponsorRisk — validation', () => {
  it('rejects inconsistent / malformed evidence instead of guessing', () => {
    expect(() => assessSponsorRisk({ failedAttempts: 5n, totalAttempts: 4n })).toThrow(/exceeds/);
    expect(() => assessSponsorRisk({ observedAtSeconds: 10n })).toThrow(/nowSeconds is required/);
    expect(() => assessSponsorRisk({ observedAtSeconds: 10n, nowSeconds: 9n })).toThrow(/future/);
    expect(() => assessSponsorRisk({ depositWei: -1n })).toThrow();
    // @ts-expect-error deliberate wrong type
    expect(() => assessSponsorRisk({ paymasterLive: 'yes' })).toThrow(/boolean/);
    expect(() => assessSponsorRisk({ provenance: { source: '' } })).toThrow(/provenance/);
    expect(() => assessSponsorRisk({ staleAfterSeconds: 0n })).toThrow();
  });

  it('huge wei values stay bigint-exact (no float ratio)', () => {
    const total = 2n ** 200n;
    const a = assessSponsorRisk({ budgetTotalWei: total, budgetSpentWei: total / 2n });
    expect(byId(a, 'budget-utilization').ratioBps).toBe(5_000);
    expect(byId(a, 'budget-utilization').level).toBe('low');
  });
});
