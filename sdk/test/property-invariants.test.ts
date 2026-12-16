/**
 * property-invariants.test.ts — Round 7 Sergeant 2.
 *
 * Deterministic property / fuzz tests for the pure SDK modules
 * (forecast, policyOptimizer, sponsorRisk, explain, reconcile).
 * No new dependency: a seeded PRNG drives the cases, so every run
 * explores exactly the same input space and failures reproduce.
 *
 * The invariants asserted here are the modules' own documented
 * contracts (rounding direction, unknown-never-zero, raise-only-with
 * -evidence, worst-indicator-wins, contradiction-is-inconclusive,
 * malformed-evidence-is-a-fail-check, never-throws), not snapshots
 * of current behaviour.
 */
import { describe, expect, it } from 'vitest';
import {
  forecastSponsorshipRunway,
  formatRunwayForecast,
  SECONDS_PER_DAY,
  type SponsorshipSpendSample,
} from '../src/forecast.js';
import {
  optimizeSponsorshipPolicy,
  type CurrentPolicyLimits,
} from '../src/policyOptimizer.js';
import { assessSponsorRisk, SPONSOR_RISK_INDICATOR_IDS } from '../src/sponsorRisk.js';
import {
  explainChallengeSponsorDecision,
  explainGasPassRejection,
  explainSimulation,
} from '../src/explain.js';
import { reconcileReceipt } from '../src/reconcile.js';
import { ValidationError } from '../src/errors.js';

