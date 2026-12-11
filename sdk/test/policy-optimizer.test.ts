import { describe, expect, it } from 'vitest';
import {
  formatPolicyOptimization,
  optimizeSponsorshipPolicy,
  type OptimizeSponsorshipPolicyInput,
} from '../src/policyOptimizer.js';
import type { SponsorshipSpendSample } from '../src/forecast.js';
import { ValidationError } from '../src/errors.js';

const DAY = 86_400n;
const NOW = 1_800_000_000n;
const P = 10n ** 18n; // 1 PHRS in wei

/** 40 samples x 0.01 PHRS over 20 days: burn 0.02/day, p95 0.01, 2 ops/day. */
function history(): SponsorshipSpendSample[] {
  return Array.from({ length: 40 }, (_, i) => ({
    timestampSeconds: NOW - 20n * DAY + (20n * DAY * BigInt(i)) / 39n,
    costWei: P / 100n,
  }));
}

function base(over: Partial<OptimizeSponsorshipPolicyInput> = {}): OptimizeSponsorshipPolicyInput {
  return {
    current: {
      maxSpendPerTxWei: P / 10n, // 0.1
      perUserCapWei: 10n * P,
      dailySpendLimitWei: P, // 1
      dailyTxLimit: 100n,
      sponsorBudgetWei: 10n * P,
    },
    availableWei: 5n * P,
    spentWei: (4n * P) / 10n, // 0.4
    samples: history(),
    perUserSpendWei: Array.from({ length: 20 }, (_, i) => (BigInt(i + 1) * P) / 100n),
    nowSeconds: NOW,
    ...over,
  };
}

const rec = (o: ReturnType<typeof optimizeSponsorshipPolicy>, field: string) =>
  o.recommendations.find((r) => r.field === field)!;

