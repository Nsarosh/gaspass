/**
 * bughunt-integrate-20261216.test.ts — integration round 2026-12-16.
 *
 * Residual findings from Sergeant 1's bug hunt, each proven against
 * HEAD 2943606 (+ Sergeant 1/3 patches) before the fix:
 *
 * 1. sanitizeErrorText leaks: a numbered mnemonic list
 *    ("mnemonic: 1. abandon 2. ability ..."), a scheme-relative
 *    localhost URL carrying a path key ("//localhost:8545/v2/<key>"),
 *    and a dot-joined credential label ("api.key: <value>") all
 *    passed through verbatim into error messages/logs.
 * 2. classifyBundlerError threw on an error object with a throwing
 *    getter, despite its documented "pure and total: never throws".
 * 3. forecastSponsorshipRunway derived wei figures (total observed
 *    spend, burn/day, required top-up) could exceed uint256 even
 *    though every input was individually uint256-valid.
 * 4. activateSponsorshipOnce `template: null` silently defaulted to
 *    the demo template via `??` (users: null was already refused).
 * 5. format* tamper-guard asymmetry: formatSponsorRiskAssessment /
 *    formatRunwayForecast / formatPolicyOptimization refused a
 *    tampered result object, but formatQuotaExplanation /
 *    formatNativeSponsoredTxVerification / formatQuotaCapChange /
 *    formatNativeDoctorReport rendered any verdict verbatim.
 */
import { describe, expect, it } from 'vitest';
import type { Address } from 'viem';
import {
  activateSponsorshipOnce,
  classifyBundlerError,
  forecastSponsorshipRunway,
  formatNativeDoctorReport,
  formatNativeSponsoredTxVerification,
  formatQuotaCapChange,
  formatQuotaExplanation,
  sanitizeErrorText,
} from '../src/index.js';

const ADDR = '0x1111111111111111111111111111111111111111' as Address;
const ADDR2 = '0x2222222222222222222222222222222222222222' as Address;
const MAX_UINT256 = (1n << 256n) - 1n;

describe('sanitizeErrorText residual leaks', () => {
  it('redacts a numbered mnemonic list', () => {
    const out = sanitizeErrorText(
      'mnemonic: 1. abandon 2. ability 3. able 4. about 5. above 6. absent',
    );
    expect(out).not.toContain('abandon');
    expect(out).not.toContain('absent');
    expect(out).toContain('[redacted]');
  });

  it('redacts a parenthesised-number seed phrase and a comma list', () => {
    expect(sanitizeErrorText('seed phrase: 1) abandon 2) ability 3) able')).not.toContain('ability');
    expect(sanitizeErrorText('mnemonic: abandon, ability, able, about')).not.toContain('about');
  });

  it('redacts a scheme-relative localhost URL path key', () => {
    const out = sanitizeErrorText('failed //localhost:8545/v2/SECRETKEY123456 end');
    expect(out).not.toContain('SECRETKEY123456');
    expect(out).toContain('//localhost:8545/[redacted]');
    expect(sanitizeErrorText('failed //localhost/v2/SECRETKEY123456 end')).not.toContain(
      'SECRETKEY123456',
    );
    expect(sanitizeErrorText('failed //[::1]:8545/v2/SECRETKEY123456 end')).not.toContain(
      'SECRETKEY123456',
    );
  });

  it('redacts a dot-joined api.key label', () => {
    expect(sanitizeErrorText('api.key: SECRETKEY123456')).not.toContain('SECRETKEY123456');
    expect(sanitizeErrorText('api.key=SECRETKEY123456')).not.toContain('SECRETKEY123456');
    expect(sanitizeErrorText('"api.key": "SECRETKEY123456"')).not.toContain('SECRETKEY123456');
  });

  it('leaves non-credential prose untouched', () => {
    expect(sanitizeErrorText('note // TODO fix later')).toBe('note // TODO fix later');
    expect(sanitizeErrorText('mnemonic is not set')).toBe('mnemonic is not set');
    expect(sanitizeErrorText('api.key is missing')).toBe('api.key is missing');
  });
});

describe('classifyBundlerError throwing getters', () => {
  const evil = (key: string): Record<string, unknown> => {
    const o: Record<string, unknown> = {};
    Object.defineProperty(o, key, {
      get() {
        throw new Error(`boom-${key}`);
      },
    });
    return o;
  };

  it('never throws on throwing code/message/data/details/cause getters', () => {
    for (const key of ['code', 'message', 'data', 'details', 'cause', 'status', 'retryAfterMs']) {
      const c = classifyBundlerError(evil(key));
      expect(c.category).toBe('unknown');
      expect(c.retryable).toBe(false);
    }
  });

  it('still classifies readable fields beside a throwing getter', () => {
    const o = evil('message');
    o.code = -32500;
    const c = classifyBundlerError(o);
    expect(c.rpcCode).toBe(-32500);
    expect(c.category).toBe('invalid-request');
  });

  it('never throws on throwing nested data/details getters', () => {
    const o: Record<string, unknown> = { data: evil('message'), details: evil('category') };
    expect(classifyBundlerError(o).category).toBe('unknown');
  });
});

