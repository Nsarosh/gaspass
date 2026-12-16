/**
 * s2-sdk-hunt-integrity.test.ts — NEW integrity bugs found in the
 * S2a SDK hunt (each reproduced failing before its fix):
 *  1. Odd-length hex: viem `size()` rounds up, so a 63-hex-char
 *     "bytes32" / 7-hex-char "selector" passed validation and was
 *     silently nibble-padded/shifted by encoders into a DIFFERENT
 *     policy/selector than the caller wrote.
 *  2. Credential leakage: ERC-7677 paymaster URL accepted query /
 *     fragment credentials (handed to the wallet), and the main
 *     client's chain-verify errors echoed the raw RPC URL.
 *  3. Typo guards missing on activation templates, agent args, and
 *     GasPass.activate/execute options (a typo'd expiry silently
 *     became "never expires").
 *  4. Forged agent identity: identityDigest/agentId were never
 *     re-validated, so a tampered identity chained into grants/audit.
 *  5. Receipt contradiction: bundler success over a reverted inner receipt.
 *  6. Template allowlists returned by reference (mutate-after-validate).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address, Hex } from 'viem';
import {
  BundlerClient,
  GasPass,
  GasPassInspector,
  buildAgentScopedGrant,
  buildPaymasterServiceCapability,
  buildPolicyFromTemplate,
  encodePaymasterData,
  getSponsoredCallsStatus,
  registerAgentIdentity,
  resolveConfig,
  simulatePolicy,
} from '../src/index.js';
import { assertBytes32 } from '../src/validation.js';

const ADDR = '0x1111111111111111111111111111111111111111' as Address;
const ADDR2 = '0x2222222222222222222222222222222222222222' as Address;
const AGENT = '0x3333333333333333333333333333333333333333' as Address;
const TARGET = '0x4444444444444444444444444444444444444444' as Address;
const PAYMASTER = '0x5555555555555555555555555555555555555555' as Address;
const SCOPED_AUTH = '0x6666666666666666666666666666666666666666' as Address;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const SELECTOR = '0xa444f5e9' as Hex;
const NOW = 1_798_761_600n;

afterEach(() => vi.unstubAllGlobals());

describe('1. odd-length hex is not a byte string', () => {
  it('assertBytes32 rejects 63/65 hex chars (size() rounds up)', () => {
    expect(() => assertBytes32(`0x${'a'.repeat(63)}`, 'policyId')).toThrow(/32-byte/);
    expect(() => assertBytes32(`0x${'a'.repeat(65)}`, 'policyId')).toThrow(/32-byte/);
  });

  it('encodePaymasterData rejects a 63-hex policyId instead of shifting validUntil', () => {
    expect(() => encodePaymasterData(`0x${'a'.repeat(63)}` as Hex, NOW)).toThrow();
  });

  it('simulatePolicy rejects a 7-hex selector and odd allowlist selector', () => {
    const base = {
      wallet: ADDR,
      target: TARGET,
      gasLimit: 100_000n,
      maxFeePerGas: 1n,
      nowSeconds: NOW,
      snapshot: {
        maxGasLimit: 300_000n,
        quotaRemainingWei: 1_000_000n,
        capturedAt: NOW,
        source: 'manual' as const,
      },
    };
    expect(() => simulatePolicy({ ...base, selector: '0xa444f5e' as Hex })).toThrow(/selector/);
    expect(() =>
      simulatePolicy({
        ...base,
        selector: SELECTOR,
        snapshot: { ...base.snapshot, allowedSelectors: ['0xa444f5e' as Hex] },
      }),
    ).toThrow(/selector/);
  });

  it('resolveConfig rejects odd-length initCode', () => {
    expect(() =>
      resolveConfig({
        walletClient: { signMessage: async () => '0x' } as never,
        policyId: POLICY_ID,
        accountAddress: ADDR,
        sponsorshipProvider: {
          bundlerUrl: 'http://127.0.0.1:3000',
          registryAddress: ADDR2,
          paymasterAddress: PAYMASTER,
        },
        // 20-byte factory + 1 nibble: not a byte string.
        initCode: `0x${'11'.repeat(20)}a` as Hex,
      }),
    ).toThrow(/initCode/);
  });

  it('resolveConfig: null never silently defaults (bug-hunt 2026-12-16)', () => {
    const base = {
      walletClient: { signMessage: async () => '0x' } as never,
      policyId: POLICY_ID,
      accountAddress: ADDR,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: ADDR2,
        paymasterAddress: PAYMASTER,
      },
    };
    // chainId: null used to fall through ?? to Atlantic (688689).
    expect(() => resolveConfig({
      ...base,
      sponsorshipProvider: { ...base.sponsorshipProvider, chainId: null as never },
    })).toThrow(/chainId/);
    expect(() => resolveConfig({ ...base, validityWindowSeconds: null as never }))
      .toThrow(/validityWindowSeconds/);
    expect(() => resolveConfig({ ...base, bundlerRequestTimeoutMs: null as never }))
      .toThrow(/bundlerRequestTimeoutMs/);
    expect(() => resolveConfig({
      ...base,
      sponsorshipProvider: { ...base.sponsorshipProvider, rpcFallbackUrls: null as never },
    })).toThrow(/rpcFallbackUrls/);
    // Undefined still defaults, unchanged.
    expect(resolveConfig(base).chainId).toBe(688689);
  });

  it('wallet status: success whose only receipt hash is 63-hex is not success', async () => {
    const provider = {
      request: async () => ({
        status: 200,
        receipts: [{ transactionHash: `0x${'a'.repeat(63)}`, status: '0x1' }],
      }),
    };
    await expect(getSponsoredCallsStatus(provider, 'batch-1')).rejects.toThrow(/hash/);
  });

  it('verifyDeployment: eth_getCode "0x1" (odd hex) is not code', async () => {
    const client = {
      getChainId: async () => 688689,
      request: async () => '0x1',
    };
    const inspector = new GasPassInspector(
      { registryAddress: ADDR },
      client as never,
    );
    await expect(inspector.verifyDeployment()).rejects.toThrow(/eth_getCode/);
  });
});

describe('2. credential leakage', () => {
  it('paymasterService URL rejects query/fragment credentials handed to the wallet', () => {
    expect(() =>
      buildPaymasterServiceCapability('https://pm.example.com/rpc?apiKey=SECRET'),
    ).toThrow(/credential/);
    expect(() =>
      buildPaymasterServiceCapability('https://pm.example.com/rpc#SECRET'),
    ).toThrow(/credential/);
    expect(buildPaymasterServiceCapability('https://pm.example.com/rpc').paymasterService.url)
      .toBe('https://pm.example.com/rpc');
  });

  it('GasPass.init chain-verify errors never echo the raw RPC URL', async () => {
    const secretUrl = 'https://user:SECRET@rpc.example.com/v2/SECRET?apiKey=SECRET';
    const init = GasPass.init({
      walletClient: { signMessage: async () => '0x' } as never,
      policyId: POLICY_ID,
      accountAddress: ADDR,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: ADDR2,
        paymasterAddress: PAYMASTER,
        rpcUrl: secretUrl,
      },
      publicClient: {
        readContract: async () => 0n,
        getChainId: async () => 1,
      } as never,
    });
    await expect(init).rejects.toThrow(/chain ID 1/);
    await init.catch((err: Error) => {
      expect(err.message).not.toContain('SECRET');
    });
  });
});

describe('3. typo guards', () => {
  it('buildPolicyFromTemplate rejects typo keys in bindings and overrides', () => {
    const bindings = {
      sponsor: ADDR,
      paymaster: PAYMASTER,
      allowedTargets: [TARGET],
      allowedSelectors: [SELECTOR],
    };
    expect(() =>
      buildPolicyFromTemplate('conservative', {
        ...bindings,
        overrides: { maxSpendPerTxx: 1n } as never,
      }),
    ).toThrow(/unknown/);
    expect(() =>
      buildPolicyFromTemplate('conservative', {
        ...bindings,
        entitlementTokenIdd: 5n,
      } as never),
    ).toThrow(/unknown/);
  });

  it('buildAgentScopedGrant rejects a typo that drops the envelope check', () => {
    const identity = registerAgentIdentity({
      agentId: 'agent-1',
      agentAddress: AGENT,
      sponsorAddress: ADDR,
    });
    expect(() =>
      buildAgentScopedGrant({
        identity,
        policyId: POLICY_ID,
        scopedAuthorizationAddress: SCOPED_AUTH,
        paymasterAddress: PAYMASTER,
        target: TARGET,
        selector: SELECTOR,
        maxCostWei: 1000n,
        nonce: 1n,
        expiry: NOW + 86_400n,
        nowSeconds: NOW,
        envelopee: { sponsorAddress: ADDR },
      } as never),
    ).toThrow(/unknown/);
  });

  it('GasPass.activate rejects a typo expiry instead of authorizing forever', async () => {
    let writes = 0;
    const client = await GasPass.init({
      walletClient: {
        signMessage: async () => '0x',
        account: { address: ADDR },
        writeContract: async () => {
          writes += 1;
          return `0x${'22'.repeat(32)}`;
        },
      } as never,
      policyId: POLICY_ID,
      accountAddress: AGENT,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: ADDR2,
        paymasterAddress: PAYMASTER,
      },
      verifyContracts: false,
    });
    await expect(
      client.activate({ expiryy: NOW + 86_400n } as never),
    ).rejects.toThrow(/unknown/);
    expect(writes).toBe(0);
    await expect(
      client.execute(
        { to: TARGET, data: SELECTOR },
        { reserv: false } as never,
      ),
    ).rejects.toThrow(/unknown/);
  });
});

describe('4. forged agent identity', () => {
  it('buildAgentScopedGrant refuses an identity whose digest was tampered', () => {
    const identity = registerAgentIdentity({
      agentId: 'agent-1',
      agentAddress: AGENT,
      sponsorAddress: ADDR,
    });
    const forged = { ...identity, identityDigest: `0x${'ff'.repeat(32)}` as Hex };
    expect(() =>
      buildAgentScopedGrant({
        identity: forged,
        policyId: POLICY_ID,
        scopedAuthorizationAddress: SCOPED_AUTH,
        paymasterAddress: PAYMASTER,
        target: TARGET,
        selector: SELECTOR,
        maxCostWei: 1000n,
        nonce: 1n,
        expiry: NOW + 86_400n,
        nowSeconds: NOW,
      }),
    ).toThrow(/identityDigest/);
    const renamed = { ...identity, agentId: 'someone-else' };
    expect(() =>
      buildAgentScopedGrant({
        identity: renamed,
        policyId: POLICY_ID,
        scopedAuthorizationAddress: SCOPED_AUTH,
        paymasterAddress: PAYMASTER,
        target: TARGET,
        selector: SELECTOR,
        maxCostWei: 1000n,
        nonce: 1n,
        expiry: NOW + 86_400n,
        nowSeconds: NOW,
      }),
    ).toThrow(/identityDigest/);
  });
});

describe('5. receipt contradictions', () => {
  it('bundler receipt success:true over a reverted inner receipt throws', async () => {
    const hash = `0x${'11'.repeat(32)}` as Hex;
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const req = JSON.parse(init.body) as { id: number };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            userOpHash: hash,
            entryPoint: ADDR,
            sender: AGENT,
            nonce: '0x1',
            actualGasCost: '0x10',
            actualGasUsed: '0x10',
            success: true,
            logs: [],
            receipt: {
              transactionHash: `0x${'22'.repeat(32)}`,
              blockNumber: '0x2',
              status: '0x0',
              gasUsed: '0x10',
            },
          },
        }),
      };
    });
    await expect(
      new BundlerClient('http://127.0.0.1:3000').getUserOperationReceipt(hash),
    ).rejects.toThrow(/contradict/);
  });

});

describe('6. template allowlist aliasing', () => {
  it('mutating caller arrays after build does not rewrite the policy input', () => {
    const targets: Address[] = [TARGET];
    const selectors: Hex[] = [SELECTOR];
    const input = buildPolicyFromTemplate('conservative', {
      sponsor: ADDR,
      paymaster: PAYMASTER,
      allowedTargets: targets,
      allowedSelectors: selectors,
    });
    targets.push(ADDR2);
    selectors.push('0xdeadbeef' as Hex);
    expect(input.allowedTargets).toEqual([TARGET]);
    expect(input.allowedSelectors).toEqual([SELECTOR]);
  });
});