describe('optimizeSponsorshipPolicy — recommendation-only contract', () => {
  it('never applies automatically and always requires owner approval', () => {
    const o = optimizeSponsorshipPolicy(base());
    expect(o.appliesAutomatically).toBe(false);
    expect(o.requiresOwnerApproval).toBe(true);
    expect(o.notes.join(' ')).toContain('nothing is applied automatically');
  });

  it('tightens loose caps from evidence (p95/burn/ops x 1.25, per-user p95 x 1.5)', () => {
    const o = optimizeSponsorshipPolicy(base());
    // maxSpendPerTx: p95 0.01 x 1.25 = 0.0125
    expect(rec(o, 'maxSpendPerTx')).toMatchObject({ action: 'tighten', recommended: (125n * P) / 10_000n });
    // dailySpendLimit: burn 0.02/day x 1.25 = 0.025
    expect(rec(o, 'dailySpendLimit')).toMatchObject({ action: 'tighten', recommended: (25n * P) / 1_000n });
    // dailyTxLimit: 2 ops/day x 1.25 = 2.5 -> ceil 3
    expect(rec(o, 'dailyTxLimit')).toMatchObject({ action: 'tighten', recommended: 3n, unit: 'count' });
    // perUserCap: p95 of 0.01..0.20 = 0.19 x 1.5 = 0.285
    expect(rec(o, 'perUserCap')).toMatchObject({ action: 'tighten', recommended: (285n * P) / 1_000n });
    // sponsorBudget: spent 0.4 + 30d burn 0.6 x 1.25 = 1.15
    expect(rec(o, 'sponsorBudget')).toMatchObject({ action: 'tighten', recommended: (115n * P) / 100n });
    expect(o.forecast.confidence).toBe('high');
    expect(rec(o, 'maxSpendPerTx').delta).toBe((125n * P) / 10_000n - P / 10n);
  });

  it('sets a finite cap where the current limit is unlimited (0n)', () => {
    const o = optimizeSponsorshipPolicy(base({
      current: { maxSpendPerTxWei: 0n, sponsorBudgetWei: 10n * P },
    }));
    const r = rec(o, 'maxSpendPerTx');
    expect(r).toMatchObject({ action: 'tighten', current: null, currentUnlimited: true });
    expect(r.recommended).toBe((125n * P) / 10_000n);
    expect(r.delta).toBeNull();
  });

  it('unknown current: states the evidence value but claims no direction', () => {
    const o = optimizeSponsorshipPolicy(base({ current: {} }));
    const r = rec(o, 'maxSpendPerTx');
    expect(r.action).toBe('unknown');
    expect(r.current).toBeNull();
    expect(r.currentUnlimited).toBe(false);
    expect(r.recommended).toBe((125n * P) / 10_000n);
    expect(r.rationale).toContain('Current value unknown');
  });

  it('no evidence: every field unknown with null recommendation, never zero', () => {
    const o = optimizeSponsorshipPolicy({
      current: { maxSpendPerTxWei: P, dailyTxLimit: 10n },
      availableWei: P,
      nowSeconds: NOW,
    });
    for (const r of o.recommendations) {
      expect(r.action).toBe('unknown');
      expect(r.recommended).toBeNull();
      expect(r.confidence).toBe('unknown');
    }
    expect(o.rejectionRateBps).toBeNull();
    expect(o.capsBinding).toBe(false);
  });

  it('keeps a cap already at/below the evidence level (no raise without binding evidence)', () => {
    const o = optimizeSponsorshipPolicy(base({
      current: { maxSpendPerTxWei: P / 200n, sponsorBudgetWei: 10n * P }, // 0.005 < 0.0125
    }));
    expect(rec(o, 'maxSpendPerTx')).toMatchObject({ action: 'keep', recommended: null });
    expect(rec(o, 'maxSpendPerTx').rationale).toContain('no raise is recommended');
  });

  it('raises a binding cap only with rejection-pressure evidence', () => {
    const tight = { maxSpendPerTxWei: P / 200n, sponsorBudgetWei: 10n * P };
    const calm = optimizeSponsorshipPolicy(base({
      current: tight, attempts: { accepted: 99n, rejected: 1n },
    }));
    expect(calm.rejectionRateBps).toBe(100);
    expect(calm.capsBinding).toBe(false);
    expect(rec(calm, 'maxSpendPerTx').action).toBe('keep');

    const binding = optimizeSponsorshipPolicy(base({
      current: tight, attempts: { accepted: 80n, rejected: 20n },
    }));
    expect(binding.rejectionRateBps).toBe(2_000);
    expect(binding.capsBinding).toBe(true);
    expect(rec(binding, 'maxSpendPerTx')).toMatchObject({
      action: 'raise', recommended: (125n * P) / 10_000n,
    });
  });

  it('empty attempts give a null rejection rate, not 0', () => {
    const o = optimizeSponsorshipPolicy(base({ attempts: { accepted: 0n, rejected: 0n } }));
    expect(o.rejectionRateBps).toBeNull();
    expect(o.capsBinding).toBe(false);
  });

  it('never recommends a spend cap above the finite sponsor budget', () => {
    const o = optimizeSponsorshipPolicy(base({
      current: { maxSpendPerTxWei: 10n * P, dailySpendLimitWei: 10n * P, sponsorBudgetWei: P / 100n },
    }));
    expect(rec(o, 'maxSpendPerTx').recommended).toBe(P / 100n);
    expect(rec(o, 'dailySpendLimit').recommended).toBe(P / 100n);
    expect(rec(o, 'maxSpendPerTx').rationale).toContain('Capped at the finite sponsor budget');
  });

  it('sponsorBudget never drops below spent + reserved', () => {
    const o = optimizeSponsorshipPolicy(base({
      availableWei: 200n * P,
      reservedWei: 100n * P,
      spentWei: 5n * P,
      current: { sponsorBudgetWei: 1_000n * P },
    }));
    expect(rec(o, 'sponsorBudget').recommended).toBe(105n * P);
  });

  it('raises sponsorBudget when the forecast needs a top-up to survive the horizon', () => {
    const o = optimizeSponsorshipPolicy(base({
      availableWei: P / 10n, // 0.1 left, burn 0.02/day, 30d horizon needs 0.6
      current: { sponsorBudgetWei: P / 2n }, // spent 0.4 + available 0.1
    }));
    expect(o.forecast.requiredTopUpWei).toBe(P / 2n);
    expect(rec(o, 'sponsorBudget')).toMatchObject({
      action: 'raise', recommended: (115n * P) / 100n,
    });
  });

  it('planned-only traffic drives daily caps; per-tx stays unknown without samples', () => {
    const o = optimizeSponsorshipPolicy({
      current: { dailySpendLimitWei: 10n * P, dailyTxLimit: 1_000n, maxSpendPerTxWei: P },
      availableWei: 10n * P,
      plannedOpsPerDay: 10n,
      expectedCostPerOpWei: P / 100n,
      nowSeconds: NOW,
    });
    expect(rec(o, 'dailySpendLimit').recommended).toBe((125n * P) / 1_000n); // 0.1/day x 1.25
    expect(rec(o, 'dailyTxLimit').recommended).toBe(13n); // ceil(10 x 1.25)
    expect(rec(o, 'maxSpendPerTx').action).toBe('unknown');
    expect(rec(o, 'perUserCap').action).toBe('unknown');
    expect(rec(o, 'sponsorBudget').action).toBe('unknown'); // no spentWei
  });

  it('custom headroom is honoured exactly (10000 bps = evidence level)', () => {
    const o = optimizeSponsorshipPolicy(base({ headroomBps: 10_000 }));
    expect(rec(o, 'maxSpendPerTx').recommended).toBe(P / 100n);
    expect(rec(o, 'dailyTxLimit').recommended).toBe(2n);
  });

  it('thin per-user evidence lowers per-user confidence', () => {
    const o = optimizeSponsorshipPolicy(base({ perUserSpendWei: [P / 10n, P / 5n] }));
    expect(rec(o, 'perUserCap').confidence).toBe('low');
  });

  it('all-zero per-user spends yield unknown, not a zero cap', () => {
    const o = optimizeSponsorshipPolicy(base({ perUserSpendWei: [0n, 0n, 0n] }));
    expect(rec(o, 'perUserCap')).toMatchObject({ action: 'unknown', recommended: null });
  });

  it('does not mutate frozen inputs and is deterministic', () => {
    const samples = Object.freeze(history().map((s) => Object.freeze(s)));
    const perUser = Object.freeze([3n, 1n, 2n]);
    const input = Object.freeze(base({ samples, perUserSpendWei: perUser }));
    const a = optimizeSponsorshipPolicy(input);
    const b = optimizeSponsorshipPolicy(input);
    expect(a.recommendations).toEqual(b.recommendations);
    expect(perUser).toEqual([3n, 1n, 2n]);
  });

  it('format summary renders unknowns as unknown and states owner approval', () => {
    const s = formatPolicyOptimization(optimizeSponsorshipPolicy({
      current: {}, availableWei: P, nowSeconds: NOW,
    }));
    expect(s).toContain('current=unknown');
    expect(s).toContain('owner approval required, nothing applied');
    expect(s).not.toContain('recommended=0');
  });

  it.each([
    ['negative availableWei', { availableWei: -1n }],
    ['negative current limit', { current: { maxSpendPerTxWei: -1n } }],
    ['headroom below 100%', { headroomBps: 9_999 }],
    ['headroom above 400%', { headroomBps: 40_001 }],
    ['non-integer headroom', { headroomBps: 12_500.5 }],
    ['zero horizon', { horizonDays: 0n }],
    ['horizon over 10 years', { horizonDays: 3_651n }],
    ['negative per-user spend', { perUserSpendWei: [1n, -1n] }],
    ['negative attempts', { attempts: { accepted: 1n, rejected: -1n } }],
    ['binding threshold zero', { bindingRejectionBps: 0 }],
  ])('rejects invalid input: %s', (_name, over) => {
    expect(() => optimizeSponsorshipPolicy(base(over as Partial<OptimizeSponsorshipPolicyInput>)))
      .toThrow(ValidationError);
  });

  it('rejects future samples via the forecast engine', () => {
    expect(() => optimizeSponsorshipPolicy(base({
      samples: [{ timestampSeconds: NOW + 1n, costWei: 1n }],
    }))).toThrow(ValidationError);
  });
});