describe('forecast uint256 derived overflow', () => {
  it('refuses a planned burn above uint256', () => {
    expect(() =>
      forecastSponsorshipRunway({
        availableWei: MAX_UINT256,
        plannedOpsPerDay: 10n,
        expectedCostPerOpWei: MAX_UINT256,
        nowSeconds: 1000n,
      }),
    ).toThrow(/plannedBurnWeiPerDay exceeds uint256/);
  });

  it('refuses a total observed spend above uint256', () => {
    expect(() =>
      forecastSponsorshipRunway({
        availableWei: MAX_UINT256,
        nowSeconds: 1000n,
        samples: [
          { timestampSeconds: 0n, costWei: MAX_UINT256 },
          { timestampSeconds: 500n, costWei: MAX_UINT256 },
        ],
      }),
    ).toThrow(/totalObservedSpendWei exceeds uint256/);
  });

  it('refuses a required top-up above uint256', () => {
    expect(() =>
      forecastSponsorshipRunway({
        availableWei: 0n,
        plannedOpsPerDay: 1n,
        expectedCostPerOpWei: MAX_UINT256,
        nowSeconds: 1000n,
        horizonSeconds: 2n * 86_400n,
      }),
    ).toThrow(/requiredTopUpWei exceeds uint256/);
  });
});

describe('activation template/users null', () => {
  const stubConfig = (extra: Record<string, unknown>) =>
    ({
      registryAddress: ADDR,
      paymasterAddress: ADDR2,
      publicClient: { readContract: async () => true },
      walletClient: {
        writeContract: async () => `0x${'ab'.repeat(32)}`,
        account: { address: ADDR },
      },
      chain: { id: 688689 },
      policyBindings: {
        sponsor: ADDR,
        paymaster: ADDR2,
        allowedTargets: [],
        allowedSelectors: [],
      },
      ...extra,
    }) as never;

  it('template: null is refused, never silently the demo template', async () => {
    await expect(activateSponsorshipOnce(stubConfig({ template: null }))).rejects.toThrow(
      /Unknown policy template/,
    );
  });

  it('users: null is refused', async () => {
    await expect(activateSponsorshipOnce(stubConfig({ users: null }))).rejects.toThrow(
      /users must be an array/,
    );
  });
});

describe('format* tamper guards', () => {
  it('formatNativeSponsoredTxVerification refuses a verdict contradicting its checks', () => {
    expect(() =>
      formatNativeSponsoredTxVerification({
        verdict: 'verified',
        executionStatus: '0x1',
        senderDeltaWei: 0n,
        checks: [{ id: 'sender-delta', status: 'fail', detail: 'delta nonzero' }],
      } as never),
    ).toThrow(/contradicts its checks/);
    expect(() => formatNativeSponsoredTxVerification(null as never)).toThrow(/well-formed/);
  });

  it('formatQuotaCapChange refuses an invented verdict / flipped safeToSet', () => {
    expect(() =>
      formatQuotaCapChange({
        level: 'sponsor budget',
        verdict: 'safe',
        safeToSet: false,
        headroomAfterWei: 1n,
        usedWei: 0n,
        warnings: [],
        requiredActions: [],
      } as never),
    ).toThrow(/well-formed/);
    expect(() =>
      formatQuotaCapChange({
        level: 'sponsor budget',
        verdict: 'totally-safe',
        safeToSet: true,
        headroomAfterWei: null,
        usedWei: null,
        warnings: [],
        requiredActions: [],
      } as never),
    ).toThrow(/well-formed/);
  });

  it('formatNativeDoctorReport refuses ready beside a fail check', () => {
    expect(() =>
      formatNativeDoctorReport({
        overall: 'ready',
        reserveWei: 1n,
        checks: [{ id: 'chain-id', status: 'fail', detail: 'wrong chain' }],
        provenance: { source: 'supplied' },
      } as never),
    ).toThrow(/contradicts its checks/);
    expect(() => formatNativeDoctorReport(null as never)).toThrow(/well-formed/);
  });

  it('formatQuotaExplanation refuses an invented outcome instead of rendering it', () => {
    expect(() =>
      formatQuotaExplanation({
        outcome: 'guaranteed',
        confidence: 'cross-checked',
        headline: 'h',
        summary: 's',
        boundaries: [],
        warnings: [],
        quota: {},
        raw: {},
        provenance: {},
      } as never),
    ).toThrow(/well-formed/);
    expect(() => formatQuotaExplanation(null as never)).toThrow(/well-formed/);
  });
});
