import { describe, expect, it } from 'vitest';
import { assessQuotaCapChange, formatQuotaCapChange } from '../src/quotaCapGuard.js';
import { ValidationError } from '../src/errors.js';

const ETH = 10n ** 18n;

describe('assessQuotaCapChange (F-R4-1 operational guard)', () => {
  it('tightening an existing cap above spent+committed with no live reservations is safe', () => {
    const a = assessQuotaCapChange({
      level: 'sponsor budget',
      currentCapWei: 10n * ETH,
      proposedCapWei: 5n * ETH,
      spentWei: 2n * ETH,
      committedWei: 0n,
      liveReservations: 0n,
    });
    expect(a.verdict).toBe('safe');
    expect(a.safeToSet).toBe(true);
    expect(a.headroomAfterWei).toBe(3n * ETH);
    expect(a.warnings).toEqual([]);
  });

  it('cap below spent+committed is exhausted-on-set, never safe', () => {
    const a = assessQuotaCapChange({
      level: 'sponsor budget',
      currentCapWei: 0n,
      proposedCapWei: 1n * ETH,
      spentWei: 0n,
      committedWei: 2n * ETH,
      liveReservations: 1n,
      unreservedSpendVerified: true,
    });
    expect(a.verdict).toBe('exhausted-on-set');
    expect(a.safeToSet).toBe(false);
    expect(a.headroomAfterWei).toBe(-1n * ETH);
    expect(a.requiredActions.length).toBeGreaterThan(0);
  });

  it('0 -> nonzero binds live reservations retroactively and says so', () => {
    const a = assessQuotaCapChange({
      level: 'target cap',
      currentCapWei: 0n,
      proposedCapWei: 5n * ETH,
      spentWei: 1n * ETH,
      committedWei: 2n * ETH,
      liveReservations: 3n,
      unreservedSpendVerified: true,
    });
    expect(a.verdict).toBe('binds-live-reservations');
    expect(a.safeToSet).toBe(false);
    expect(a.warnings.join(' ')).toMatch(/retroactively/);
  });

  it('0 -> nonzero without unreserved-spend verification is flagged (consume() residual)', () => {
    const a = assessQuotaCapChange({
      level: 'sponsor budget',
      currentCapWei: 0n,
      proposedCapWei: 5n * ETH,
      spentWei: 0n,
      committedWei: 0n,
      liveReservations: 0n,
    });
    expect(a.verdict).toBe('verify-unreserved-spend');
    expect(a.safeToSet).toBe(false);
    expect(a.warnings.join(' ')).toMatch(/unreserved spend/);
    // With the operator attestation the same figures are safe.
    const b = assessQuotaCapChange({
      level: 'sponsor budget',
      currentCapWei: 0n,
      proposedCapWei: 5n * ETH,
      spentWei: 0n,
      committedWei: 0n,
      liveReservations: 0n,
      unreservedSpendVerified: true,
    });
    expect(b.verdict).toBe('safe');
  });

  it('unknown figures are never safe and never rendered as zero', () => {
    for (const patch of [{ spentWei: null }, { committedWei: null }, { liveReservations: null }]) {
      const a = assessQuotaCapChange({
        level: 'policy budget',
        currentCapWei: 10n * ETH,
        proposedCapWei: 5n * ETH,
        spentWei: 0n,
        committedWei: 0n,
        liveReservations: 0n,
        ...patch,
      });
      expect(a.verdict).toBe('unknown');
      expect(a.safeToSet).toBe(false);
      expect(a.headroomAfterWei).toBeNull();
    }
  });

  it('unsetting or raising a cap is a loosening, flagged not safe', () => {
    const unset = assessQuotaCapChange({
      level: 'user cap',
      currentCapWei: 5n * ETH,
      proposedCapWei: 0n,
      spentWei: 1n * ETH,
      committedWei: 0n,
      liveReservations: 0n,
    });
    expect(unset.verdict).toBe('loosening');
    expect(unset.safeToSet).toBe(false);
    const raise = assessQuotaCapChange({
      level: 'user cap',
      currentCapWei: 5n * ETH,
      proposedCapWei: 6n * ETH,
      spentWei: 1n * ETH,
      committedWei: 0n,
      liveReservations: 0n,
    });
    expect(raise.verdict).toBe('loosening');
  });

  it('exact-fit cap (headroom 0) with live reservations binds but is not exhausted', () => {
    const a = assessQuotaCapChange({
      level: 'sponsor budget',
      currentCapWei: 10n * ETH,
      proposedCapWei: 3n * ETH,
      spentWei: 1n * ETH,
      committedWei: 2n * ETH,
      liveReservations: 1n,
    });
    expect(a.headroomAfterWei).toBe(0n);
    expect(a.verdict).toBe('binds-live-reservations');
  });

  it('rejects negative / non-bigint wei inputs', () => {
    expect(() =>
      assessQuotaCapChange({
        level: 'x',
        currentCapWei: -1n,
        proposedCapWei: 1n,
        spentWei: 0n,
        committedWei: 0n,
        liveReservations: 0n,
      }),
    ).toThrow(ValidationError);
  });

  it('formatQuotaCapChange carries verdict and headroom', () => {
    const a = assessQuotaCapChange({
      level: 'sponsor budget',
      currentCapWei: 10n * ETH,
      proposedCapWei: 5n * ETH,
      spentWei: 2n * ETH,
      committedWei: 0n,
      liveReservations: 0n,
    });
    expect(formatQuotaCapChange(a)).toContain('sponsor budget: safe');
  });

  it('contradictory live/committed figures are unknown, never safe (Round 19)', () => {
    // Live reservations each commit a positive amount, so live > 0
    // with committed == 0 (or the reverse) cannot describe one level
    // at one block. Previously the first case fell through to safe.
    for (const patch of [
      { committedWei: 0n, liveReservations: 2n },
      { committedWei: 1n * ETH, liveReservations: 0n },
    ]) {
      const a = assessQuotaCapChange({
        level: 'sponsor budget',
        currentCapWei: 10n * ETH,
        proposedCapWei: 5n * ETH,
        spentWei: 0n,
        unreservedSpendVerified: true,
        ...patch,
      });
      expect(a.verdict).toBe('unknown');
      expect(a.safeToSet).toBe(false);
      expect(a.warnings.join(' ')).toMatch(/contradict/);
      expect(a.requiredActions.length).toBeGreaterThan(0);
    }
  });

  it('re-setting the current cap is no-change, not binds/exhausted/loosening (Round 19)', () => {
    const same = assessQuotaCapChange({
      level: 'sponsor budget',
      currentCapWei: 3n * ETH,
      proposedCapWei: 3n * ETH,
      spentWei: 1n * ETH,
      committedWei: 2n * ETH,
      liveReservations: 1n,
    });
    expect(same.verdict).toBe('no-change');
    expect(same.safeToSet).toBe(false);
    expect(same.headroomAfterWei).toBe(0n);
    const unsetSame = assessQuotaCapChange({
      level: 'sponsor budget',
      currentCapWei: 0n,
      proposedCapWei: 0n,
      spentWei: 0n,
      committedWei: 0n,
      liveReservations: 0n,
    });
    expect(unsetSame.verdict).toBe('no-change');
    expect(unsetSame.warnings.join(' ')).toMatch(/unconfigured/);
  });

  it('unknown keys, non-boolean attestation, empty level and oversized caps throw (Round 19)', () => {
    const base = {
      level: 'sponsor budget',
      currentCapWei: 10n * ETH,
      proposedCapWei: 5n * ETH,
      spentWei: 0n,
      committedWei: 0n,
      liveReservations: 0n,
    };
    expect(() =>
      assessQuotaCapChange({ ...base, unreservedSpendVerifiedd: true } as never),
    ).toThrow(ValidationError);
    expect(() =>
      assessQuotaCapChange({ ...base, unreservedSpendVerified: 'true' } as never),
    ).toThrow(ValidationError);
    expect(() => assessQuotaCapChange({ ...base, level: '  ' })).toThrow(ValidationError);
    expect(() => assessQuotaCapChange(null as never)).toThrow(ValidationError);
    expect(() =>
      assessQuotaCapChange({ ...base, proposedCapWei: 1n << 256n }),
    ).toThrow(ValidationError);
  });

  it('loosening with contradictory figures still carries the contradiction warning (Round 19)', () => {
    const a = assessQuotaCapChange({
      level: 'user cap',
      currentCapWei: 5n * ETH,
      proposedCapWei: 6n * ETH,
      spentWei: 0n,
      committedWei: 0n,
      liveReservations: 3n,
    });
    expect(a.verdict).toBe('loosening');
    expect(a.safeToSet).toBe(false);
    expect(a.warnings.join(' ')).toMatch(/contradict/);
    expect(formatQuotaCapChange(a)).toContain('user cap: loosening');
  });
});
