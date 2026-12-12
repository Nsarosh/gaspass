import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALERT_THRESHOLDS_BPS,
  forecastSponsorshipRunway,
  formatRunwayForecast,
  type SponsorshipSpendSample,
} from '../src/forecast.js';
import { ValidationError } from '../src/errors.js';

const DAY = 86_400n;
const NOW = 1_800_000_000n;
const PROS = 10n ** 18n;

/** n samples of `cost` each, evenly spaced over the last `days` days, oldest at NOW-days. */
function history(n: number, cost: bigint, days: bigint): SponsorshipSpendSample[] {
  return Array.from({ length: n }, (_, i) => ({
    timestampSeconds: NOW - days * DAY + (days * DAY * BigInt(i)) / BigInt(Math.max(1, n - 1 || 1)),
    costWei: cost,
  })).map((s, i) => (i === 0 ? { ...s, timestampSeconds: NOW - days * DAY } : s));
}

describe('forecastSponsorshipRunway — observed burn', () => {
  it('projects runway from settled history (10 ops x 0.01 over 10 days, 1.0 left = 100 days)', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS,
      samples: history(10, PROS / 100n, 10n),
      nowSeconds: NOW,
    });
    expect(f.burnBasis).toBe('observed');
    expect(f.observedBurnWeiPerDay).toBe(PROS / 100n); // 0.1 total / 10 days
    expect(f.runwaySeconds).toBe(100n * DAY);
    expect(f.projectedExhaustionAtSeconds).toBe(NOW + 100n * DAY);
    expect(f.opsRemaining).toBe(100n);
    expect(f.status).toBe('healthy');
    expect(f.meanCostPerOpWei).toBe(PROS / 100n);
  });

  it('subtracts reserved wei before projecting', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS,
      reservedWei: PROS / 2n,
      samples: history(10, PROS / 100n, 10n),
      nowSeconds: NOW,
    });
    expect(f.effectiveAvailableWei).toBe(PROS / 2n);
    expect(f.runwaySeconds).toBe(50n * DAY);
  });

  it('over-reserved balance is exhausted at 0, never negative', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS / 10n,
      reservedWei: PROS,
      samples: history(10, PROS / 100n, 10n),
      nowSeconds: NOW,
    });
    expect(f.effectiveAvailableWei).toBe(0n);
    expect(f.overReserved).toBe(true);
    expect(f.status).toBe('exhausted');
    expect(f.runwaySeconds).toBe(0n);
  });

  it('rounds burn up and runway down (conservative)', () => {
    // 3 wei over 2 days -> burn ceil(1.5)=2/day; 10 wei -> floor(5 days)
    const f = forecastSponsorshipRunway({
      availableWei: 10n,
      samples: [
        { timestampSeconds: NOW - 2n * DAY, costWei: 3n },
        { timestampSeconds: NOW, costWei: 0n },
      ],
      nowSeconds: NOW,
    });
    expect(f.observedBurnWeiPerDay).toBe(2n);
    expect(f.runwaySeconds).toBe(5n * DAY);
    expect(f.meanCostPerOpWei).toBe(2n); // ceil(3/2)
    expect(f.opsRemaining).toBe(5n);
  });

  it('computes median and nearest-rank p95', () => {
    const costs = [1n, 2n, 3n, 4n, 100n];
    const f = forecastSponsorshipRunway({
      availableWei: 10_000n,
      samples: costs.map((costWei, i) => ({ timestampSeconds: NOW - BigInt(5 - i) * DAY, costWei })),
      nowSeconds: NOW,
    });
    expect(f.medianCostPerOpWei).toBe(3n);
    expect(f.p95CostPerOpWei).toBe(100n);
    expect(f.totalObservedSpendWei).toBe(110n);
  });

  it('zero observed burn claims no exhaustion time', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS,
      samples: history(5, 0n, 5n),
      nowSeconds: NOW,
    });
    expect(f.burnWeiPerDay).toBe(0n);
    expect(f.runwaySeconds).toBeNull();
    expect(f.projectedExhaustionAtSeconds).toBeNull();
    expect(f.status).toBe('healthy');
  });

  it('all samples at now: no observed burn is claimed', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS,
      samples: [{ timestampSeconds: NOW, costWei: PROS / 100n }],
      nowSeconds: NOW,
    });
    expect(f.observedBurnWeiPerDay).toBeNull();
    expect(f.burnBasis).toBe('none');
    expect(f.status).toBe('unknown');
    expect(f.opsRemaining).toBe(100n); // mean cost still known
  });
});

