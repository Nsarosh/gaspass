/**
 * az2-s1-sdk-cli.test.ts — A-Z fix round 2, Sergeant 1 (SDK/CLI).
 *
 * Regression tests for three verified findings:
 * 1. Agent grant signing confusion: assertGrantShape never checked
 *    typedData.types (or exact domain/message key sets), so a
 *    types-tampered signable payload whose wallet digest differs
 *    from grant.digest passed verifyAgentGrantBinding.
 * 2. CLI numeric bounds were inconsistent: only --water-level-*
 *    was uint256-checked at parse time; other wei/gas/nonce flags
 *    above their on-chain bound were accepted by parse*Args and
 *    only failed downstream.
 * 3. forecast/doctor formatters rejected their own producers'
 *    output at derived-figure extremes (runwaySeconds and
 *    reserveWei can legitimately exceed uint256).
 */
import { describe, expect, it } from 'vitest';
import { hashTypedData, type Address, type Hex } from 'viem';
import {
  AGENT_SCOPED_GRANT_TYPES,
  ValidationError,
  buildAgentScopedGrant,
  diagnoseNativeSponsorship,
  forecastSponsorshipRunway,
  formatNativeDoctorReport,
  formatRunwayForecast,
  registerAgentIdentity,
  verifyAgentGrantBinding,
  type AgentScopedGrant,
} from '../src/index.js';
import {
  PreflightUsageError,
  parseDoctorArgs,
  parsePreflightArgs,
  runPreflight,
} from '../examples/preflight-cli.js';

const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_UINT64 = (1n << 64n) - 1n;
const OVER_UINT256 = (2n ** 256n).toString();
const OVER_UINT64 = (2n ** 64n).toString();

const SPONSOR = '0x1111111111111111111111111111111111111111' as Address;
const AGENT = '0x3333333333333333333333333333333333333333' as Address;
const TARGET = '0x4444444444444444444444444444444444444444' as Address;
const PAYMASTER = '0x5555555555555555555555555555555555555555' as Address;
const SCOPED_AUTH = '0x6666666666666666666666666666666666666666' as Address;
const SELECTOR = '0xa444f5e9' as Hex;
const NOW = 1_798_761_600n;
const EXPIRY = NOW + 30n * 86_400n;
const BUDGET = 50_000_000_000_000_000n;

const grant = (): AgentScopedGrant =>
  buildAgentScopedGrant({
    identity: registerAgentIdentity({
      agentId: 'research-agent-1',
      agentAddress: AGENT,
      sponsorAddress: SPONSOR,
      operatorAddress: '0x2222222222222222222222222222222222222222' as Address,
    }),
    policyId: `0x${'ab'.repeat(32)}` as Hex,
    scopedAuthorizationAddress: SCOPED_AUTH,
    paymasterAddress: PAYMASTER,
    target: TARGET,
    selector: SELECTOR,
    maxCostWei: BUDGET,
    nonce: 1n,
    expiry: EXPIRY,
    nowSeconds: NOW,
    envelope: {
      sponsorAddress: SPONSOR,
      allowedTargets: [TARGET],
      allowedSelectors: [SELECTOR],
      maxCumulativeBudgetWei: BUDGET,
      maxSpendPerTxWei: BUDGET,
      dailySpendLimitWei: BUDGET,
      dailyTxLimit: 20n,
      txCountCap: 500n,
      maxExpiry: EXPIRY,
    },
  });

