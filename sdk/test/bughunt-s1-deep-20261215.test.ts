/**
 * bughunt-s1-deep-20261215.test.ts — Sergeant 1 deep bug-hunt round
 * (2026-12-15) regression tests. Each test pins a bug proven by
 * probe against main 004eb4f before the fix.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address, Hex, WalletClient } from 'viem';
import { getUserOperationHash } from 'viem/account-abstraction';
import {
  BundlerClient,
  GasPass,
  buildUnsignedUserOp,
  buildAgentScopedGrant,
  buildPolicyFromTemplate,
  decodeSponsorshipError,
  encodePaymasterAndData,
  explainGasPassRejection,
  packUserOperation,
  pharosAtlanticChain,
  reconcileReceipt,
  registerAgentIdentity,
  resolveConfig,
  sanitizeErrorText,
  simulatePolicy,
  verifyNativeSponsoredTx,
  type BundlerUserOperation,
  type GasPassInitConfig,
  type NativeSponsoredTxEvidence,
} from '../src/index.js';
import { ENTRYPOINT_V07_ADDRESS } from '../src/config.js';
import {
  buildPaymasterServiceCapability,
  createPaymasterRpcHandler,
} from '../src/paymasterRpc.js';
import { signUnsignedUserOp, type UnsignedUserOperation } from '../src/userOp.js';
import type { ResolvedGasPassConfig } from '../src/config.js';

const A = '0x1111111111111111111111111111111111111111' as Address;
const B = '0x2222222222222222222222222222222222222222' as Address;
const POLICY = `0x${'ab'.repeat(32)}` as Hex;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('secret redaction (space labels, passphrase, digest, PEM, prefixed)', () => {
  it('redacts space-separated compound labels and prose passwords', () => {
    for (const text of [
      'secret key: hunter2hunter2',
      'api key: abc123token',
      'signing key: abc123tokenxyz',
      'bearer token: abc123token',
      'mnemonic phrase: alpha bravo charlie delta',
      'password is correcthorsebatterystaple',
      'passphrase: correcthorsebatterystaple',
      'secretkey=abc123token',
      'auth: abc123token',
      'session id: abc123token',
      'credential: abc123token',
    ]) {
      const out = sanitizeErrorText(text);
      expect(out, text).not.toContain('hunter2');
      expect(out, text).not.toContain('abc123token');
      expect(out, text).not.toContain('correcthorse');
      expect(out, text).not.toContain('alpha bravo');
    }
  });

  it('redacts Digest response and PEM body and prefixed keys', () => {
    const digest = sanitizeErrorText(
      'Authorization: Digest username="u", response="abc123token", nonce="xyz"',
    );
    expect(digest).not.toContain('abc123token');
    const pem = sanitizeErrorText(
      '-----BEGIN PRIVATE KEY-----\nabc123tokenbody\n-----END PRIVATE KEY-----',
    );
    expect(pem).not.toContain('abc123tokenbody');
    expect(sanitizeErrorText(`key ghp_${'a'.repeat(30)} end`)).not.toContain('ghp_');
    expect(sanitizeErrorText(`key sk-proj-${'a'.repeat(30)} end`)).not.toContain('sk-proj');
  });

  it('explain plain-record message is sanitized everywhere', () => {
    const r = explainGasPassRejection({
      error: { code: 'QUOTA_EXCEEDED', message: 'api key: abc123token password is hunter2' },
    } as never);
    expect(JSON.stringify(r, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)))
      .not.toContain('abc123token');
    expect(r.raw.reason).not.toContain('hunter2');
  });

  it('decodeSponsorshipError never throws on a throwing getter', () => {
    const hostile = {};
    Object.defineProperty(hostile, 'message', {
      get() {
        throw new Error('getter boom');
      },
    });
    expect(() => decodeSponsorshipError(hostile)).not.toThrow();
    expect(decodeSponsorshipError(hostile).code).toBe('UNKNOWN_ERROR');
  });
});

describe('native verify false-verified class', () => {
  const base: NativeSponsoredTxEvidence = {
    txType: '0x53',
    txSponsor: B,
    expectedSponsor: B,
    status: '0x0',
    valueWei: 500n,
    senderBalanceBeforeWei: 10_000n,
    senderBalanceAfterWei: 9_500n,
    reserveWei: 150_000n,
    gasLimit: 150_000n,
    maxFeePerGasWei: 1n,
    willPayApproved: true,
  };

  it('reverted value-carrying tx: sender-paid gas is not added back', () => {
    const r = verifyNativeSponsoredTx(base);
    expect(r.verdict).toBe('mismatch');
    expect(r.senderDeltaWei).toBe(-500n);
  });

  it('reverted tx with unchanged balance verifies (value never moved)', () => {
    const r = verifyNativeSponsoredTx({ ...base, senderBalanceAfterWei: 10_000n });
    expect(r.verdict).toBe('verified');
    expect(r.senderDeltaWei).toBe(0n);
  });

  it('missing status with value is inconclusive, not verified', () => {
    const { status: _s, ...noStatus } = base;
    const r = verifyNativeSponsoredTx({ ...noStatus, senderBalanceAfterWei: 9_500n });
    expect(r.verdict).toBe('inconclusive');
    expect(r.senderDeltaWei).toBeNull();
  });

  it('gasLimit above uint64 cannot verify', () => {
    const r = verifyNativeSponsoredTx({
      ...base,
      status: '0x1',
      valueWei: 0n,
      senderBalanceAfterWei: 10_000n,
      gasLimit: 1n << 64n,
      reserveWei: 1n << 64n,
    });
    expect(r.verdict).toBe('mismatch');
  });
});

describe('paymaster RPC handler mutation / echo / id', () => {
  const request = (overrides: Record<string, unknown> = {}): unknown => ({
    jsonrpc: '2.0',
    id: 7,
    method: 'pm_getPaymasterStubData',
    params: [
      { sender: A, nonce: '0x0', callData: '0xdeadbeef' },
      ENTRYPOINT_V07_ADDRESS,
      `0x${(688689).toString(16)}`,
      {},
    ],
    ...overrides,
  });

  it('authorize hook is snapshotted at creation', async () => {
    let calls = 0;
    const config = {
      paymasterAddress: B,
      policyId: POLICY,
      nowSeconds: () => 1_800_000_000n,
      authorize: async () => {
        calls += 1;
        return false;
      },
    };
    const handler = createPaymasterRpcHandler(config);
    config.authorize = async () => true;
    const res = await handler(request());
    expect('error' in res).toBe(true);
    expect(calls).toBe(1);
  });

  it('unknown method echo is bounded and sanitized; NaN id becomes null', async () => {
    const handler = createPaymasterRpcHandler({
      paymasterAddress: B,
      policyId: POLICY,
      nowSeconds: () => 1_800_000_000n,
    });
    const res = await handler(
      request({ id: Number.NaN, method: `api key: abc123token ${'x'.repeat(5000)}` }),
    );
    expect(res.id).toBeNull();
    if (!('error' in res)) throw new Error('expected error');
    expect(res.error.message.length).toBeLessThan(300);
    expect(res.error.message).not.toContain('abc123token');
  });

  it('capability context is deep-copied', () => {
    const ctx: Record<string, unknown> = { policyId: POLICY, nested: { tier: 'free' } };
    const cap = buildPaymasterServiceCapability('https://sponsor.example.com/rpc', ctx);
    (ctx.nested as { tier: string }).tier = 'admin';
    expect(
      (cap.paymasterService.context.nested as { tier: string }).tier,
    ).toBe('free');
  });
});

describe('bounds: entitlementTokenId, zero selector, wrong-chain RPC', () => {
  it('entitlementTokenId above uint256 is refused', () => {
    expect(() =>
      buildPolicyFromTemplate('conservative', {
        sponsor: A,
        paymaster: B,
        allowedTargets: [A],
        allowedSelectors: ['0xa444f5e9'],
        entitlementTokenId: 1n << 256n,
      }),
    ).toThrow(/uint256/);
  });

  it('zero selector cannot simulate to accept', () => {
    expect(() =>
      simulatePolicy({
        wallet: A,
        snapshot: {
          kind: 'gaspass-policy',
          maxGasLimit: 2_000_000n,
          quotaRemainingWei: 10n ** 18n,
          capturedAt: 1_800_000_000n,
          source: 'manual',
          allowedTargets: [B],
          allowedSelectors: ['0x00000000'],
          authorized: true,
          policyStatus: 'ACTIVE',
          policyExpiry: 0n,
        },
        gasLimit: 150_000n,
        maxFeePerGas: 1_000_000_000n,
        target: B,
        selector: '0x00000000',
        nowSeconds: 1_800_000_000n,
      } as never),
    ).toThrow(/zero selector/);
  });

  it('non-Atlantic chainId without rpcUrl is refused, not Atlantic-defaulted', () => {
    const wallet = {
      account: { address: A },
      signMessage: async () => `0x${'cd'.repeat(65)}`,
    } as unknown as WalletClient;
    const cfg: GasPassInitConfig = {
      walletClient: wallet,
      policyId: POLICY,
      accountAddress: A,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: '0x3333333333333333333333333333333333333333' as Address,
        paymasterAddress: B,
        chainId: 1,
      },
    };
    expect(() => resolveConfig(cfg)).toThrow(/rpcUrl is required/);
  });
});

describe('bundler ambiguous submission', () => {
  const op = { sender: A } as unknown as BundlerUserOperation;

  it('malformed send result is ambiguous, never a definite rejection', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const { id } = JSON.parse(init.body) as { id: number };
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: 'not-a-hash' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const client = new BundlerClient('http://127.0.0.1:3000');
    await expect(client.sendUserOperation(op, ENTRYPOINT_V07_ADDRESS)).rejects.toMatchObject({
      ambiguousSubmission: true,
    });
  });

  it('unserializable params fail definite before anything is sent', async () => {
    let fetched = false;
    vi.stubGlobal('fetch', async () => {
      fetched = true;
      throw new Error('must not fetch');
    });
    const circular: Record<string, unknown> = { sender: A };
    circular.self = circular;
    const client = new BundlerClient('http://127.0.0.1:3000');
    await expect(
      client.sendUserOperation(circular as unknown as BundlerUserOperation, ENTRYPOINT_V07_ADDRESS),
    ).rejects.toMatchObject({ ambiguousSubmission: false });
    expect(fetched).toBe(false);
  });
});

describe('reconcile summary scope honesty', () => {
  it('skipped evidence is not claimed to agree', () => {
    const tx = `0x${'11'.repeat(32)}`;
    const r = reconcileReceipt({
      submission: { kind: 'directTransaction', transactionHash: tx, outcome: 'accepted' },
      chainReceipt: { transactionHash: tx, status: 'success' },
      options: { requirements: { logs: false, accounting: false, settlement: false } },
    } as never);
    expect(r.verdict).toBe('reconciled');
    expect(r.summary).toContain('skipped');
    expect(r.summary).not.toContain('agree exactly');
  });
});

describe('agent grant freeze', () => {
  it('grant/message/typedData are frozen after build', () => {
    const identity = registerAgentIdentity({
      agentId: 'research-agent-1',
      agentAddress: '0x3333333333333333333333333333333333333333' as Address,
      sponsorAddress: A,
      operatorAddress: B,
    });
    const grant = buildAgentScopedGrant({
      identity,
      policyId: POLICY,
      scopedAuthorizationAddress: '0x6666666666666666666666666666666666666666' as Address,
      paymasterAddress: '0x5555555555555555555555555555555555555555' as Address,
      target: '0x4444444444444444444444444444444444444444' as Address,
      selector: '0xa444f5e9' as Hex,
      maxCostWei: 1_000n,
      nonce: 1n,
      expiry: 1_900_000_000n,
      nowSeconds: 1_800_000_000n,
    });
    expect(Object.isFrozen(grant)).toBe(true);
    expect(Object.isFrozen(grant.message)).toBe(true);
    expect(Object.isFrozen(grant.typedData)).toBe(true);
    expect(Object.isFrozen(grant.domain)).toBe(true);
    expect(Object.isFrozen(grant.registration)).toBe(true);
  });
});

describe('pack/encode impossible-op bounds', () => {
  const bundlerOp: BundlerUserOperation = {
    sender: A,
    nonce: '0x0',
    callData: '0xb61d27f6',
    callGasLimit: '0x186a0',
    verificationGasLimit: '0x186a0',
    preVerificationGas: '0xc350',
    maxFeePerGas: '0x3b9aca00',
    maxPriorityFeePerGas: '0x3b9aca00',
    paymaster: B,
    paymasterVerificationGasLimit: '0x493e0',
    paymasterPostOpGasLimit: '0x9e7a0',
    paymasterData: `0x${'ab'.repeat(32)}${'00'.repeat(32)}` as Hex,
    signature: `0x${'cd'.repeat(65)}` as Hex,
  };

  it('priority above max fee and zero gas refuse to pack', () => {
    expect(() =>
      packUserOperation({ ...bundlerOp, maxPriorityFeePerGas: '0x77359400' }),
    ).toThrow(/maxPriorityFeePerGas/);
    expect(() => packUserOperation({ ...bundlerOp, callGasLimit: '0x0' })).toThrow(
      /callGasLimit/,
    );
    expect(() => packUserOperation({ ...bundlerOp, signature: '0x' })).toThrow(/signature/);
  });

  it('encodePaymasterAndData stays a generic encoder (floors enforced at build)', () => {
    expect(encodePaymasterAndData(B, 300_000n, 650_000n, POLICY, 1_900_000_000n)).toHaveLength(
      2 + 116 * 2,
    );
  });
});

describe('sign mutation snapshot + frozen chain', () => {
  it('mutating op during signing does not rewrite the signed op', async () => {
    const op: UnsignedUserOperation = {
      sender: A,
      nonce: 0n,
      callData: '0xb61d27f6',
      callGasLimit: 100_000n,
      verificationGasLimit: 100_000n,
      preVerificationGas: 50_000n,
      maxFeePerGas: 1_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
      paymaster: B,
      paymasterVerificationGasLimit: 300_000n,
      paymasterPostOpGasLimit: 650_000n,
      paymasterData: `0x${'ab'.repeat(32)}${'00'.repeat(32)}` as Hex,
      signature: '0x',
    };
    const hash = getUserOperationHash({
      chainId: 688689,
      entryPointAddress: ENTRYPOINT_V07_ADDRESS,
      entryPointVersion: '0.7',
      userOperation: { ...op },
    });
    const cfg = {
      chainId: 688689,
      entryPointAddress: ENTRYPOINT_V07_ADDRESS,
      signUserOp: async () => {
        op.callGasLimit = 999_999n;
        return `0x${'cd'.repeat(65)}` as Hex;
      },
    } as unknown as ResolvedGasPassConfig;
    const wallet = { account: { address: A } } as unknown as WalletClient;
    const signed = await signUnsignedUserOp(cfg, wallet, op, hash);
    expect(BigInt(signed.userOp.callGasLimit)).toBe(100_000n);
  });

  it('pharosAtlanticChain is frozen', () => {
    expect(Object.isFrozen(pharosAtlanticChain)).toBe(true);
    expect(Object.isFrozen(pharosAtlanticChain.rpcUrls.default.http)).toBe(true);
  });
});

describe('eth_getCode non-hex answers (bug-hunt 2026-12-16 10:30)', () => {
  it('GasPass.init verifyOnChain rejects non-hex code as no code', async () => {
    const publicClient = {
      getChainId: async () => 688689,
      readContract: async () => 0n,
      request: async () => '0xZZ',
    };
    await expect(
      GasPass.init({
        walletClient: { account: { address: A }, signMessage: async () => '0x' } as never,
        policyId: POLICY,
        accountAddress: A,
        sponsorshipProvider: {
          bundlerUrl: 'http://127.0.0.1:3000',
          registryAddress: '0x3333333333333333333333333333333333333333' as Address,
          paymasterAddress: B,
        },
        publicClient: publicClient as never,
      }),
    ).rejects.toThrow(/holds no code/);
  });

  it('buildUnsignedUserOp refuses to decide initCode from non-hex code', async () => {
    const cfg = resolveConfig({
      walletClient: { account: { address: A }, signMessage: async () => '0x' } as never,
      policyId: POLICY,
      accountAddress: A,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: '0x3333333333333333333333333333333333333333' as Address,
        paymasterAddress: B,
        chainId: 31337,
      },
      publicClient: { getChainId: async () => 31337, readContract: async () => 0n } as never,
      initCode: `0x${'33'.repeat(20)}deadbeef` as Hex,
    });
    const publicClient = {
      readContract: async () => 0n,
      estimateFeesPerGas: async () => ({
        maxFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 1_000_000_000n,
      }),
      getBlock: async () => ({ timestamp: 1_800_000_000n }),
      request: async () => '0xZZ',
    };
    await expect(
      buildUnsignedUserOp(
        cfg,
        publicClient as never,
        { account: { address: A } } as never,
        { to: B, data: '0x12345678' as Hex },
      ),
    ).rejects.toThrow(/malformed hex/);
  });
});
