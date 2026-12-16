/**
 * az-s1-bughunt-20261216.test.ts — A-Z bug-hunt fix round, Sergeant 1
 * (SDK/code). Regression tests for the audit findings fixed in this
 * round; each describe names the finding it pins. Local/mock only:
 * the bundler is the local mock fixture, no live endpoint, wallet,
 * or transaction is involved.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeErrorResult, type Address, type Hex, type WalletClient } from 'viem';
import { gasPassPaymasterErrorsAbi } from '../src/abis.generated.js';
import {
  BundlerClient,
  classifyBundlerError,
  decodeBundlerError,
  type BundlerUserOperation,
} from '../src/bundler.js';
import { resolveConfig, type GasPassInitConfig } from '../src/config.js';
import {
  BundlerError,
  decodeSponsorshipError,
  sanitizeErrorText,
} from '../src/errors.js';
import { explainChallengeSponsorDecision, formatQuotaExplanation } from '../src/explain.js';
import { forecastSponsorshipRunway, formatRunwayForecast } from '../src/forecast.js';
import { GasPassInspector } from '../src/inspection.js';
import { formatNativeDoctorReport } from '../src/nativeDoctor.js';
import { formatNativeSponsoredTxVerification } from '../src/nativeVerify.js';
import {
  buildPaymasterServiceCapability,
  createPaymasterRpcHandler,
} from '../src/paymasterRpc.js';
import { formatPolicyOptimization, optimizeSponsorshipPolicy } from '../src/policyOptimizer.js';
import { formatQuotaCapChange } from '../src/quotaCapGuard.js';
import { reconcileReceipt, type ReconcileInput } from '../src/reconcile.js';
import { simulatePolicy } from '../src/simulate.js';
import { assessSponsorRisk, formatSponsorRiskAssessment } from '../src/sponsorRisk.js';
import { assertAddress, assertSecureHttpUrl } from '../src/validation.js';
import {
  MOCK_ENTRY_POINT,
  startMockBundler,
  type MockBundler,
} from './fixtures/mock-bundler.js';

const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const ADDR = '0x1111111111111111111111111111111111111111' as Address;
const ADDR2 = '0x2222222222222222222222222222222222222222' as Address;
const ADDR3 = '0x3333333333333333333333333333333333333333' as Address;

describe('MEDIUM sanitizeErrorText leak paths', () => {
  it('quoted / seed: / recovery-phrase / camelCase phrase labels redact', () => {
    for (const text of [
      'mnemonic: "abandon ability able about above absent"',
      "mnemonic: 'abandon ability able about'",
      'seed: abandon ability able about above absent',
      'recovery phrase: abandon ability able about',
      'recoveryPhrase: abandon ability able about',
      'seedPhrase: abandon ability able about',
      'seed phrase is abandon ability able about',
      '{"mnemonic":"abandon ability able about"}',
    ]) {
      expect(sanitizeErrorText(text), text).not.toContain('abandon');
      expect(sanitizeErrorText(text), text).not.toContain('ability');
    }
    // Prose stays prose.
    expect(sanitizeErrorText('mnemonic is not set')).toBe('mnemonic is not set');
  });

  it('camelCase credential labels redact (sessionId/signingKey/passwordHash)', () => {
    for (const text of [
      'sessionId: abc123secretvalue',
      '"sessionId": "abc123secretvalue"',
      'signingKey: abc123secretvalue',
      'passwordHash: abc123secretvalue',
    ]) {
      expect(sanitizeErrorText(text), text).not.toContain('abc123secretvalue');
    }
    expect(sanitizeErrorText('author: alice wrote this')).toContain('alice');
  });

  it('URL password containing @ and underscore hosts redact whole carrier', () => {
    const out = sanitizeErrorText('failed https://user:p@ssw0rd@example.com/v2/key123 end');
    expect(out).not.toContain('ssw0rd');
    expect(out).not.toContain('key123');
    expect(out).toContain('example.com');
    const rel = sanitizeErrorText('failed //my_host.example.com/v2/SECRETKEY123 end');
    expect(rel).not.toContain('SECRETKEY123');
    expect(rel).toContain('my_host.example.com');
    expect(sanitizeErrorText('note // TODO fix later')).toBe('note // TODO fix later');
  });

  it('nested credential in cause / details.data is deep-sanitized', () => {
    const decoded = decodeBundlerError(
      {
        code: -32000,
        message: 'upstream failed',
        data: { apiKey: 'SECRET123456', nested: { password: 'hunter2secret' }, note: 'quota' },
      },
      'eth_sendUserOperation',
    );
    const rendered = JSON.stringify(decoded.details) + JSON.stringify(decoded.cause);
    expect(rendered).not.toContain('SECRET123456');
    expect(rendered).not.toContain('hunter2secret');
    expect(rendered).toContain('quota');

    const unknown = decodeSponsorshipError({
      message: 'boom',
      cause: { sessionId: 'abc123secretvalue' },
    });
    expect(JSON.stringify(unknown.cause)).not.toContain('abc123secretvalue');
  });
});

describe('MEDIUM assertSecureHttpUrl path-carried API key', () => {
  it('blocks /v2/<key>, labelled segments and long token segments', () => {
    for (const url of [
      'https://rpc.example.com/v2/abc123DEF456ghi789JKL012',
      'https://pm.example.com/apiKey/abc123secretvalue',
      `https://pm.example.com/${'a1'.repeat(20)}`,
    ]) {
      expect(() => assertSecureHttpUrl(url, 'url'), url).toThrow(/path/);
      expect(() => buildPaymasterServiceCapability(url), url).toThrow();
    }
    // Plain service paths stay valid.
    expect(assertSecureHttpUrl('https://pm.example.com/rpc', 'url')).toContain('/rpc');
    expect(assertSecureHttpUrl('https://pm.example.com/v1/paymaster', 'url')).toContain('/v1/');
    expect(assertSecureHttpUrl('https://pm.example.com/api/paymaster', 'url')).toContain('/api/');
  });
});

const TX = `0x${'cd'.repeat(32)}`;
const reconcileBase = (): ReconcileInput => ({
  submission: {
    kind: 'directTransaction',
    transactionHash: TX,
    sender: ADDR,
    outcome: 'accepted',
    expectedReceiptStatus: 'success',
    expectedReserveWei: 100n,
  },
  chainReceipt: {
    transactionHash: TX,
    status: '0x1',
    logs: [
      {
        address: ADDR2,
        topics: [`0x${'ef'.repeat(32)}`],
        data: '0x',
        transactionHash: TX,
        removed: false,
      },
    ],
  },
  accounting: {
    quotaBeforeWei: 1000n,
    quotaAfterWei: 900n,
    reserveWei: 100n,
  },
  options: { requirements: { accounting: true } },
});

describe('MEDIUM reconcile unknown-key typo + quota derivation', () => {
  it('a typo in requirements/options/input fails instead of reconciling', () => {
    expect(reconcileReceipt(reconcileBase()).verdict).toBe('reconciled');
    const typoReq = reconcileBase();
    typoReq.options = { requirements: { accouting: true } as never };
    expect(reconcileReceipt(typoReq).verdict).toBe('mismatch');
    const typoInput = { ...reconcileBase(), accouting: {} } as never;
    expect(reconcileReceipt(typoInput).verdict).toBe('mismatch');
    const typoAccounting = reconcileBase();
    typoAccounting.accounting = { ...typoAccounting.accounting, quotaAfterWeii: 900n } as never;
    expect(reconcileReceipt(typoAccounting).verdict).toBe('mismatch');
  });

  it('quota derivation uses consensus across settlements, not the first', () => {
    const input = reconcileBase();
    input.submission = { kind: 'userOperation', userOpHash: TX, sender: ADDR, outcome: 'accepted' };
    input.chainReceipt = {
      transactionHash: TX,
      userOpHash: TX,
      status: '0x1',
      success: true,
      events: [
        {
          name: 'SpendSettled',
          userOpHash: TX,
          user: ADDR,
          mode: 'opSucceeded',
          actualGasCostWei: 90n,
          streamPortionWei: 0n,
          basePortionWei: 100n,
          postOpGasReserveCostWei: 10n,
        },
      ],
    };
    // Shell accounting settlement first (no amounts): derivation must
    // still find the decoded settlement's basePortion.
    input.accounting = {
      quotaBeforeWei: 1000n,
      quotaAfterWei: 900n,
      settlements: [{ userOpHash: TX, user: ADDR }],
    };
    input.options = { requirements: { accounting: true }, quotaDebitSource: 'basePortion' };
    const r = reconcileReceipt(input);
    expect(r.checks.find((c) => c.id === 'accounting.quota-delta')?.status).toBe('pass');

    // Disagreeing derived settledCost across sources fails.
    const disagree = structuredClone(input) as ReconcileInput;
    disagree.accounting = {
      quotaBeforeWei: 1000n,
      quotaAfterWei: 900n,
      settlements: [{ userOpHash: TX, user: ADDR, settledCostWei: 55n }],
    };
    disagree.options = { requirements: { accounting: true }, quotaDebitSource: 'settledCost' };
    const r2 = reconcileReceipt(disagree);
    expect(r2.verdict).toBe('mismatch');
    expect(r2.checks.some((c) => c.id === 'accounting.quota-derivation' && c.status === 'fail')).toBe(true);
  });
});

describe('MEDIUM simulate value cap', () => {
  it('non-zero value with no cap is unknown -> limited; zero value passes', () => {
    const base = {
      wallet: ADDR,
      snapshot: {
        kind: 'challenge-sponsor' as const,
        maxGasLimit: 300_000n,
        quotaRemainingWei: 10n ** 18n,
        capturedAt: 1_800_000_000n,
        source: 'manual' as const,
        paused: false,
        authorized: true,
        allowedTargets: [ADDR2],
        allowedSelectors: ['0xa444f5e9' as Hex],
      },
      gasLimit: 150_000n,
      maxFeePerGas: 1_000_000_000n,
      target: ADDR2,
      selector: '0xa444f5e9' as Hex,
      nowSeconds: 1_800_000_000n,
    };
    const noCap = simulatePolicy({ ...base, amountWei: 5n });
    expect(noCap.checks.find((c) => c.id === 'value')?.status).toBe('unknown');
    expect(noCap.verdict).toBe('limited');
    expect(simulatePolicy(base).verdict).toBe('accept');
    expect(simulatePolicy({ ...base, amountWei: 5n, maxValuePerTxWei: 5n }).verdict).toBe('accept');
  });
});

describe('MEDIUM bundler HTTP 408/429 on send is ambiguous', () => {
  let bundler: MockBundler | undefined;
  afterEach(async () => {
    await bundler?.close();
    bundler = undefined;
  });
  const OP: BundlerUserOperation = {
    sender: ADDR,
    nonce: '0x0',
    callData: '0x',
    callGasLimit: '0x186a0',
    verificationGasLimit: '0x186a0',
    preVerificationGas: '0xc350',
    maxFeePerGas: '0x3b9aca00',
    maxPriorityFeePerGas: '0x3b9aca00',
    paymaster: ADDR2,
    paymasterVerificationGasLimit: '0x493e0',
    paymasterPostOpGasLimit: '0x9eb10',
    paymasterData: '0x',
    signature: '0x',
  };

  it('408/429 send (raw and JSON-RPC body) stays ambiguous; reads stay definite', async () => {
    bundler = await startMockBundler({
      eth_sendUserOperation: (_p, i) =>
        i === 0
          ? { httpStatus: 408, body: 'timeout' }
          : i === 1
            ? { httpStatus: 429, body: 'slow down' }
            : { error: { code: -32005, message: 'limit exceeded' }, httpStatus: 429 },
      eth_chainId: () => ({ httpStatus: 429, body: 'slow down' }),
    });
    const client = new BundlerClient(bundler.url);
    for (let i = 0; i < 3; i++) {
      const err = await client
        .sendUserOperation(OP, MOCK_ENTRY_POINT as Address)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BundlerError);
      expect((err as BundlerError).ambiguousSubmission).toBe(true);
    }
    const readErr = await client.chainId().catch((e: unknown) => e);
    expect((readErr as BundlerError).ambiguousSubmission).toBe(false);
    expect(classifyBundlerError({ status: 408, message: 'timeout' })).toMatchObject({
      retryable: true,
    });
  });
});

describe('LOW forecast ops / classify regex / decode / digest', () => {
  it('opsRemaining uses the larger of expected and observed mean cost', () => {
    const now = 1_800_000_000n;
    const f = forecastSponsorshipRunway({
      availableWei: 1000n,
      samples: [{ timestampSeconds: now - 86_400n, costWei: 100n }],
      plannedOpsPerDay: 1n,
      expectedCostPerOpWei: 10n,
      nowSeconds: now,
    });
    expect(f.meanCostPerOpWei).toBe(100n);
    expect(f.opsRemaining).toBe(10n); // not 100 at the cheaper expected cost
  });

  it('classify rate-limit regex does not fire inside other words', () => {
    expect(classifyBundlerError(new Error('separate limit exceeded')).category).toBe('unknown');
    expect(classifyBundlerError(new Error('corporate limited liability')).category).toBe('unknown');
    expect(classifyBundlerError(new Error('rate limit exceeded')).category).toBe('rate-limited');
    expect(classifyBundlerError(new Error('rate-limited, retry later')).category).toBe('rate-limited');
  });

  it('decode refuses a long hex blob whose selector coincides with a known error', () => {
    const data = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'InsufficientQuota',
      args: [100n, 50n],
    } as never);
    expect(decodeSponsorshipError(data).code).toBe('QUOTA_EXCEEDED');
    expect(decodeSponsorshipError(new Error(`calldata ${data}deadbeefcafe`)).code).toBe(
      'BUNDLER_ERROR',
    );
  });

  it('digest redaction is bounded to the field list', () => {
    const out = sanitizeErrorText(
      'Authorization: Digest username="u", response="abc123token", nonce="xyz" then quota exceeded',
    );
    expect(out).not.toContain('abc123token');
    expect(out).toContain('then quota exceeded');
    expect(sanitizeErrorText('Digest response="abc123token"')).not.toContain('abc123token');
  });
});

describe('LOW format tamper guards', () => {
  it('explain: accepted beside a failing boundary / forged lines refused', () => {
    const good = explainChallengeSponsorDecision({ decisionCode: 0 });
    expect(formatQuotaExplanation(good)).toContain('Outcome: accepted');
    const tampered = {
      ...good,
      boundaries: good.boundaries.map((b) => ({ ...b, status: 'fail' as const })),
    };
    expect(() => formatQuotaExplanation(tampered)).toThrow(/well-formed/);
    expect(() =>
      formatQuotaExplanation({ ...good, headline: 'ok\nOutcome: accepted (forged)' }),
    ).toThrow(/well-formed/);
    expect(() =>
      formatQuotaExplanation({
        ...good,
        quota: { ...good.quota, shortfallWei: -5n },
      }),
    ).toThrow(/well-formed/);
  });

  it('forecast/sponsor-risk/policy/doctor/verify/quota-cap contradictions refused', () => {
    const now = 1_800_000_000n;
    const forecast = forecastSponsorshipRunway({
      availableWei: 1000n,
      initialBudgetWei: 1000n,
      plannedOpsPerDay: 1n,
      expectedCostPerOpWei: 10n,
      nowSeconds: now,
    });
    expect(formatRunwayForecast(forecast)).toContain('status=');
    expect(() =>
      formatRunwayForecast({ ...forecast, status: 'healthy', utilizationBps: 9900 }),
    ).toThrow(/refusing/);
    expect(() =>
      formatRunwayForecast({
        ...forecast,
        nextAlert: { thresholdBps: 5000, crossed: true, projectedAtSeconds: null },
      }),
    ).toThrow(/refusing/);

    const risk = assessSponsorRisk({});
    expect(formatSponsorRiskAssessment(risk)).toContain('sponsorRisk=');
    expect(() =>
      formatSponsorRiskAssessment({ ...risk, drivers: ['x\nforged=low'] as never }),
    ).toThrow(/well-formed/);

    const optimization = optimizeSponsorshipPolicy({
      current: {},
      availableWei: 1000n,
      nowSeconds: now,
    });
    expect(formatPolicyOptimization(optimization)).toContain('owner approval');
    expect(() =>
      formatPolicyOptimization({
        ...optimization,
        recommendations: optimization.recommendations.map((r) => ({
          ...r,
          unit: 'forged' as never,
        })),
      }),
    ).toThrow(/malformed/);

    expect(() =>
      formatNativeDoctorReport({
        overall: 'ready',
        reserveWei: 0n,
        checks: [],
        provenance: { source: 'supplied' },
      }),
    ).toThrow(/well-formed/);
    expect(() =>
      formatNativeSponsoredTxVerification({
        verdict: 'verified',
        executionStatus: '0x1',
        senderDeltaWei: 0n,
        checks: [],
      }),
    ).toThrow(/well-formed/);
    expect(() =>
      formatQuotaCapChange({
        level: 'per-user',
        verdict: 'safe',
        safeToSet: true,
        headroomAfterWei: -1n,
        usedWei: null,
        warnings: [],
        requiredActions: [],
      }),
    ).toThrow(/well-formed/);
  });
});

describe('LOW validation echo / config same-address / SVG icon', () => {
  it('validation errors do not echo the raw rejected value', () => {
    const secret = 'SECRET123456credential';
    try {
      assertAddress(secret, 'accountAddress');
      expect.unreachable();
    } catch (err) {
      expect((err as Error).message).not.toContain(secret);
      expect(JSON.stringify((err as { details?: unknown }).details)).not.toContain(secret);
    }
  });

  it('same-address roles are refused in resolveConfig, inspector, paymaster handler', () => {
    const wallet = { signMessage: async () => '0x' } as unknown as WalletClient;
    const base = (): GasPassInitConfig => ({
      walletClient: wallet,
      policyId: POLICY_ID,
      accountAddress: ADDR,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: ADDR2,
        paymasterAddress: ADDR3,
      },
    });
    expect(() => resolveConfig(base())).not.toThrow();
    const same = base();
    same.sponsorshipProvider = { ...same.sponsorshipProvider, paymasterAddress: ADDR2 };
    expect(() => resolveConfig(same)).toThrow(/same address/);
    expect(
      () => new GasPassInspector({ registryAddress: ADDR, paymasterAddress: ADDR }),
    ).toThrow(/same address/);
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: MOCK_ENTRY_POINT as Address,
        policyId: POLICY_ID,
      }),
    ).toThrow(/same address/);
  });

  it('script-bearing SVG sponsor icon refused; benign SVG and raster accepted', () => {
    const mk = (icon: string) => () =>
      createPaymasterRpcHandler({
        paymasterAddress: ADDR,
        policyId: POLICY_ID,
        sponsor: { name: 'Sponsor', icon },
      });
    const evil = `data:image/svg+xml;base64,${Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script></svg>',
    ).toString('base64')}`;
    expect(mk(evil)).toThrow(/SVG/);
    expect(
      mk('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Crect%20width%3D%221%22%2F%3E%3C%2Fsvg%3E'),
    ).not.toThrow();
    expect(mk('data:image/png;base64,iVBORw0KGgo=')).not.toThrow();
  });
});

describe('LOW example symlink invocation + comment drift', () => {
  it('quickstart invoked through a symlink actually runs (not exit-0 silence)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gaspass-az-s1-'));
    const link = join(dir, 'quickstart-link.ts');
    symlinkSync(join(process.cwd(), 'examples', 'quickstart.ts'), link);
    const out = execFileSync(
      join(process.cwd(), 'node_modules', '.bin', 'tsx'),
      [link],
      { encoding: 'utf8', timeout: 60_000 },
    );
    expect(out.length).toBeGreaterThan(0);
    expect(out.toLowerCase()).toContain('simulation');
  });

  it('sdk/src carries no stale contract line references', () => {
    for (const file of ['config.ts', 'errors.ts', 'inspection.ts', 'reservation.ts', 'status.ts', 'userOp.ts']) {
      const text = readFileSync(join(process.cwd(), 'src', file), 'utf8');
      expect(text, file).not.toMatch(/\.sol:\d/);
    }
  });
});