describe('agent grant typedData tamper-check (finding 1)', () => {
  it('canonical grant passes; swapped same-typed fields in types refuse', () => {
    const g = grant();
    expect(verifyAgentGrantBinding(g, {}).mismatches).toEqual([]);
    const fields = AGENT_SCOPED_GRANT_TYPES.ScopedSponsorship;
    const swappedTypes = {
      ScopedSponsorship: [fields[1], fields[0], ...fields.slice(2)],
    };
    // The tampered types really do change what a wallet would sign.
    const tamperedDigest = hashTypedData({
      domain: g.domain,
      types: swappedTypes,
      primaryType: 'ScopedSponsorship',
      message: g.message,
    });
    expect(tamperedDigest).not.toBe(g.digest);
    const tampered = {
      ...g,
      typedData: { ...g.typedData, types: swappedTypes },
    } as unknown as AgentScopedGrant;
    expect(() => verifyAgentGrantBinding(tampered, {})).toThrow(ValidationError);
    expect(() => verifyAgentGrantBinding(tampered, {})).toThrow(/signable payload was altered/);
  });

  it('field-type change, extra type, salted domain, and extra message key refuse', () => {
    const g = grant();
    const fields = AGENT_SCOPED_GRANT_TYPES.ScopedSponsorship;
    const variants: unknown[] = [
      // maxCost retyped as address.
      {
        ...g,
        typedData: {
          ...g.typedData,
          types: {
            ScopedSponsorship: fields.map((f) =>
              f.name === 'maxCost' ? { name: 'maxCost', type: 'address' } : f,
            ),
          },
        },
      },
      // Extra EIP712Domain type entry beside the canonical struct.
      {
        ...g,
        typedData: {
          ...g.typedData,
          types: { ...AGENT_SCOPED_GRANT_TYPES, EIP712Domain: [] },
        },
      },
      // Extra key on a type field.
      {
        ...g,
        typedData: {
          ...g.typedData,
          types: {
            ScopedSponsorship: fields.map((f, i) =>
              i === 0 ? { ...f, extra: 'x' } : f,
            ),
          },
        },
      },
      // Salted domain on both copies, digest recomputed to match
      // the salted domain: only the exact-key check can refuse it.
      (() => {
        const saltedDomain = { ...g.domain, salt: `0x${'00'.repeat(32)}` as Hex };
        return {
          ...g,
          domain: saltedDomain,
          digest: hashTypedData({
            domain: saltedDomain,
            types: AGENT_SCOPED_GRANT_TYPES,
            primaryType: 'ScopedSponsorship',
            message: g.message,
          }),
          typedData: { ...g.typedData, domain: saltedDomain },
        };
      })(),
      // Extra message key on both copies (hash ignores it).
      {
        ...g,
        message: { ...g.message, extra: 1n },
        typedData: { ...g.typedData, message: { ...g.message, extra: 1n } },
      },
    ];
    for (const variant of variants) {
      expect(() =>
        verifyAgentGrantBinding(variant as AgentScopedGrant, {}),
      ).toThrow(ValidationError);
    }
  });

  it('non-string typedData fields refuse with ValidationError, not TypeError', () => {
    const g = grant();
    for (const patch of [
      { sponsor: 123 },
      { policyId: 123 },
      { selector: 123 },
      { paymaster: 123 },
    ]) {
      const tampered = {
        ...g,
        typedData: { ...g.typedData, message: { ...g.message, ...patch } },
      } as unknown as AgentScopedGrant;
      expect(() => verifyAgentGrantBinding(tampered, {})).toThrow(ValidationError);
    }
  });
});

