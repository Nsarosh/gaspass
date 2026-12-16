/**
 * az-audit-s2-integrity.test.ts — A-Z audit (S2) regression tests.
 *
 * Findings covered:
 * 1. GasPass.init config (resolveConfig) was the one config surface
 *    without the typo guard every sibling surface has (inspector,
 *    ERC-7677 handler, simulate/forecast/optimizer/risk inputs):
 *    a misspelled optional key (`verifyContract`, `chainid`,
 *    `gasLimits.callGaslimit`, `reservation.enable`) was silently
 *    dropped and the default used instead.
 * 2. assertExecuteCall silently dropped unknown keys: `{ valu: 5n }`
 *    executed with value 0 instead of failing on the typo.
 * 3. assertHttpUrl echoed the raw URL — including embedded
 *    credentials / apiKey query — into the error message and details
 *    (which end up in logs), unlike redactUrlForDisplay used
 *    everywhere else.
 */
import { describe, expect, it } from 'vitest';
import type { Address, Hex, WalletClient } from 'viem';
import { resolveConfig, type GasPassInitConfig } from '../src/config.js';
import { ConfigurationError, ValidationError } from '../src/errors.js';
import { assertExecuteCall, assertHttpUrl } from '../src/validation.js';

const ADDR = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' as Address;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const wallet = {
  account: { address: ADDR },
  signMessage: async () => `0x${'cd'.repeat(65)}`,
} as unknown as WalletClient;

function baseConfig(): GasPassInitConfig {
  return {
    walletClient: wallet,
    policyId: POLICY_ID,
    accountAddress: ADDR,
    sponsorshipProvider: {
      bundlerUrl: 'http://127.0.0.1:3000',
      // Distinct role addresses (A-Z S1 same-address guard).
      registryAddress: '0x1111111111111111111111111111111111111111' as Address,
      paymasterAddress: '0x2222222222222222222222222222222222222222' as Address,
    },
  };
}

describe('resolveConfig typo guard (A-Z S2)', () => {
  it('accepts the documented config shape', () => {
    expect(() => resolveConfig(baseConfig())).not.toThrow();
    // daily1214 S1: bundlerRequestTimeoutMs above the platform-timer
    // bound (2^31-1 ms) would overflow to a 1 ms abort — refused at
    // config resolution, mirroring BundlerClient; the bound itself ok.
    expect(() =>
      resolveConfig({ ...baseConfig(), bundlerRequestTimeoutMs: 2_147_483_648 }),
    ).toThrow(/bundlerRequestTimeoutMs must be a positive integer \(ms\) no greater than 2147483647/);
    expect(() =>
      resolveConfig({ ...baseConfig(), bundlerRequestTimeoutMs: 2_147_483_647 }),
    ).not.toThrow();
    // Same bound for the receipt timeout/poll pair: uncapped, the
    // poll deadline is effectively infinite and the outcome-UNKNOWN
    // UserOpTimeoutError never surfaces; the bound itself ok.
    expect(() =>
      resolveConfig({ ...baseConfig(), userOpReceiptTimeoutMs: 2_147_483_648 }),
    ).toThrow(/userOpReceiptTimeoutMs must be a positive integer \(ms\) no greater than 2147483647/);
    expect(() =>
      resolveConfig({ ...baseConfig(), userOpReceiptPollMs: 2_147_483_648 }),
    ).toThrow(/userOpReceiptPollMs must be a positive integer \(ms\) no greater than 2147483647/);
    expect(() =>
      resolveConfig({
        ...baseConfig(),
        userOpReceiptTimeoutMs: 2_147_483_647,
        userOpReceiptPollMs: 2_147_483_647,
      }),
    ).not.toThrow();
  });
  it('rejects an unknown top-level key instead of silently using defaults', () => {
    const cfg = { ...baseConfig(), verifyContract: false } as unknown as GasPassInitConfig;
    expect(() => resolveConfig(cfg)).toThrow(ConfigurationError);
    expect(() => resolveConfig(cfg)).toThrow(/verifyContract/);
  });
  it('rejects an unknown sponsorshipProvider key (chainid typo must not default to Atlantic)', () => {
    const cfg = baseConfig();
    (cfg.sponsorshipProvider as unknown as Record<string, unknown>).chainid = 1672;
    expect(() => resolveConfig(cfg)).toThrow(/chainid/);
  });
  it('rejects unknown gasLimits / reservation keys', () => {
    const a = { ...baseConfig(), gasLimits: { callGaslimit: 200_000n } } as unknown as GasPassInitConfig;
    expect(() => resolveConfig(a)).toThrow(/callGaslimit/);
    const b = { ...baseConfig(), reservation: { enable: false } } as unknown as GasPassInitConfig;
    expect(() => resolveConfig(b)).toThrow(/enable/);
  });
  it('missing registry/paymaster error does not claim contracts are undeployed', () => {
    const cfg = baseConfig();
    delete (cfg.sponsorshipProvider as unknown as Record<string, unknown>).registryAddress;
    expect(() => resolveConfig(cfg)).toThrow(/registryAddress is required/);
    expect(() => resolveConfig(cfg)).not.toThrow(/not deployed yet/);
  });
});

describe('assertExecuteCall typo guard (A-Z S2)', () => {
  it('rejects a misspelled value key instead of executing with 0', () => {
    expect(() =>
      assertExecuteCall({ to: ADDR, data: '0x12345678', valu: 5n } as unknown),
    ).toThrow(ValidationError);
    expect(() =>
      assertExecuteCall({ to: ADDR, data: '0x12345678', valu: 5n } as unknown),
    ).toThrow(/valu/);
  });
  it('still accepts { to, data, value? }', () => {
    expect(assertExecuteCall({ to: ADDR, data: '0x12345678' }).value).toBe(0n);
    expect(assertExecuteCall({ to: ADDR, data: '0x12345678', value: 5n }).value).toBe(5n);
  });
});

describe('assertHttpUrl credential redaction (A-Z S2)', () => {
  it('never echoes embedded credentials or apiKey query in message/details', () => {
    let caught: unknown;
    try {
      assertHttpUrl('ftp://user:s3cr3tpass@bundler.example.com/rpc?apiKey=AKIA-SECRET', 'bundlerUrl');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    const text = `${(caught as Error).message} ${JSON.stringify((caught as ValidationError).details ?? {})}`;
    expect(text).not.toContain('s3cr3tpass');
    expect(text).not.toContain('AKIA-SECRET');
    expect(text).toContain('bundlerUrl');
  });
  it('invalid URL error does not echo the raw value', () => {
    expect(() => assertHttpUrl('not a url with secret-token', 'rpcUrl')).toThrow(ValidationError);
    try {
      assertHttpUrl('not a url with secret-token', 'rpcUrl');
    } catch (err) {
      expect((err as Error).message).not.toContain('secret-token');
    }
  });
});