/** mulberry32 — tiny deterministic PRNG; seed fixed for reproducibility. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOW = 1_800_000_000n;
const HASH = `0x${'a'.repeat(64)}`;
const HASH2 = `0x${'b'.repeat(64)}`;
const ADDR = `0x${'1'.repeat(40)}`;
const ADDR2 = `0x${'2'.repeat(40)}`;

function randomSamples(rand: () => number, max: number): SponsorshipSpendSample[] {
  const n = Math.floor(rand() * (max + 1));
  const out: SponsorshipSpendSample[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      timestampSeconds: NOW - BigInt(Math.floor(rand() * 30 * 86_400)),
      costWei: BigInt(Math.floor(rand() * 1_000_000)),
    });
  }
  return out;
}

// ---------------------------------------------------------------- forecast
describe('forecast invariants (property)', () => {
  it('rounding, alerts, top-up and monotonicity hold over random inputs', () => {
    const rand = rng(0xf00d);
    for (let iter = 0; iter < 400; iter++) {
      const availableWei = BigInt(Math.floor(rand() * 10_000_000));
      const reservedWei = BigInt(Math.floor(rand() * 12_000_000));
      const initialBudgetWei = BigInt(1 + Math.floor(rand() * 20_000_000));
      const samples = randomSamples(rand, 40);
      const horizonSeconds = BigInt(1 + Math.floor(rand() * 90 * 86_400));
      const input = {
        availableWei,
        reservedWei,
        initialBudgetWei,
        samples,
        plannedOpsPerDay: BigInt(1 + Math.floor(rand() * 500)),
        expectedCostPerOpWei: BigInt(1 + Math.floor(rand() * 100_000)),
        nowSeconds: NOW,
        horizonSeconds,
      };
      const f = forecastSponsorshipRunway(input);

      // Effective balance: floored at 0, never negative.
      expect(f.effectiveAvailableWei).toBe(
        availableWei > reservedWei ? availableWei - reservedWei : 0n,
      );
      expect(f.overReserved).toBe(reservedWei > availableWei);
      if (f.effectiveAvailableWei === 0n) expect(f.status).toBe('exhausted');

      // Burn is the max of the two bases when both are known.
      if (f.observedBurnWeiPerDay !== null && f.plannedBurnWeiPerDay !== null) {
        expect(f.burnBasis).toBe('max(observed,planned)');
        expect(f.burnWeiPerDay).toBe(
          f.observedBurnWeiPerDay >= f.plannedBurnWeiPerDay
            ? f.observedBurnWeiPerDay
            : f.plannedBurnWeiPerDay,
        );
      }

      // Runway floors: runway*burn <= eff*day < (runway+1)*burn.
      if (f.burnWeiPerDay !== null && f.burnWeiPerDay > 0n) {
        expect(f.runwaySeconds).not.toBeNull();
        const lhs = f.runwaySeconds! * f.burnWeiPerDay;
        const rhs = f.effectiveAvailableWei * SECONDS_PER_DAY;
        expect(lhs).toBeLessThanOrEqual(rhs);
        expect(rhs).toBeLessThan(lhs + f.burnWeiPerDay);
        expect(f.projectedExhaustionAtSeconds).toBe(NOW + f.runwaySeconds!);
      }

      // Ops remaining floors against the conservative cost basis:
      // the larger of expected and observed mean cost (A-Z S1 —
      // a cheaper expected cost must not overstate ops vs history).
      expect(f.opsRemaining).not.toBeNull();
      const cost =
        f.meanCostPerOpWei !== null && f.meanCostPerOpWei > input.expectedCostPerOpWei
          ? f.meanCostPerOpWei
          : input.expectedCostPerOpWei;
      expect(f.opsRemaining! * cost).toBeLessThanOrEqual(f.effectiveAvailableWei);
      expect(f.effectiveAvailableWei).toBeLessThan((f.opsRemaining! + 1n) * cost);

      // Mean cost ceils; median/p95 inside the observed range.
      if (samples.length > 0) {
        const total = samples.reduce((s, x) => s + x.costWei, 0n);
        expect(f.totalObservedSpendWei).toBe(total);
        expect(f.meanCostPerOpWei! * BigInt(samples.length)).toBeGreaterThanOrEqual(total);
        if (total > 0n) {
          expect((f.meanCostPerOpWei! - 1n) * BigInt(samples.length)).toBeLessThan(total);
        }
        const costs = samples.map((s) => s.costWei);
        const lo = costs.reduce((a, b) => (a < b ? a : b));
        const hi = costs.reduce((a, b) => (a > b ? a : b));
        expect(f.medianCostPerOpWei!).toBeGreaterThanOrEqual(lo);
        expect(f.medianCostPerOpWei!).toBeLessThanOrEqual(hi);
        expect(f.p95CostPerOpWei!).toBeGreaterThanOrEqual(lo);
        expect(f.p95CostPerOpWei!).toBeLessThanOrEqual(hi);
      }

      // Utilization + alerts are internally consistent. Round 25:
      // effective balance above the stated initial budget (top-up /
      // mismatched reads) leaves utilization unknown with no alerts,
      // never a clamped 0%.
      if (f.effectiveAvailableWei > input.initialBudgetWei) {
        expect(f.utilizationBps).toBeNull();
        expect(f.alerts).toEqual([]);
        expect(f.nextAlert).toBeNull();
      } else {
        expect(f.utilizationBps).not.toBeNull();
        expect(f.utilizationBps!).toBeGreaterThanOrEqual(0);
        expect(f.utilizationBps!).toBeLessThanOrEqual(10_000);
      }
      const thresholds = f.alerts.map((a) => a.thresholdBps);
      expect(thresholds).toEqual([...thresholds].sort((a, b) => a - b));
      for (const a of f.alerts) {
        expect(a.crossed).toBe(f.utilizationBps !== null && f.utilizationBps >= a.thresholdBps);
        if (a.crossed) expect(a.projectedAtSeconds).toBeNull();
        if (a.projectedAtSeconds !== null) {
          expect(a.projectedAtSeconds).toBeGreaterThanOrEqual(NOW);
        }
      }
      expect(f.nextAlert).toEqual(f.alerts.find((a) => !a.crossed) ?? null);

      // Top-up is sufficient and minimal (within the ceil of horizon burn).
      if (f.burnWeiPerDay !== null && f.requiredTopUpWei !== null) {
        const needed =
          (f.burnWeiPerDay * horizonSeconds + SECONDS_PER_DAY - 1n) / SECONDS_PER_DAY;
        expect(f.effectiveAvailableWei + f.requiredTopUpWei).toBeGreaterThanOrEqual(needed);
        if (f.requiredTopUpWei > 0n) {
          expect(f.effectiveAvailableWei + f.requiredTopUpWei).toBe(needed);
        }
      }

      // Monotonicity: more balance never shortens runway/ops or raises use.
      const richer = forecastSponsorshipRunway({
        ...input,
        availableWei: availableWei + 5_000_000n,
      });
      if (f.runwaySeconds !== null && richer.runwaySeconds !== null) {
        expect(richer.runwaySeconds).toBeGreaterThanOrEqual(f.runwaySeconds);
      }
      expect(richer.opsRemaining!).toBeGreaterThanOrEqual(f.opsRemaining!);
      if (f.utilizationBps !== null && richer.utilizationBps !== null) {
        expect(richer.utilizationBps).toBeLessThanOrEqual(f.utilizationBps);
      }

      const text = formatRunwayForecast(f);
      expect(text).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  it('zero-cost history: ops-remaining is unknown-with-a-note, never a fake number', () => {
    const f = forecastSponsorshipRunway({
      availableWei: 100n,
      nowSeconds: NOW,
      samples: [{ timestampSeconds: NOW - 86_400n, costWei: 0n }],
    });
    expect(f.opsRemaining).toBeNull();
    expect(f.notes.join(' ')).toMatch(/zero.*ops|ops.*zero/i);
  });

  it('alert projection exists for every uncrossed threshold when burn > 0 (small budgets)', () => {
    for (let init = 1n; init < 60n; init++) {
      for (let eff = 0n; eff <= init; eff++) {
        const f = forecastSponsorshipRunway({
          availableWei: eff,
          initialBudgetWei: init,
          nowSeconds: 0n,
          plannedOpsPerDay: 1n,
          expectedCostPerOpWei: 1n,
        });
        for (const a of f.alerts) {
          if (!a.crossed) expect(a.projectedAtSeconds).not.toBeNull();
        }
      }
    }
  });
});

// --------------------------------------------------------------- optimizer
describe('policy optimizer invariants (property)', () => {
  it('raise gating, budget cap, floor, delta and confidence hold over random inputs', () => {
    const rand = rng(0xbeef);
    for (let iter = 0; iter < 300; iter++) {
      const budget = BigInt(1 + Math.floor(rand() * 5_000_000));
      const spentWei = BigInt(Math.floor(rand() * 5_000_000));
      const reservedWei = BigInt(Math.floor(rand() * 1_000_000));
      const maybeLimit = (): bigint | undefined =>
        rand() < 0.25 ? undefined : rand() < 0.2 ? 0n : BigInt(1 + Math.floor(rand() * 5_000_000));
      const samples = randomSamples(rand, 40);
      const perUserSpendWei = Array.from({ length: Math.floor(rand() * 40) }, () =>
        BigInt(Math.floor(rand() * 1_000_000)),
      );
      const perUserBefore = [...perUserSpendWei];
      const samplesBefore = samples.map((s) => ({ ...s }));
      const attempts =
        rand() < 0.3
          ? undefined
          : {
              accepted: BigInt(Math.floor(rand() * 1000)),
              rejected: BigInt(Math.floor(rand() * 1000)),
            };
      const current: CurrentPolicyLimits = {};
      const setLimit = (key: keyof CurrentPolicyLimits, v: bigint | undefined) => {
        if (v !== undefined) current[key] = v;
      };
      setLimit('maxSpendPerTxWei', maybeLimit());
      setLimit('perUserCapWei', maybeLimit());
      setLimit('dailySpendLimitWei', maybeLimit());
      setLimit('dailyTxLimit', maybeLimit());
      setLimit('sponsorBudgetWei', rand() < 0.2 ? undefined : budget);
      const plannedOpsPerDay =
        rand() < 0.5 ? BigInt(1 + Math.floor(rand() * 200)) : undefined;
      const expectedCostPerOpWei =
        rand() < 0.5 ? BigInt(1 + Math.floor(rand() * 50_000)) : undefined;
      const o = optimizeSponsorshipPolicy({
        current,
        availableWei: BigInt(Math.floor(rand() * 5_000_000)),
        reservedWei,
        spentWei,
        samples,
        perUserSpendWei,
        ...(attempts ? { attempts } : {}),
        ...(plannedOpsPerDay !== undefined ? { plannedOpsPerDay } : {}),
        ...(expectedCostPerOpWei !== undefined ? { expectedCostPerOpWei } : {}),
        nowSeconds: NOW,
      });

      expect(o.appliesAutomatically).toBe(false);
      expect(o.requiresOwnerApproval).toBe(true);
      expect(o.recommendations.map((r) => r.field)).toEqual([
        'maxSpendPerTx',
        'perUserCap',
        'dailySpendLimit',
        'dailyTxLimit',
        'sponsorBudget',
      ]);
      // Inputs are never mutated.
      expect(perUserSpendWei).toEqual(perUserBefore);
      expect(samples).toEqual(samplesBefore);

      if (attempts && attempts.accepted + attempts.rejected > 0n) {
        expect(o.rejectionRateBps).toBe(
          Number((attempts.rejected * 10_000n) / (attempts.accepted + attempts.rejected)),
        );
        expect(o.capsBinding).toBe(o.rejectionRateBps! >= 1_000);
      } else {
        expect(o.rejectionRateBps).toBeNull();
        expect(o.capsBinding).toBe(false);
      }

      const topUpNeeded =
        o.forecast.requiredTopUpWei !== null && o.forecast.requiredTopUpWei > 0n;
      for (const r of o.recommendations) {
        if (r.action === 'raise') {
          // A raise needs binding evidence (or a forecast top-up for budget).
          expect(o.capsBinding || (r.field === 'sponsorBudget' && topUpNeeded)).toBe(true);
          expect(r.recommended).not.toBeNull();
          expect(r.current).not.toBeNull();
          expect(r.recommended!).toBeGreaterThan(r.current!);
        }
        if (r.action === 'tighten') {
          expect(r.recommended).not.toBeNull();
          if (!r.currentUnlimited) expect(r.recommended!).toBeLessThan(r.current!);
        }
        if (r.action === 'keep') expect(r.recommended).toBeNull();
        if (r.recommended !== null) {
          expect(r.recommended).toBeGreaterThan(0n);
          // Evidence-backed values carry a real confidence, never 'unknown'.
          expect(r.confidence).not.toBe('unknown');
        }
        if (r.recommended !== null && r.current !== null) {
          expect(r.delta).toBe(r.recommended - r.current);
        } else {
          expect(r.delta).toBeNull();
        }
        // Spend caps never sit above a known finite budget.
        if (
          r.unit === 'wei' &&
          r.field !== 'sponsorBudget' &&
          r.recommended !== null &&
          o.recommendations[4]!.current !== null
        ) {
          expect(r.recommended).toBeLessThanOrEqual(o.recommendations[4]!.current!);
        }
        // Budget recommendation never drops below spent + reserved.
        if (r.field === 'sponsorBudget' && r.recommended !== null) {
          expect(r.recommended).toBeGreaterThanOrEqual(spentWei + reservedWei);
        }
      }
    }
  });

  it('per-user evidence alone (30 users, no burn) still yields a known confidence', () => {
    const o = optimizeSponsorshipPolicy({
      current: { perUserCapWei: 1_000_000n },
      availableWei: 1_000n,
      nowSeconds: NOW,
      perUserSpendWei: Array.from({ length: 30 }, () => 100n),
    });
    const r = o.recommendations.find((x) => x.field === 'perUserCap')!;
    expect(r.recommended).toBe(150n);
    expect(r.confidence).not.toBe('unknown');
  });
});

// -------------------------------------------------------------------- risk
describe('sponsor risk invariants (property)', () => {
  const rank = { low: 0, moderate: 1, elevated: 2, critical: 3 } as const;

  it('overall is the worst known; low requires complete evidence', () => {
    const rand = rng(0xcafe);
    const maybeBool = (): boolean | null =>
      rand() < 0.33 ? null : rand() < 0.5;
    const maybeWei = (scale: number): bigint | null =>
      rand() < 0.33 ? null : BigInt(Math.floor(rand() * scale));
    for (let iter = 0; iter < 300; iter++) {
      const failed = maybeWei(100);
      const a = assessSponsorRisk({
        paymasterLive: maybeBool(),
        paymasterPaused: maybeBool(),
        depositWei: maybeWei(1_000_000),
        reservedWei: maybeWei(1_000_000),
        budgetTotalWei: maybeWei(1_000_000),
        budgetSpentWei: maybeWei(1_200_000),
        defenderConfigured: maybeBool(),
        defenderTripped: maybeBool(),
        defenderHalted: maybeBool(),
        spendRateWeiPerSecond: maybeWei(10_000),
        spendRateThresholdWeiPerSecond: maybeWei(10_000),
        failedAttempts: failed,
        totalAttempts:
          rand() < 0.33
            ? null
            : (failed ?? 0n) + BigInt(Math.floor(rand() * 1000)),
        reconciledOps: maybeWei(100),
        mismatchedOps: maybeWei(10),
        observedAtSeconds: rand() < 0.5 ? NOW - BigInt(Math.floor(rand() * 100_000)) : null,
        nowSeconds: NOW,
      });
      expect(a.indicators.map((i) => i.id)).toEqual([...SPONSOR_RISK_INDICATOR_IDS]);
      expect(a.completeness.known + a.completeness.unknown).toBe(8);
      expect(a.completeness.total).toBe(8);
      expect('score' in a).toBe(false);
      const known = a.indicators.filter((i) => i.level !== 'unknown');
      if (known.length === 0) {
        expect(a.worstKnownLevel).toBeNull();
        expect(a.overallLevel).toBe('unknown');
        expect(a.drivers).toEqual([]);
      } else {
        const worst = known.reduce((m, i) =>
          rank[i.level as keyof typeof rank] > rank[m.level as keyof typeof rank] ? i : m,
        );
        expect(a.worstKnownLevel).toBe(worst.level);
        expect(a.drivers).toEqual(
          known.filter((i) => i.level === worst.level).map((i) => i.id),
        );
        if (worst.level === 'low' && a.unknownIndicators.length > 0) {
          expect(a.overallLevel).toBe('unknown');
        } else {
          expect(a.overallLevel).toBe(worst.level);
        }
      }
      for (const i of a.indicators) {
        if (i.level === 'unknown') {
          expect(i.value).toBeNull();
          expect(i.ratioBps).toBeNull();
          expect(i.missingInputs.length).toBeGreaterThan(0);
        }
        if (i.level === 'low') expect(i.remediation).toBeNull();
      }
    }
  });

  it('budget-utilization level is monotone in spend; capped ratios say so', () => {
    let prev = -1;
    for (let spent = 0n; spent <= 2_000n; spent += 37n) {
      const a = assessSponsorRisk({ budgetTotalWei: 1_000n, budgetSpentWei: spent });
      const ind = a.indicators.find((i) => i.id === 'budget-utilization')!;
      const r = rank[ind.level as keyof typeof rank];
      expect(r).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
    // Deposit coverage far beyond the display cap must not render a
    // precise-looking percentage that understates the true ratio.
    const huge = assessSponsorRisk({ depositWei: 10n ** 30n, reservedWei: 1n });
    const cov = huge.indicators.find((i) => i.id === 'deposit-coverage')!;
    expect(cov.level).toBe('low');
    expect(cov.value).toContain('≥');
  });

  it('malformed provenance / scope / clock inputs are rejected, not rendered', () => {
    expect(() =>
      assessSponsorRisk({ provenance: { source: 'x', detail: 123 as never } }),
    ).toThrow(ValidationError);
    expect(() => assessSponsorRisk({ reservedScope: 42 as never })).toThrow(ValidationError);
    expect(() => assessSponsorRisk({ provenance: { source: '   ' } })).toThrow(ValidationError);
    expect(() => assessSponsorRisk({ nowSeconds: -1n })).toThrow(ValidationError);
  });
});

// ----------------------------------------------------------------- explain
describe('explain invariants (property / fuzz)', () => {
  it('never throws on junk input; shortfall only on failing boundaries', () => {
    const junk: unknown[] = [
      null, undefined, 42, 'x', true, [], {}, { code: 42 }, { code: 'QUOTA_EXCEEDED', details: 'no' },
      { code: 'QUOTA_EXCEEDED', details: { worstCaseCost: '5', available: -1n } },
      new Error('boom'), Symbol('s'), 10n ** 300n,
    ];
    for (const j of junk) {
      expect(() => explainGasPassRejection({ error: j })).not.toThrow();
      expect(() =>
        explainChallengeSponsorDecision({ decisionCode: j as never }),
      ).not.toThrow();
      expect(() => explainSimulation(j as never)).not.toThrow();
    }
    const rand = rng(0xd00d);
    const codes = ['QUOTA_EXCEEDED', 'DAILY_SPEND_EXCEEDED', 'GAS_BOUND_EXCEEDED', 'RATE_LIMITED'];
    for (let iter = 0; iter < 200; iter++) {
      const e = explainGasPassRejection({
        error: {
          code: codes[Math.floor(rand() * codes.length)],
          message: 'x',
          details: {
            worstCaseCost: BigInt(Math.floor(rand() * 2000)),
            available: BigInt(Math.floor(rand() * 2000)),
            totalGasLimit: BigInt(Math.floor(rand() * 2000)),
            maxGasPerTx: BigInt(Math.floor(rand() * 2000)),
          },
        },
        quotaRemainingWei: BigInt(Math.floor(rand() * 2000)),
        gasLimit: BigInt(1 + Math.floor(rand() * 500)),
        maxFeePerGasWei: BigInt(Math.floor(rand() * 10)),
        window: { nowSeconds: NOW, windowSeconds: 3600n },
      });
      for (const b of e.boundaries) {
        if (b.status !== 'fail') {
          expect(b.shortfall).toBeNull();
          expect(b.excess).toBeNull();
        }
        if (b.remediation?.waitUntil != null) {
          expect(b.remediation.waitUntil).toBeGreaterThan(NOW);
        }
      }
      if (e.remediation?.waitUntil != null) {
        expect(e.remediation.waitUntil).toBeGreaterThan(NOW);
      }
    }
  });

  it('challenge-sponsor arithmetic oracle: contradiction is inconclusive', () => {
    const rand = rng(0xace);
    for (let iter = 0; iter < 200; iter++) {
      const gasLimit = BigInt(1 + Math.floor(rand() * 500_000));
      const bound = BigInt(1 + Math.floor(rand() * 500_000));
      const fee = BigInt(Math.floor(rand() * 100));
      const quota = BigInt(Math.floor(rand() * 50_000_000));
      const reserve = gasLimit * fee;
      const ctx = {
        gasLimit,
        maxFeePerGasWei: fee,
        maxGasLimitPerTx: bound,
        quotaRemainingWei: quota,
      };
      const gasFails = gasLimit > bound;
      const quotaFails = reserve > quota;
      const approved = explainChallengeSponsorDecision({ decisionCode: 0, ...ctx });
      expect(approved.outcome).toBe(gasFails || quotaFails ? 'inconclusive' : 'accepted');
      const gas = explainChallengeSponsorDecision({ decisionCode: 8, ...ctx });
      expect(gas.outcome).toBe(gasFails ? 'rejected' : 'inconclusive');
      const bud = explainChallengeSponsorDecision({ decisionCode: 9, ...ctx });
      expect(bud.outcome).toBe(quotaFails ? 'rejected' : 'inconclusive');
      if (quotaFails) expect(bud.quota.shortfallWei).toBe(reserve - quota);
    }
  });

  it('simulation verdict contradicting its checks is inconclusive, not dressed up', () => {
    const base = {
      provenance: { source: 's', capturedAt: NOW, ageSeconds: 0n, stale: false },
      gasLimit: 10n,
      maxFeePerGas: 2n,
      reserveWei: 20n,
      quotaRemainingAfterWei: 80n,
      explanation: { summary: 'x' },
    };
    const pass = {
      id: 'quota', boundary: 'q', status: 'pass',
      current: 20n, limit: 100n, remaining: 80n, unit: 'wei', message: 'm',
    };
    const fail = { ...pass, status: 'fail', limit: 10n, remaining: -10n };
    const unknown = { ...pass, status: 'unknown', limit: null, remaining: null };

    expect(explainSimulation({ ...base, verdict: 'accept', checks: [pass] } as never).outcome)
      .toBe('accepted');
    expect(explainSimulation({ ...base, verdict: 'accept', checks: [fail] } as never).outcome)
      .toBe('inconclusive');
    expect(explainSimulation({ ...base, verdict: 'accept', checks: [unknown] } as never).outcome)
      .toBe('inconclusive');
    expect(explainSimulation({ ...base, verdict: 'accept', checks: [{ bogus: 1 }] } as never).outcome)
      .toBe('inconclusive');
    expect(explainSimulation({ ...base, verdict: 'reject', checks: [pass] } as never).outcome)
      .toBe('inconclusive');
    expect(explainSimulation({ ...base, verdict: 'limited', checks: [fail] } as never).outcome)
      .toBe('inconclusive');
    expect(explainSimulation({ ...base, verdict: 'reject', checks: [fail] } as never).outcome)
      .toBe('rejected');
    // A malformed quota limit is unknown — never inferred "unlimited".
    const malformed = explainSimulation({
      ...base, verdict: 'accept',
      checks: [{ ...pass, limit: 'garbage' }],
    } as never);
    expect(malformed.quota.unlimited).not.toBe(true);
    // An explicit null limit on a passing quota check is the unlimited shape.
    const unlimited = explainSimulation({
      ...base, verdict: 'accept',
      checks: [{ ...pass, limit: null, remaining: null }],
    } as never);
    expect(unlimited.quota.unlimited).toBe(true);
  });

  it('wait-until is never in the past; quota shortfall derives from reserve', () => {
    const e = explainGasPassRejection({
      error: {
        code: 'DAILY_SPEND_EXCEEDED', message: 'x',
        details: { worstCaseCost: 100n, available: 10n },
      },
      window: { nowSeconds: 100_000n, dailyResetsAt: 50_000n },
    });
    expect(e.remediation?.waitUntil).toBeNull();
    const t = explainGasPassRejection({
      error: { code: 'TARGET_NOT_ALLOWED', message: 'x' },
      quotaRemainingWei: 10n, gasLimit: 100n, maxFeePerGasWei: 10n,
    });
    expect(t.quota.remainingAfterWei).toBe(-990n);
    expect(t.quota.shortfallWei).toBe(990n);
  });
});

// --------------------------------------------------------------- reconcile
describe('reconcile invariants (property / fuzz)', () => {
  const goodChain = {
    transactionHash: HASH,
    status: 'success',
    logs: [{ address: ADDR, topics: [HASH2], data: '0x', transactionHash: HASH }],
  };

  it('never throws on junk; verdict is consistent with its checks', () => {
    const junk: unknown[] = [
      null, undefined, 42, 'x', [], {}, { submission: null }, { submission: 'x' },
      { submission: { userOpHash: 42 }, chainReceipt: 'x', bundler: [], accounting: 7, options: 'y' },
      { submission: { outcome: Symbol('s') } },
    ];
    for (const j of junk) {
      let r!: ReturnType<typeof reconcileReceipt>;
      expect(() => {
        r = reconcileReceipt(j as never);
      }).not.toThrow();
      expect(r.verdict).not.toBe('reconciled');
    }
    const rand = rng(0xf17e);
    for (let iter = 0; iter < 200; iter++) {
      const r = reconcileReceipt({
        submission: {
          userOpHash: rand() < 0.8 ? HASH : HASH2,
          transactionHash: HASH,
          sender: ADDR,
          nonce: BigInt(Math.floor(rand() * 10)),
          outcome: rand() < 0.5 ? 'accepted' : 'timeout',
          expectedSuccess: rand() < 0.5,
        },
        bundler: {
          userOpHash: HASH,
          success: rand() < 0.5,
          actualGasCostWei: BigInt(Math.floor(rand() * 2000)),
          logs: [{}],
        },
        chainReceipt: {
          transactionHash: HASH,
          status: rand() < 0.5 ? 'success' : 'reverted',
          success: rand() < 0.5,
          actualGasCostWei: BigInt(Math.floor(rand() * 2000)),
          logs: [{ address: ADDR, topics: [HASH2], data: '0x', transactionHash: HASH }],
        },
        accounting: {
          quotaBeforeWei: BigInt(Math.floor(rand() * 5000)),
          quotaAfterWei: BigInt(Math.floor(rand() * 5000)),
        },
      });
      const failed = r.checks.filter((c) => c.status === 'fail');
      const unknown = r.checks.filter((c) => c.status === 'unknown');
      expect(r.failedChecks).toEqual(failed);
      expect(r.unknownChecks).toEqual(unknown);
      if (failed.length > 0) expect(r.verdict).toBe('mismatch');
      if (r.verdict === 'reconciled') {
        expect(failed).toEqual([]);
        expect(unknown).toEqual([]);
      }
    }
  });

  it('malformed options are a fail check, never a throw or per-character expectations', () => {
    for (const options of [
      { expectedLogTopics: [123] },
      { expectedLogAddresses: [null] },
      { expectedEventNames: 'SpendSettled' },
      { expectedLogTopics: '0xabc' },
      { expectedEventNames: [42] },
      { requirements: { logs: 'yes' } },
      { quotaDebitSource: 'everything' },
    ]) {
      let r!: ReturnType<typeof reconcileReceipt>;
      expect(() => {
        r = reconcileReceipt({
          submission: { transactionHash: HASH },
          chainReceipt: goodChain,
          options: options as never,
        });
      }).not.toThrow();
      expect(r.verdict).toBe('mismatch');
    }
  });

  it('conflicting aliases, unbound chain identity and malformed fields fail', () => {
    // actualGasCostWei vs actualGasCost disagree: neither may be silently dropped.
    expect(
      reconcileReceipt({
        submission: { userOpHash: HASH, transactionHash: HASH2 },
        bundler: {
          userOpHash: HASH, success: true,
          actualGasCostWei: 100n, actualGasCost: 999n, logs: [{}],
        },
        chainReceipt: { ...goodChain, transactionHash: HASH2, success: true, actualGasCostWei: 100n },
      }).verdict,
    ).toBe('mismatch');
    // Chain receipt sender/nonce are bound to the submission.
    expect(
      reconcileReceipt({
        submission: { transactionHash: HASH, sender: ADDR, nonce: 1n },
        chainReceipt: { ...goodChain, sender: ADDR2, nonce: 99n },
      }).verdict,
    ).toBe('mismatch');
    // Malformed bundler nonce is malformed evidence, not ignored.
    expect(
      reconcileReceipt({
        submission: { userOpHash: HASH, transactionHash: HASH2, nonce: 1n },
        bundler: { userOpHash: HASH, success: true, nonce: 'garbage', logs: [{}] },
        chainReceipt: { ...goodChain, transactionHash: HASH2, success: true },
      }).verdict,
    ).toBe('mismatch');
    // Decoded event with garbage address/sender/nonce.
    expect(
      reconcileReceipt({
        submission: { transactionHash: HASH, sender: ADDR, nonce: 1n },
        chainReceipt: {
          transactionHash: HASH, status: 'success',
          events: [{
            name: 'QuotaReserved', address: 'garbage', sender: 'garbage',
            nonce: 'garbage', reservedWei: 5n, remainingWei: 5n,
          }],
        },
      }).verdict,
    ).toBe('mismatch');
    // Negative balances, garbage expected reserve, non-record i1.
    expect(
      reconcileReceipt({
        submission: { transactionHash: HASH },
        chainReceipt: goodChain,
        accounting: {
          senderBalanceBeforeWei: -100n, senderBalanceAfterWei: -100n,
          expectedSenderDeltaWei: 0n,
        },
      }).verdict,
    ).toBe('mismatch');
    expect(
      reconcileReceipt({
        submission: { transactionHash: HASH, expectedReserveWei: 'garbage' },
        chainReceipt: {
          transactionHash: HASH, status: 'success',
          events: [{ name: 'QuotaReserved', reservedWei: 5n, remainingWei: 5n }],
        },
      }).verdict,
    ).toBe('mismatch');
    expect(
      reconcileReceipt({
        submission: { transactionHash: HASH },
        chainReceipt: goodChain,
        accounting: { i1: 'garbage' as never },
      }).verdict,
    ).toBe('mismatch');
    // A junk log object is not log evidence.
    expect(
      reconcileReceipt({
        submission: { transactionHash: HASH },
        chainReceipt: { transactionHash: HASH, status: 'success', logs: [{}] },
      }).verdict,
    ).not.toBe('reconciled');
  });

  it('by default a bundler claim alone never reconciles; settlement identity oracle', () => {
    const rand = rng(0x5eed);
    for (let iter = 0; iter < 100; iter++) {
      const r = reconcileReceipt({
        submission: { userOpHash: HASH, outcome: 'accepted', expectedSuccess: true },
        bundler: {
          userOpHash: HASH, success: true,
          actualGasCostWei: BigInt(Math.floor(rand() * 1000)), logs: [{}],
        },
      });
      expect(r.verdict).not.toBe('reconciled');
    }
    for (let iter = 0; iter < 100; iter++) {
      const actual = BigInt(Math.floor(rand() * 1000));
      const reserve = BigInt(Math.floor(rand() * 1000));
      const stream = BigInt(Math.floor(rand() * 1000));
      const base = actual + reserve - stream;
      const mk = (basePortionWei: bigint) =>
        reconcileReceipt({
          submission: { userOpHash: HASH, transactionHash: HASH2 },
          chainReceipt: { ...goodChain, transactionHash: HASH2 },
          accounting: {
            settlements: [{
              userOpHash: HASH, mode: 'opSucceeded',
              actualGasCostWei: actual, streamPortionWei: stream,
              basePortionWei, postOpGasReserveCostWei: reserve,
            }],
          },
        });
      if (base >= 0n) {
        expect(mk(base).checks.find((c) => c.id === 'settlement.identity')?.status).toBe('pass');
        expect(mk(base + 1n).verdict).toBe('mismatch');
      }
    }
  });
});
