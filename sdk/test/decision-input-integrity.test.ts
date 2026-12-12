/**
 * Round 25 — decision-input integrity for the pure sponsor-decision
 * trio (forecast / policy optimizer / sponsor risk).
 *
 * Before: a typo'd optional key (`reservdWei`, `spentWei`, a current
 * limit) was silently dropped, so runway/recommendations/risk rested
 * on figures the caller never stated and flattered the sponsor;
 * above-uint256 amounts fabricated arithmetic no on-chain balance
 * can back; a balance above the stated initial budget claimed 0%
 * utilization + healthy; and the format* renderers rendered
 * tampered objects (negative runway, flipped safety flags) as fact.
 */
import { describe, expect, it } from 'vitest';
import { forecastSponsorshipRunway, formatRunwayForecast } from '../src/forecast.js';
import {
  formatPolicyOptimization,
  optimizeSponsorshipPolicy,
} from '../src/policyOptimizer.js';
import {
  assessSponsorRisk,
  formatSponsorRiskAssessment,
} from '../src/sponsorRisk.js';
import { ValidationError } from '../src/errors.js';

const NOW = 1_800_000_000n;
const P = 10n ** 18n;
const HUGE = 1n << 256n; // one above uint256 max

describe('forecast decision-input integrity (Round 25)', () => {
  it('typo reservedWei refuses instead of overstating effective balance', () => {
    expect(() =>
      forecastSponsorshipRunway({
        availableWei: P,
        // @ts-expect-error deliberate typo key
        reservdWei: P,
        nowSeconds: NOW,
      }),
    ).toThrow(ValidationError);
  });

  it('typo sample key and non-object sample refuse', () => {
    expect(() =>
      forecastSponsorshipRunway({
        availableWei: P,
        samples: [{ timestampSeconds: NOW - 1n, costWei: 1n, cost: 1n } as never],
        nowSeconds: NOW,
      }),
    ).toThrow(/unknown option "cost"/);
    expect(() =>
      forecastSponsorshipRunway({
        availableWei: P,
        samples: [null as never],
        nowSeconds: NOW,
      }),
    ).toThrow(ValidationError);
  });

  it('above-uint256 wei amounts refuse', () => {
    for (const input of [
      { availableWei: HUGE, nowSeconds: NOW },
      { availableWei: P, reservedWei: HUGE, nowSeconds: NOW },
      { availableWei: P, initialBudgetWei: HUGE, nowSeconds: NOW },
      {
        availableWei: P,
        plannedOpsPerDay: 1n,
        expectedCostPerOpWei: HUGE,
        nowSeconds: NOW,
      },
      {
        availableWei: P,
        samples: [{ timestampSeconds: NOW - 1n, costWei: HUGE }],
        nowSeconds: NOW,
      },
    ]) {
      expect(() => forecastSponsorshipRunway(input)).toThrow(/exceeds uint256/);
    }
  });

  it('balance above initial budget: utilization/alerts unknown, status not healthy-by-clamp', () => {
    const f = forecastSponsorshipRunway({
      availableWei: 2n * P,
      initialBudgetWei: P,
      plannedOpsPerDay: 1n,
      expectedCostPerOpWei: P / 10n,
      nowSeconds: NOW,
    });
    expect(f.utilizationBps).toBeNull();
    expect(f.alerts).toEqual([]);
    expect(f.notes.join(' ')).toContain('exceeds initialBudgetWei');
    // Runway itself is still honestly projected from the balance.
    expect(f.runwaySeconds).toBe(20n * 86_400n);
  });

  it('formatRunwayForecast refuses tampered objects', () => {
    const good = forecastSponsorshipRunway({ availableWei: P, nowSeconds: NOW });
    expect(formatRunwayForecast(good)).toContain('status=');
    expect(() =>
      formatRunwayForecast({ ...good, runwaySeconds: -1n }),
    ).toThrow(ValidationError);
    expect(() =>
      formatRunwayForecast({ ...good, utilizationBps: 10_001 }),
    ).toThrow(ValidationError);
    expect(() =>
      formatRunwayForecast({ ...good, status: 'great' as never }),
    ).toThrow(ValidationError);
  });
});

