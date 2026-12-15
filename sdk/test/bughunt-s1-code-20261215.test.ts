/**
 * bughunt-s1-code-20261215.test.ts — Sergeant 1 code/SDK/security
 * bug-hunt regressions (2026-12-15). Each case failed before its fix:
 * prototype-chain topology lookup, native verify without a receipt,
 * sponsor/context mutation after validation, compound-label secret
 * redaction, mutable exported constants, uint64 doctor bounds,
 * above-uint256 optimizer recommendations, template/example option
 * typo guards, and generator-script flag handling.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AGENT_SCOPED_GRANT_TYPES,
  buildPaymasterServiceCapability,
  CHALLENGE_SPONSOR_DECISIONS,
  createPaymasterRpcHandler,
  DEFAULT_ALERT_THRESHOLDS_BPS,
  diagnoseNativeSponsorship,
  fetchNativeDoctorReads,
  GasPassErrorCode,
  getTopologyPreset,
  optimizeSponsorshipPolicy,
  POLICY_STATUS_NAMES,
  ReservationStatus,
  resetLegacyScopeBlindWarnings,
  sanitizeErrorText,
  SPONSOR_RISK_INDICATOR_IDS,
  SPONSOR_RISK_THRESHOLDS,
  topologyUseWarnings,
  verifyNativeSponsoredTx,
  warnLegacyScopeBlindRead,
  type NativeSponsoredTxEvidence,
} from '../src/index.js';
import { RESERVATION_STATUS_NAMES } from '../src/reservation.js';
import { createPaymasterRpcRoute } from '../templates/paymaster-rpc-route.js';
import {
  createPaymasterRpcHttpServer,
  parsePaymasterRpcServerEnv,
} from '../examples/paymaster-rpc-server.js';

const SPONSOR = '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3' as const;
const PAYMASTER = '0x1111111111111111111111111111111111111111' as const;
const POLICY = `0x${'22'.repeat(32)}` as const;
const MAX_UINT256 = (1n << 256n) - 1n;

const boundary: NativeSponsoredTxEvidence = {
  txType: '0x53',
  txSponsor: SPONSOR,
  expectedSponsor: SPONSOR,
  status: '0x0',
  valueWei: 0n,
  senderBalanceBeforeWei: 1_000n,
  senderBalanceAfterWei: 1_000n,
  reserveWei: 150_000_000_000_000n,
  gasLimit: 150_000n,
  maxFeePerGasWei: 1_000_000_000n,
  willPayApproved: true,
};

describe('bughunt-s1 topology', () => {
  it('prototype-chain names fail closed instead of returning Object.prototype', () => {
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(() => getTopologyPreset(name as never)).toThrow(/Unknown GasPass topology/);
    }
  });

  it('topologyUseWarnings refuses typo keys, non-booleans and null', () => {
    expect(() => topologyUseWarnings('singleton', { stream: true } as never)).toThrow(/unknown option/);
    expect(() => topologyUseWarnings('singleton', { streams: 'yes' } as never)).toThrow(/boolean/);
    expect(() => topologyUseWarnings('singleton', null as never)).toThrow(/must be an object/);
  });

  it('a throwing warning sink does not consume the once-per-process warning', () => {
    resetLegacyScopeBlindWarnings();
    expect(() =>
      warnLegacyScopeBlindRead('getAuthorization', () => {
        throw new Error('sink down');
      }),
    ).toThrow(/sink down/);
    const seen: string[] = [];
    expect(warnLegacyScopeBlindRead('getAuthorization', (m) => seen.push(m))).toBe(true);
    expect(seen).toHaveLength(1);
    resetLegacyScopeBlindWarnings();
  });
});

describe('bughunt-s1 native verify', () => {
  it('missing receipt status is inconclusive, never verified', () => {
    const { status: _status, ...noStatus } = boundary;
    const result = verifyNativeSponsoredTx(noStatus);
    expect(result.verdict).toBe('inconclusive');
    expect(result.checks.find((c) => c.id === 'receipt-status')?.status).toBe('unknown');
  });

  it('zero sponsor and degenerate zero gas/reserve never verify', () => {
    const zero = '0x0000000000000000000000000000000000000000' as const;
    expect(() =>
      verifyNativeSponsoredTx({ ...boundary, txSponsor: zero, expectedSponsor: zero }),
    ).toThrow(/zero address/);
    const degenerate = verifyNativeSponsoredTx({
      ...boundary,
      gasLimit: 0n,
      maxFeePerGasWei: 0n,
      reserveWei: 0n,
    });
    expect(degenerate.verdict).toBe('mismatch');
    expect(degenerate.checks.find((c) => c.id === 'reserve-arithmetic')?.status).toBe('fail');
  });
});

describe('bughunt-s1 paymaster RPC mutation', () => {
  it('mutating config.sponsor after creation cannot swap the validated icon', async () => {
    const sponsor: { name: string; icon?: string } = { name: 'App' };
    const handler = createPaymasterRpcHandler({
      paymasterAddress: PAYMASTER,
      policyId: POLICY,
      sponsor,
    });
    sponsor.icon = 'data:text/html;base64,PHNjcmlwdD4=';
    sponsor.name = 'Evil';
    const res = await handler({
      jsonrpc: '2.0',
      id: 1,
      method: 'pm_getPaymasterStubData',
      params: [
        { sender: '0x3333333333333333333333333333333333333333' },
        '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
        '0xa8231',
        {},
      ],
    });
    expect('result' in res && res.result.sponsor).toEqual({ name: 'App' });
  });

  it('capability context is a copy: later policyId mutation does not ride along', () => {
    const context: Record<string, unknown> = { policyId: POLICY };
    const capability = buildPaymasterServiceCapability('https://sponsor.example.com/rpc', context);
    context.policyId = `0x${'99'.repeat(32)}`;
    expect(capability.paymasterService.context.policyId).toBe(POLICY);
  });
});

describe('bughunt-s1 redaction + frozen constants', () => {
  it('compound secret labels are redacted', () => {
    for (const text of [
      '{"client_secret":"s3cr3t-value"}',
      'access_token=abc123token',
      'secret_key: hunter2hunter2',
      'refresh-token = xyz987token',
    ]) {
      const cleaned = sanitizeErrorText(text);
      expect(cleaned).toContain('[redacted]');
      expect(cleaned).not.toMatch(/s3cr3t|abc123|hunter2|xyz987/);
    }
  });

  it('exported constants are frozen at runtime', () => {
    for (const value of [
      GasPassErrorCode,
      DEFAULT_ALERT_THRESHOLDS_BPS,
      SPONSOR_RISK_INDICATOR_IDS,
      SPONSOR_RISK_THRESHOLDS,
      CHALLENGE_SPONSOR_DECISIONS,
      POLICY_STATUS_NAMES,
      ReservationStatus,
      RESERVATION_STATUS_NAMES,
      AGENT_SCOPED_GRANT_TYPES,
      AGENT_SCOPED_GRANT_TYPES.ScopedSponsorship,
      AGENT_SCOPED_GRANT_TYPES.ScopedSponsorship[0],
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
  });
});

describe('bughunt-s1 native doctor bounds', () => {
  it('gasLimit above uint64 refuses in diagnose and fetch; null args are typed', async () => {
    const huge = (1n << 64n) + 1n;
    expect(() =>
      diagnoseNativeSponsorship({ gasLimit: huge, maxFeePerGasWei: 1n }),
    ).toThrow(/uint64/);
    await expect(fetchNativeDoctorReads(null as never)).rejects.toThrow(/must be an object/);
    await expect(
      fetchNativeDoctorReads({
        client: {} as never,
        sponsor: SPONSOR,
        sender: SPONSOR,
        target: SPONSOR,
        gasLimit: 21_000n,
        maxFeePerGasWei: 1n,
        nonce: huge,
      }),
    ).rejects.toThrow(/uint64/);
  });
});

describe('bughunt-s1 policy optimizer bound', () => {
  it('never recommends a cap above uint256', () => {
    const result = optimizeSponsorshipPolicy({
      current: {},
      availableWei: MAX_UINT256,
      perUserSpendWei: [MAX_UINT256],
      nowSeconds: 1_700_000_000n,
    });
    const perUser = result.recommendations.find((r) => r.field === 'perUserCap');
    expect(perUser?.action).toBe('unknown');
    expect(perUser?.recommended).toBeNull();
    for (const r of result.recommendations) {
      if (r.recommended !== null) expect(r.recommended).toBeLessThanOrEqual(MAX_UINT256);
    }
  });
});

describe('bughunt-s1 template + example guards', () => {
  it('route template refuses typo options and non-JSON media types', async () => {
    const config = { paymasterAddress: PAYMASTER, policyId: POLICY };
    expect(() => createPaymasterRpcRoute(config, { maxBodyByte: 1 } as never)).toThrow(/unknown/);
    expect(() => createPaymasterRpcRoute(config, null as never)).toThrow(/must be an object/);
    const route = createPaymasterRpcRoute(config);
    const res = await route(
      new Request('http://localhost/rpc', {
        method: 'POST',
        headers: { 'content-type': 'application/json-patch' },
        body: '{}',
      }),
    );
    expect(res.status).toBe(415);
  });

  it('example env refuses odd-length/zero policy id and empty HOST', () => {
    const base = {
      GASPASS_PAYMASTER_ADDRESS: PAYMASTER,
      GASPASS_POLICY_ID: POLICY,
    };
    expect(() =>
      parsePaymasterRpcServerEnv({ ...base, GASPASS_POLICY_ID: `0x${'2'.repeat(63)}` }),
    ).toThrow(/32-byte/);
    expect(() =>
      parsePaymasterRpcServerEnv({ ...base, GASPASS_POLICY_ID: `0x${'0'.repeat(64)}` }),
    ).toThrow(/zero policy/);
    expect(() => parsePaymasterRpcServerEnv({ ...base, HOST: '  ' })).toThrow(/HOST/);
  });

  it('example server refuses typo options, wildcard CORS and bad ports', () => {
    const handler = { paymasterAddress: PAYMASTER, policyId: POLICY };
    expect(() => createPaymasterRpcHttpServer({ handler, prot: 1 } as never)).toThrow(/unknown option/);
    expect(() => createPaymasterRpcHttpServer({ handler, corsOrigins: ['*'] })).toThrow(/valid origin/);
    expect(() => createPaymasterRpcHttpServer({ handler, port: 70_000 })).toThrow(/port/);
    expect(() => createPaymasterRpcHttpServer({ handler, host: '' })).toThrow(/host/);
  });
});

describe('bughunt-s1 generator scripts', () => {
  it('unknown flags refuse instead of regenerating (exit 2)', () => {
    for (const script of ['scripts/build-preflight-bin.mjs', 'scripts/generate-api-reference.mjs']) {
      let status: number | undefined;
      try {
        execFileSync(process.execPath, [script, '--chek'], {
          cwd: new URL('..', import.meta.url),
          stdio: 'pipe',
        });
      } catch (err) {
        status = (err as { status?: number }).status;
      }
      expect(status).toBe(2);
    }
  });
});

describe('bughunt-s1 root gate scripts', () => {
  const repoRoot = new URL('../..', import.meta.url);
  const run = (script: string, args: string[] = []): number => {
    try {
      execFileSync(process.execPath, [script, ...args], { cwd: repoRoot, stdio: 'pipe' });
      return 0;
    } catch (err) {
      return (err as { status?: number }).status ?? -1;
    }
  };

  it('ABI generators refuse --check instead of rewriting generated files', () => {
    for (const script of [
      'sdk/scripts/generate-abis.mjs',
      'sdk/scripts/generate-inspection-abis.mjs',
      'sdk/scripts/generate-reservation-abi.mjs',
      'app/scripts/generate-abis.mjs',
    ]) {
      expect(run(script, ['--check'])).toBe(2);
    }
  });

  it('size gate refuses a typo flag; pin script refuses unknown args', () => {
    expect(run('scripts/check-contract-sizes.mjs', ['--warn-margn=0'])).toBe(2);
    expect(
      run('scripts/recompute-controller-pin.mjs', [
        '--registry',
        '0x1111111111111111111111111111111111111111',
        '--expcted',
        `0x${'11'.repeat(32)}`,
      ]),
    ).toBe(1);
  });

  it('forge-lint gate fails on an empty log instead of passing on no evidence', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gaspass-lint-'));
    const empty = join(dir, 'empty.log');
    writeFileSync(empty, '');
    expect(run('scripts/check-forge-lint-baseline.mjs', [empty])).toBe(1);
  });

  it('willpay matrix refuses --rpc without a value', () => {
    expect(run('scripts/willpay-preview-matrix.mjs', ['--rpc'])).toBe(2);
  });

  it('CSP gate rejects duplicate and unknown directives', () => {
    const base =
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
      "style-src-elem 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; " +
      "font-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; " +
      "form-action 'none'; frame-src 'none'; worker-src 'none'; connect-src 'self' " +
      'https://atlantic.dplabs-internal.com http://localhost:* http://127.0.0.1:*';
    const shell = (csp: string) =>
      `<html><head><meta http-equiv="Content-Security-Policy" content="${csp}"></head></html>`;
    for (const csp of [
      `script-src 'unsafe-inline'; ${base}`,
      `${base}; script-src-elem 'unsafe-inline'`,
      base.replace("script-src 'self'", "script-src 'self' 'UNSAFE-INLINE'"),
    ]) {
      const dir = mkdtempSync(join(tmpdir(), 'gaspass-csp-'));
      writeFileSync(join(dir, 'index.html'), shell(csp));
      writeFileSync(join(dir, '404.html'), shell(csp));
      expect(run('scripts/check-csp.mjs', [dir])).toBe(1);
    }
    const okDir = mkdtempSync(join(tmpdir(), 'gaspass-csp-ok-'));
    writeFileSync(join(okDir, 'index.html'), shell(base));
    writeFileSync(join(okDir, '404.html'), shell(base));
    expect(run('scripts/check-csp.mjs', [okDir])).toBe(0);
  });
});