describe('forecastSponsorshipRunway — planned burn', () => {
  it('planned-only forecast: 100 ops/day x 0.001, 1.0 left = 10 days', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS,
      plannedOpsPerDay: 100n,
      expectedCostPerOpWei: PROS / 1000n,
      nowSeconds: NOW,
    });
    expect(f.burnBasis).toBe('planned');
    expect(f.plannedBurnWeiPerDay).toBe(PROS / 10n);
    expect(f.runwaySeconds).toBe(10n * DAY);
    expect(f.confidence).toBe('low');
  });

  it('uses max(observed, planned) when both are known', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS,
      samples: history(10, PROS / 100n, 10n), // observed 0.01/day
      plannedOpsPerDay: 100n,
      expectedCostPerOpWei: PROS / 1000n, // planned 0.1/day
      nowSeconds: NOW,
    });
    expect(f.burnBasis).toBe('max(observed,planned)');
    expect(f.burnWeiPerDay).toBe(PROS / 10n);
    expect(f.runwaySeconds).toBe(10n * DAY);
  });

  it('half a planned pair yields no planned burn, with a note', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS,
      plannedOpsPerDay: 100n,
      nowSeconds: NOW,
    });
    expect(f.plannedBurnWeiPerDay).toBeNull();
    expect(f.status).toBe('unknown');
    expect(f.notes.join(' ')).toMatch(/both plannedOpsPerDay/);
  });

  it('requiredTopUpWei covers the horizon shortfall exactly', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS / 2n,
      plannedOpsPerDay: 100n,
      expectedCostPerOpWei: PROS / 1000n, // 0.1/day
      horizonSeconds: 30n * DAY, // needs 3.0, has 0.5
      nowSeconds: NOW,
    });
    expect(f.requiredTopUpWei).toBe((5n * PROS) / 2n);
  });

  it('requiredTopUpWei is 0 when balance already covers horizon, null without horizon', () => {
    const base = {
      availableWei: 10n * PROS,
      plannedOpsPerDay: 100n,
      expectedCostPerOpWei: PROS / 1000n,
      nowSeconds: NOW,
    };
    expect(forecastSponsorshipRunway({ ...base, horizonSeconds: 30n * DAY }).requiredTopUpWei).toBe(0n);
    expect(forecastSponsorshipRunway(base).requiredTopUpWei).toBeNull();
  });
});