describe('optimizer decision-input integrity (Round 25)', () => {
  const base = {
    current: { sponsorBudgetWei: 10n * P },
    availableWei: 5n * P,
    spentWei: P,
    plannedOpsPerDay: 1n,
    expectedCostPerOpWei: P / 100n,
    nowSeconds: NOW,
  };

  it('typo input/current/attempts keys refuse', () => {
    expect(() =>
      optimizeSponsorshipPolicy({ ...base, reservdWei: P } as never),
    ).toThrow(/unknown option "reservdWei"/);
    expect(() =>
      optimizeSponsorshipPolicy({
        ...base,
        current: { sponsorBudgetWei: 10n * P, maxSpendPerTx: P },
      } as never),
    ).toThrow(/unknown option "maxSpendPerTx"/);
    expect(() =>
      optimizeSponsorshipPolicy({
        ...base,
        attempts: { accepted: 1n, rejected: 0n, rejectd: 5n },
      } as never),
    ).toThrow(/unknown option "rejectd"/);
  });

  it('above-uint256 spent/current/per-user amounts refuse', () => {
    expect(() =>
      optimizeSponsorshipPolicy({ ...base, spentWei: HUGE }),
    ).toThrow(/exceeds uint256/);
    expect(() =>
      optimizeSponsorshipPolicy({
        ...base,
        current: { sponsorBudgetWei: HUGE },
      }),
    ).toThrow(/exceeds uint256/);
    expect(() =>
      optimizeSponsorshipPolicy({ ...base, perUserSpendWei: [HUGE] }),
    ).toThrow(/exceeds uint256/);
  });

  it('spent above finite budget is disclosed in notes, not absorbed', () => {
    const o = optimizeSponsorshipPolicy({
      ...base,
      current: { sponsorBudgetWei: P },
      spentWei: 5n * P,
    });
    expect(o.notes.join(' ')).toContain('already exceeds the current finite sponsor budget');
  });

  it('formatPolicyOptimization refuses flipped safety flags / negative caps', () => {
    const good = optimizeSponsorshipPolicy(base);
    expect(formatPolicyOptimization(good)).toContain('owner approval required');
    expect(() =>
      formatPolicyOptimization({ ...good, appliesAutomatically: true as never }),
    ).toThrow(ValidationError);
    expect(() =>
      formatPolicyOptimization({
        ...good,
        recommendations: good.recommendations.map((r, i) =>
          i === 0 ? { ...r, recommended: -1n } : r,
        ),
      }),
    ).toThrow(ValidationError);
  });
});

describe('sponsor-risk decision-input integrity (Round 25)', () => {
  it('typo evidence key refuses instead of turning critical coverage UNKNOWN', () => {
    expect(() =>
      assessSponsorRisk({
        paymasterLive: true,
        paymasterPaused: false,
        depositWei: P,
        // @ts-expect-error deliberate typo key
        reservdWei: 100n * P,
      }),
    ).toThrow(/unknown option "reservdWei"/);
    expect(() =>
      assessSponsorRisk({ provenance: { source: 'reads', soruce: 'x' } as never }),
    ).toThrow(/unknown option "soruce"/);
  });

  it('above-uint256 evidence amounts refuse', () => {
    expect(() => assessSponsorRisk({ depositWei: HUGE, reservedWei: P })).toThrow(
      /exceeds uint256/,
    );
    expect(() =>
      assessSponsorRisk({ failedAttempts: HUGE, totalAttempts: HUGE }),
    ).toThrow(/exceeds uint256/);
  });

  it('contradictory live/paused evidence stays critical and is disclosed', () => {
    const a = assessSponsorRisk({ paymasterLive: true, paymasterPaused: true });
    expect(a.overallLevel).toBe('critical');
    expect(a.notes.join(' ')).toContain('Contradictory evidence');
    const b = assessSponsorRisk({
      defenderConfigured: false,
      defenderTripped: true,
    });
    expect(b.notes.join(' ')).toContain('Contradictory evidence');
  });

  it('formatSponsorRiskAssessment refuses tampered objects', () => {
    const good = assessSponsorRisk({ paymasterLive: true, paymasterPaused: false });
    expect(formatSponsorRiskAssessment(good)).toContain('sponsorRisk=');
    expect(() =>
      formatSponsorRiskAssessment({ ...good, overallLevel: 'safe' as never }),
    ).toThrow(ValidationError);
    expect(() =>
      formatSponsorRiskAssessment({
        ...good,
        completeness: { known: 99, unknown: 0, total: 8, coverageBps: 10_000 },
      }),
    ).toThrow(ValidationError);
  });
});
