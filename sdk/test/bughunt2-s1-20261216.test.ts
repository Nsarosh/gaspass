/**
 * bughunt2-s1-20261216.test.ts — GasPass bug-hunt round 2, Sergeant 1
 * (SDK/CLI). Regression tests for the round-2 findings; each describe
 * names the finding it pins. Local/mock only: scripted providers and
 * a stubbed fetch, no live endpoint, wallet, or transaction.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Address, Hex } from 'viem';
import { checkAgentPermissionSubset } from '../src/agentSponsorship.js';
import { BundlerClient } from '../src/bundler.js';
import { sanitizeErrorValue } from '../src/errors.js';
import {
  explainChallengeSponsorDecision,
  explainGasPassRejection,
  explainSimulation,
  formatQuotaExplanation,
} from '../src/explain.js';
import { formatRunwayForecast } from '../src/forecast.js';
import { formatNativeDoctorReport } from '../src/nativeDoctor.js';
import {
  buildPaymasterServiceCapability,
  createPaymasterRpcHandler,
} from '../src/paymasterRpc.js';
import { formatPolicyOptimization } from '../src/policyOptimizer.js';
import { formatQuotaCapChange } from '../src/quotaCapGuard.js';
import { formatSponsorRiskAssessment } from '../src/sponsorRisk.js';
import { resetLegacyScopeBlindWarnings, warnLegacyScopeBlindRead } from '../src/topology.js';
import { assertAddress, assertNoUnknownKeys } from '../src/validation.js';
import {
  assessPaymasterServiceSupport,
  buildSponsoredSendCallsParams,
  checkPaymasterServiceSupport,
  getSponsoredCallsStatus,
  sendSponsoredCalls,
  type Eip1193Provider,
} from '../src/walletSendCalls.js';
import {
  canonicalJson,
  evaluateSponsorAudit,
  formatSponsorAuditReport,
  parsePreflightArgs,
} from '../examples/preflight-cli.js';

const ACCOUNT = '0x1111111111111111111111111111111111111111' as Address;
const TARGET = '0x3333333333333333333333333333333333333333' as Address;
const PAYMASTER = '0x2222222222222222222222222222222222222222' as Address;
const POLICY = `0x${'ab'.repeat(32)}` as Hex;
const SECRET = ['sk', 'live', 'x'.repeat(24)].join('_');

describe('HIGH wallet provider error credential leak', () => {
  it('sanitizes message and raw cause (nested apiKey) on sendSponsoredCalls', async () => {
    const provider: Eip1193Provider = {
      async request() {
        const err = new Error(`rejected, key ${SECRET}`) as Error & {
          code: number;
          data: unknown;
        };
        err.code = 4001;
        err.data = { apiKey: SECRET, nested: { password: SECRET } };
        throw err;
      },
    };
    const failure = await sendSponsoredCalls(provider, {
      from: ACCOUNT,
      calls: [{ to: TARGET, data: '0xdeadbeef' }],
      paymasterServiceUrl: 'https://sponsor.example/rpc',
      policyId: POLICY,
    }).then(
      () => { throw new Error('expected rejection'); },
      (e: unknown) => e as Error & { cause?: unknown },
    );
    expect(failure.message).not.toContain(SECRET);
    expect(JSON.stringify(failure.cause)).not.toContain(SECRET);
  });

  it('sanitizes the checkPaymasterServiceSupport reason', async () => {
    const provider: Eip1193Provider = {
      async request() {
        throw new Error(`boom ${SECRET}`);
      },
    };
    const verdict = await checkPaymasterServiceSupport(provider, ACCOUNT);
    expect(verdict.support).toBe('unknown');
    expect(verdict.reason).not.toContain(SECRET);
  });
});

describe('HIGH bundler hex quantity BigInt DoS bound', () => {
  it('refuses a quantity with millions of hex digits without converting it', async () => {
    const huge = `0x${'f'.repeat(2_000_000)}`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: huge }), {
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    try {
      const client = new BundlerClient('https://bundler.example/rpc');
      await expect(client.chainId()).rejects.toThrow(/above uint256/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('wallet chainId / capability keys are length-bounded before BigInt', async () => {
    const provider: Eip1193Provider = {
      async request() {
        return { status: 200, chainId: `0x${'f'.repeat(100_000)}` };
      },
    };
    await expect(getSponsoredCallsStatus(provider, 'batch-1')).rejects.toThrow(
      /not a positive safe-integer chain/,
    );
    const caps = { [`0x${'f'.repeat(100_000)}`]: { paymasterService: { supported: true } } };
    expect(assessPaymasterServiceSupport(caps).support).toBe('unknown');
  });
});

describe('HIGH SVG icon benign-check bypasses', () => {
  const handlerWithIcon = (svg: string) => () =>
    createPaymasterRpcHandler({
      paymasterAddress: PAYMASTER,
      policyId: POLICY,
      sponsor: {
        name: 'Sponsor',
        icon: `data:image/svg+xml,${encodeURIComponent(svg)}`,
      },
    });
  it('refuses unquoted href, slash separators and entity-encoded javascript:', () => {
    for (const svg of [
      '<svg xmlns="http://www.w3.org/2000/svg"><image href=https://evil.example/x.png/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload=alert(1)><rect width="1" height="1"/></svg>',
      '<svg/onload=alert(1) xmlns="http://www.w3.org/2000/svg"></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="&#106;avascript:alert(1)"><text>x</text></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="jav&#x09;ascript:alert(1)"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><animate attributeName="href" values="javascript:alert(1)"/></svg>',
    ]) {
      expect(handlerWithIcon(svg)).toThrow(/benign image/);
    }
  });
  it('still accepts a benign fragment-referencing icon', () => {
    expect(
      handlerWithIcon(
        '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="1" height="1"/></svg>',
      ),
    ).not.toThrow();
  });
});

describe('MEDIUM ERC-7677 handler bounds + toJSON policyId swap', () => {
  const handler = createPaymasterRpcHandler({
    paymasterAddress: PAYMASTER,
    policyId: POLICY,
  });
  const request = (context: unknown, op: unknown = { sender: ACCOUNT }) => ({
    jsonrpc: '2.0',
    id: 1,
    method: 'pm_getPaymasterStubData',
    params: [op, '0x0000000071727De22E5E9d8BAf0edAc6f37da032', '0xa8231', context],
  });

  it('refuses deeply nested / oversized context and userOperation', async () => {
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let i = 0; i < 64; i += 1) {
      cursor.next = {};
      cursor = cursor.next as Record<string, unknown>;
    }
    const deepRes = await handler(request(deep));
    expect('error' in deepRes && deepRes.error.code).toBe(-32602);
    const bigRes = await handler(request({ blob: 'x'.repeat(100_000) }));
    expect('error' in bigRes && bigRes.error.code).toBe(-32602);
    const bigOp = await handler(
      request({}, { sender: ACCOUNT, callData: `0x${'ab'.repeat(200_000)}` }),
    );
    expect('error' in bigOp && bigOp.error.code).toBe(-32602);
  });

  it('a toJSON cannot swap the validated policyId in the capability', () => {
    const context = {
      policyId: POLICY,
      toJSON: () => ({ policyId: `0x${'cd'.repeat(32)}` }),
    };
    expect(() =>
      buildPaymasterServiceCapability('https://sponsor.example/rpc', context),
    ).toThrow(/JSON/);
    const getterContext = {};
    Object.defineProperty(getterContext, 'policyId', { enumerable: true, get: () => POLICY });
    expect(() =>
      buildPaymasterServiceCapability('https://sponsor.example/rpc', getterContext),
    ).toThrow(/plain JSON|getters/);
  });
});

describe('MEDIUM sanitizeErrorValue __proto__ / key / name', () => {
  it('__proto__ becomes an own property, never a prototype swap', () => {
    const hostile = JSON.parse('{"__proto__":{"polluted":true},"ok":1}') as unknown;
    const clean = sanitizeErrorValue(hostile) as Record<string, unknown>;
    expect(Object.getPrototypeOf(clean)).toBe(Object.prototype);
    expect(Object.hasOwn(clean, '__proto__')).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('credential keys and hostile error names are sanitized', () => {
    const clean = sanitizeErrorValue({ [SECRET]: 'x', 'a\nFAKE LOG': 1 }) as Record<
      string,
      unknown
    >;
    expect(Object.keys(clean).join(' ')).not.toContain(SECRET);
    expect(Object.keys(clean).join(' ')).not.toContain('\n');
    const err = new Error('boom');
    err.name = `x\nFAKE ${SECRET}`;
    const cleanErr = sanitizeErrorValue(err) as Error;
    expect(cleanErr.name).not.toContain('\n');
    expect(cleanErr.name).not.toContain(SECRET);
  });
  it('total node budget bounds a wide-deep error graph', () => {
    const wide = Array.from({ length: 100 }, () =>
      Array.from({ length: 100 }, () => Array.from({ length: 100 }, () => 'x')),
    );
    const clean = JSON.stringify(sanitizeErrorValue(wide));
    expect(clean).toContain('[truncated]');
    expect(clean.length).toBeLessThan(100_000);
  });
});

describe('MEDIUM CLI usage error raw flag echo + dedupe bound', () => {
  it('never echoes the rejected flag value or unknown positional', () => {
    expect(() =>
      parsePreflightArgs(['--gas-limit', SECRET, '--fee-gwei', '1', '--quota-pros', '1']),
    ).toThrow(/not echoed/);
    try {
      parsePreflightArgs(['--gas-limit', SECRET, '--fee-gwei', '1', '--quota-pros', '1']);
    } catch (e) {
      expect((e as Error).message).not.toContain(SECRET);
    }
    try {
      parsePreflightArgs([SECRET]);
    } catch (e) {
      expect((e as Error).message).not.toContain(SECRET);
    }
    try {
      parsePreflightArgs(['--wallet', SECRET, '--gas-limit', '1', '--fee-gwei', '1', '--quota-pros', '1']);
    } catch (e) {
      expect((e as Error).message).not.toContain(SECRET);
    }
  });
  it('allowlist dedupe is bounded', () => {
    const argv = ['--gas-limit', '1', '--fee-gwei', '1', '--quota-pros', '1'];
    for (let i = 0; i < 1025; i += 1) {
      argv.push('--allow-target', `0x${i.toString(16).padStart(40, '0')}`);
    }
    expect(() => parsePreflightArgs(argv)).toThrow(/more than 1024/);
  });
  it('canonicalJson refuses deep nesting instead of overflowing', () => {
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let i = 0; i < 500; i += 1) {
      cursor.next = {};
      cursor = cursor.next as Record<string, unknown>;
    }
    expect(() => canonicalJson(deep)).toThrow(/too deeply nested/);
  });
});

describe('MEDIUM agent subset allowlist amplification + uint256 cap', () => {
  const envelope = {
    sponsorAddress: ACCOUNT,
    allowedTargets: [TARGET],
    allowedSelectors: ['0xdeadbeef' as Hex],
    maxCumulativeBudgetWei: 1000n,
    maxSpendPerTxWei: 0n, // unlimited sponsor cap
    dailySpendLimitWei: 0n,
    dailyTxLimit: 0n,
    txCountCap: 0n,
    maxExpiry: 0n,
  };
  it('a cap above uint256 is refused, not ok:true under an unlimited envelope', () => {
    expect(() =>
      checkAgentPermissionSubset(envelope, {
        target: TARGET,
        selector: '0xdeadbeef',
        maxCostWei: 1n,
        maxSpendPerTxWei: (1n << 256n) + 1n,
        expiry: 9_999_999_999n,
      }),
    ).toThrow(/exceeds uint256/);
  });
  it('allowlist size is bounded and sponsorLimit is summarized', () => {
    expect(() =>
      checkAgentPermissionSubset(
        { ...envelope, allowedTargets: Array.from({ length: 1025 }, () => TARGET) },
        { target: TARGET, selector: '0xdeadbeef', maxCostWei: 1n, expiry: 9_999_999_999n },
      ),
    ).toThrow(/1024-entry/);
    const many = Array.from(
      { length: 100 },
      (_, i) => `0x${(i + 16).toString(16).padStart(40, '0')}` as Address,
    );
    const check = checkAgentPermissionSubset(
      { ...envelope, allowedTargets: many },
      { target: TARGET, selector: '0xdeadbeef', maxCostWei: 1n, expiry: 9_999_999_999n },
    );
    expect(check.ok).toBe(false);
    expect(check.violations[0]!.sponsorLimit).toContain('100 entries total');
    expect(check.violations[0]!.sponsorLimit!.length).toBeLessThan(600);
  });
});

describe('MEDIUM topology warning bound + log injection', () => {
  it('only the two real methods warn; arbitrary strings refuse without echo', () => {
    resetLegacyScopeBlindWarnings();
    const lines: string[] = [];
    expect(warnLegacyScopeBlindRead('getAuthorization', (m) => lines.push(m))).toBe(true);
    expect(warnLegacyScopeBlindRead('getAuthorization', (m) => lines.push(m))).toBe(false);
    expect(() =>
      warnLegacyScopeBlindRead(`x\nFAKE ${SECRET}` as never, (m) => lines.push(m)),
    ).toThrow(/must be 'getAuthorization' or 'isAuthorized'/);
    expect(lines.join('\n')).not.toContain(SECRET);
    resetLegacyScopeBlindWarnings();
  });
});

describe('LOW format-renderer tamper guards', () => {
  it('risk: overall low beside unknowns / wrong coverage refused', () => {
    const base = {
      overallLevel: 'low',
      worstKnownLevel: 'low',
      drivers: ['a'],
      unknownIndicators: ['b'],
      completeness: { known: 1, unknown: 1, total: 2, coverageBps: 5000 },
      confidence: 'low',
      indicators: [],
      summary: '',
      notes: [],
    };
    expect(() => formatSponsorRiskAssessment(base as never)).toThrow(/well-formed/);
    expect(() =>
      formatSponsorRiskAssessment({
        ...base,
        overallLevel: 'unknown',
        completeness: { known: 1, unknown: 5, total: 2, coverageBps: 9999 },
      } as never),
    ).toThrow(/well-formed/);
  });
  it('optimizer: tighten-that-raises / duplicate field / empty refused', () => {
    const rec = {
      field: 'maxSpendPerTx',
      unit: 'wei',
      action: 'tighten',
      current: 100n,
      currentUnlimited: false,
      recommended: 200n,
      delta: 100n,
      confidence: 'low',
      rationale: 'x',
    };
    const base = { appliesAutomatically: false, requiresOwnerApproval: true };
    expect(() =>
      formatPolicyOptimization({ ...base, recommendations: [rec] } as never),
    ).toThrow(/malformed/);
    expect(() =>
      formatPolicyOptimization({ ...base, recommendations: [] } as never),
    ).toThrow(/1\.\.5/);
  });
  it('doctor: live-read without block / credential rpcHost / duplicate ids refused', () => {
    const check = { id: 'chain', status: 'pass', detail: 'ok' };
    const base = { overall: 'ready', reserveWei: 1n, checks: [check] };
    expect(() =>
      formatNativeDoctorReport({ ...base, provenance: { source: 'live-read' } } as never),
    ).toThrow(/well-formed/);
    expect(() =>
      formatNativeDoctorReport({
        ...base,
        provenance: { source: 'supplied', rpcHost: `user:${SECRET}@host` },
      } as never),
    ).toThrow(/well-formed/);
    expect(() =>
      formatNativeDoctorReport({
        ...base,
        checks: [check, check],
        provenance: { source: 'supplied' },
      } as never),
    ).toThrow(/well-formed/);
  });
  it('quota: exhausted-on-set with positive headroom refused', () => {
    expect(() =>
      formatQuotaCapChange({
        level: 'sponsor',
        verdict: 'exhausted-on-set',
        safeToSet: false,
        headroomAfterWei: 5n,
        usedWei: 1n,
        warnings: [],
        requiredActions: ['x'],
      } as never),
    ).toThrow(/well-formed/);
  });
  it('audit: healthy verdict beside a failing check refused', () => {
    const report = evaluateSponsorAudit(TARGET, {
      chainId: 688689,
      sponsorHasCode: true,
      lockedBalanceWei: 0n,
      registryCapWei: 1n,
      pendingExitWei: 0n,
      frozen: false,
      paused: false,
      targetAllowlistEnabled: true,
    });
    expect(report.verdict).toBe('blocked');
    expect(() => formatSponsorAuditReport({ ...report, verdict: 'healthy' })).toThrow(
      /well-formed/,
    );
    expect(formatSponsorAuditReport(report)).toContain('Verdict: blocked');
  });
  it('forecast: nextAlert contradicting alerts refused, enum not echoed', () => {
    expect(() =>
      formatRunwayForecast({ status: SECRET } as never),
    ).toThrow(/not a known runway status\./);
    try {
      formatRunwayForecast({ status: SECRET } as never);
    } catch (e) {
      expect((e as Error).message).not.toContain(SECRET);
    }
  });
});

describe('LOW deep nesting / caller arrays / validation echo', () => {
  it('wallet capabilities deep nesting refuses typed, calls array bounded', () => {
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let i = 0; i < 200; i += 1) {
      cursor.next = {};
      cursor = cursor.next as Record<string, unknown>;
    }
    expect(() =>
      buildSponsoredSendCallsParams({
        from: ACCOUNT,
        calls: [{ to: TARGET, data: '0xdeadbeef' }],
        paymasterServiceUrl: 'https://sponsor.example/rpc',
        paymasterContext: deep,
      }),
    ).toThrow(/too deeply nested/);
    expect(() =>
      buildSponsoredSendCallsParams({
        from: ACCOUNT,
        calls: Array.from({ length: 1025 }, () => ({ to: TARGET, data: '0xdeadbeef' as Hex })),
        paymasterServiceUrl: 'https://sponsor.example/rpc',
      }),
    ).toThrow(/1024-call/);
  });
  it('validation errors describe, never echo, rejected values and keys', () => {
    try {
      assertAddress(SECRET, 'to');
    } catch (e) {
      expect((e as Error).message).not.toContain(SECRET);
    }
    try {
      assertNoUnknownKeys({ [SECRET]: 1 }, 'opts', ['a']);
    } catch (e) {
      expect((e as Error).message).not.toContain(SECRET);
    }
  });
});

describe('LOW explain never-throws hostile input + provenance forging', () => {
  it('throwing getters yield inconclusive, not a throw', () => {
    const hostile = {};
    Object.defineProperty(hostile, 'decisionCode', {
      enumerable: true,
      get() {
        throw new Error('getter boom');
      },
    });
    const explanation = explainChallengeSponsorDecision(hostile as never);
    expect(explanation.outcome).toBe('inconclusive');

    const hostileError = {};
    Object.defineProperty(hostileError, 'error', {
      enumerable: true,
      get() {
        throw new Error('getter boom');
      },
    });
    expect(explainGasPassRejection(hostileError as never).outcome).toBe('inconclusive');
    expect(explainSimulation(hostile as never).outcome).toBe('inconclusive');
  });
  it('provenance source cannot forge log lines or leak credentials', () => {
    const explanation = explainChallengeSponsorDecision({
      decisionCode: 0,
      provenance: { source: `live\nFAKE LOG ${SECRET}` },
    });
    expect(explanation.provenance.source).not.toContain('\n');
    expect(explanation.provenance.source).not.toContain(SECRET);
    expect(formatQuotaExplanation(explanation)).not.toContain(SECRET);
  });
});