describe('forecastSponsorshipRunway — utilization & alerts', () => {
  it('default thresholds are 50/75/90/100%', () => {
    expect([...DEFAULT_ALERT_THRESHOLDS_BPS]).toEqual([5000, 7500, 9000, 10000]);
  });

  it('crossed and next alerts with projected crossing time', () => {
    // Budget 2.0, balance 0.8 -> 60% used; burn 0.1/day.
    // 75% threshold balance level = 0.5; (0.8-0.5)/0.1 = 3 days.
    const f = forecastSponsorshipRunway({
      availableWei: (4n * PROS) / 5n,
      initialBudgetWei: 2n * PROS,
      plannedOpsPerDay: 100n,
      expectedCostPerOpWei: PROS / 1000n,
      nowSeconds: NOW,
    });
    expect(f.utilizationBps).toBe(6000);
    expect(f.alerts.map((a) => a.crossed)).toEqual([true, false, false, false]);
    expect(f.nextAlert?.thresholdBps).toBe(7500);
    expect(f.nextAlert?.projectedAtSeconds).toBe(NOW + 3n * DAY);
    expect(f.status).toBe('healthy'); // 8 days runway
  });

  it('>=90% utilization is critical even without burn data', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS / 20n,
      initialBudgetWei: PROS,
      nowSeconds: NOW,
    });
    expect(f.utilizationBps).toBe(9500);
    expect(f.status).toBe('critical');
    expect(f.nextAlert?.thresholdBps).toBe(10000);
    expect(f.nextAlert?.projectedAtSeconds).toBeNull();
  });

  it('runway under a day is critical; under a week is warning', () => {
    const mk = (availableWei: bigint) =>
      forecastSponsorshipRunway({
        availableWei,
        plannedOpsPerDay: 100n,
        expectedCostPerOpWei: PROS / 1000n, // 0.1/day
        nowSeconds: NOW,
      });
    expect(mk(PROS / 20n).status).toBe('critical'); // 0.5 day
    expect(mk(PROS / 2n).status).toBe('warning'); // 5 days
  });

  it('without initialBudgetWei utilization/alerts stay unknown, not zero', () => {
    const f = forecastSponsorshipRunway({ availableWei: PROS, nowSeconds: NOW });
    expect(f.utilizationBps).toBeNull();
    expect(f.alerts).toEqual([]);
    expect(f.nextAlert).toBeNull();
    expect(f.status).toBe('unknown');
    expect(f.confidence).toBe('unknown');
  });

  it('balance above initial budget (top-up) leaves utilization unknown, not 0 (Round 25)', () => {
    // Previously clamped to 0% + healthy: a balance above the stated
    // budget means a top-up or mismatched reads, so 0% is a false
    // claim. Utilization/alerts stay unknown until the budget
    // figure includes the top-up.
    const f = forecastSponsorshipRunway({
      availableWei: 3n * PROS,
      initialBudgetWei: PROS,
      nowSeconds: NOW,
    });
    expect(f.utilizationBps).toBeNull();
    expect(f.alerts).toEqual([]);
    expect(f.nextAlert).toBeNull();
    expect(f.notes.join(' ')).toContain('exceeds initialBudgetWei');
  });

  it('custom thresholds are sorted and honoured', () => {
    const f = forecastSponsorshipRunway({
      availableWei: PROS / 2n,
      initialBudgetWei: PROS,
      alertThresholdsBps: [9000, 2500],
      nowSeconds: NOW,
    });
    expect(f.alerts.map((a) => a.thresholdBps)).toEqual([2500, 9000]);
    expect(f.alerts.map((a) => a.crossed)).toEqual([true, false]);
  });
});

describe('forecastSponsorshipRunway — confidence & validation', () => {
  it('confidence scales with sample count and window', () => {
    const mk = (n: number, days: bigint) =>
      forecastSponsorshipRunway({
        availableWei: 100n * PROS,
        samples: history(n, PROS / 100n, days),
        nowSeconds: NOW,
      }).confidence;
    expect(mk(40, 14n)).toBe('high');
    expect(mk(10, 10n)).toBe('medium');
    expect(mk(3, 2n)).toBe('low');
  });

  it('rejects future samples, negatives, floats-as-numbers, bad thresholds', () => {
    expect(() =>
      forecastSponsorshipRunway({
        availableWei: PROS,
        samples: [{ timestampSeconds: NOW + 1n, costWei: 1n }],
        nowSeconds: NOW,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      forecastSponsorshipRunway({ availableWei: -1n, nowSeconds: NOW }),
    ).toThrow(ValidationError);
    expect(() =>
      forecastSponsorshipRunway({ availableWei: 1 as never, nowSeconds: NOW }),
    ).toThrow(ValidationError);
    expect(() =>
      forecastSponsorshipRunway({
        availableWei: PROS,
        nowSeconds: NOW,
        alertThresholdsBps: [5000, 5000],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      forecastSponsorshipRunway({
        availableWei: PROS,
        nowSeconds: NOW,
        alertThresholdsBps: [10_001],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      forecastSponsorshipRunway({ availableWei: PROS, nowSeconds: NOW, horizonSeconds: 0n }),
    ).toThrow(ValidationError);
  });

  it('formatRunwayForecast is bigint-exact for huge runways (R2-S1 regression)', () => {
    // Number(runwaySeconds) switched to exponential notation here.
    const s = formatRunwayForecast(
      forecastSponsorshipRunway({
        availableWei: (1n << 200n),
        plannedOpsPerDay: 1n,
        expectedCostPerOpWei: 1n,
        nowSeconds: NOW,
      }),
    );
    expect(s).toContain(`runway=${(1n << 200n).toString()}.00 days`);
    expect(s).not.toContain('e+');
  });

  it('formatRunwayForecast renders unknowns as unknown', () => {
    const s = formatRunwayForecast(
      forecastSponsorshipRunway({ availableWei: PROS, nowSeconds: NOW }),
    );
    expect(s).toContain('runway=unknown');
    expect(s).toContain('utilization=unknown');
    expect(s).toContain('status=unknown');
  });
});