describe('CLI numeric bounds at parse time (finding 2)', () => {
  it('preflight refuses >uint256 gas/fee/quota/max-gas/age, accepts uint256 max', () => {
    const base = ['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02'];
    const over: string[][] = [
      ['--gas-limit', OVER_UINT256, '--fee-gwei', '1', '--quota-pros', '0.02'],
      ['--gas-limit', '150000', '--max-fee-per-gas-wei', OVER_UINT256, '--quota-pros', '0.02'],
      ['--gas-limit', '150000', '--fee-gwei', OVER_UINT256, '--quota-pros', '0.02'],
      ['--gas-limit', '150000', '--fee-gwei', '1', '--quota-wei', OVER_UINT256],
      ['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', OVER_UINT256],
      [...base, '--max-gas-limit', OVER_UINT256],
      [...base, '--snapshot-age-seconds', OVER_UINT256],
    ];
    for (const argv of over) {
      expect(() => parsePreflightArgs(argv)).toThrow(PreflightUsageError);
      expect(() => parsePreflightArgs(argv)).toThrow(/exceeds uint256/);
    }
    const atMax = parsePreflightArgs([
      '--gas-limit', MAX_UINT256.toString(),
      '--max-fee-per-gas-wei', '0',
      '--quota-wei', MAX_UINT256.toString(),
      '--max-gas-limit', MAX_UINT256.toString(),
    ]);
    expect(atMax.gasLimit).toBe(MAX_UINT256);
    expect(atMax.quotaWei).toBe(MAX_UINT256);
  });

  it('preflight refuses a >uint256 reserve product and a pre-epoch snapshot age', () => {
    expect(() =>
      parsePreflightArgs([
        '--gas-limit', '2',
        '--max-fee-per-gas-wei', MAX_UINT256.toString(),
        '--quota-pros', '1',
      ]),
    ).toThrow(/reserve .* exceeds uint256/);
    const options = parsePreflightArgs([
      '--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02',
      '--snapshot-age-seconds', '1800000001',
    ]);
    expect(() => runPreflight(options, 1_800_000_000n)).toThrow(PreflightUsageError);
    expect(() => runPreflight(options, 1_800_000_000n)).toThrow(/--snapshot-age-seconds/);
  });

  it('doctor refuses >uint64 gas/nonce and >uint256 wei, accepts the exact maxima', () => {
    const base = ['--sender', AGENT, '--gas-limit', '150000', '--fee-gwei', '1'];
    const over: string[][] = [
      ['--sender', AGENT, '--gas-limit', OVER_UINT64, '--fee-gwei', '1'],
      ['--sender', AGENT, '--gas-limit', '150000', '--max-fee-per-gas-wei', OVER_UINT256],
      ['--sender', AGENT, '--gas-limit', '150000', '--fee-gwei', OVER_UINT256],
      [...base, '--nonce', OVER_UINT64],
      [...base, '--value-wei', OVER_UINT256],
      [...base, '--priority-fee-gwei', OVER_UINT256],
    ];
    for (const argv of over) {
      expect(() => parseDoctorArgs(argv)).toThrow(PreflightUsageError);
      expect(() => parseDoctorArgs(argv)).toThrow(/exceeds uint(64|256)/);
    }
    // Exact maxima parse; a >uint256 reserve product is NOT a parse
    // error for doctor (diagnosis fails closed on it, see below).
    const atMax = parseDoctorArgs([
      '--sender', AGENT,
      '--gas-limit', MAX_UINT64.toString(),
      '--max-fee-per-gas-wei', MAX_UINT256.toString(),
      '--nonce', MAX_UINT64.toString(),
      '--value-wei', MAX_UINT256.toString(),
    ]);
    expect(atMax.gasLimit).toBe(MAX_UINT64);
    expect(atMax.nonce).toBe(MAX_UINT64);
    expect(atMax.maxFeePerGasWei).toBe(MAX_UINT256);
  });
});

describe('forecast/doctor render their own output (finding 3)', () => {
  it('forecast format accepts a >uint256 runway, refuses beyond the derived bound', () => {
    const f = forecastSponsorshipRunway({
      availableWei: MAX_UINT256,
      plannedOpsPerDay: 1n,
      expectedCostPerOpWei: 1n,
      nowSeconds: 1_700_000_000n,
    });
    expect(f.runwaySeconds).toBe(MAX_UINT256 * 86_400n);
    expect(f.runwaySeconds! > MAX_UINT256).toBe(true);
    expect(formatRunwayForecast(f)).toContain(`runway=${MAX_UINT256.toString()}.00 days`);
    expect(() =>
      formatRunwayForecast({ ...f, runwaySeconds: MAX_UINT256 * 86_400n + 1n }),
    ).toThrow(ValidationError);
    expect(() =>
      formatRunwayForecast({ ...f, opsRemaining: MAX_UINT256 + 1n }),
    ).toThrow(ValidationError);
  });

  it('doctor format accepts a >uint256 reserve, refuses beyond the derived bound', () => {
    const report = diagnoseNativeSponsorship({
      gasLimit: 2n,
      maxFeePerGasWei: MAX_UINT256,
    });
    expect(report.reserveWei).toBe(2n * MAX_UINT256);
    expect(report.reserveWei > MAX_UINT256).toBe(true);
    expect(formatNativeDoctorReport(report)).toContain(
      `reserve=${(2n * MAX_UINT256).toString()} wei`,
    );
    expect(() =>
      formatNativeDoctorReport({
        ...report,
        reserveWei: MAX_UINT64 * MAX_UINT256 + 1n,
      }),
    ).toThrow(ValidationError);
  });
});
