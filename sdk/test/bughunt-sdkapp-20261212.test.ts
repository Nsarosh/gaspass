/**
 * bughunt-sdkapp-20261212.test.ts — Sergeant 2 bug hunt (sdk/app).
 * Each case reproduced failing before its fix:
 *  1. signUnsignedUserOp signed ANY hash (signer prompted before the
 *     hash was even validated, and never bound to the op) — a caller
 *     could get a signature over a hash that is not this op's.
 *  2. BundlerClient accepted a garbage URL and typo'd options;
 *     assertIdentity accepted a zero/typo'd EntryPoint expectation.
 *  3. Bundler/provider error text echoed credential-bearing URLs,
 *     Authorization values and JSON-shaped secrets into error
 *     messages (logs).
 *  4. encodePaymasterData took a string validUntil and UTF-8-encoded
 *     it into the word; decodePaymasterData accepted zero policyId.
 *  5. ERC-7677 handler answered isFinal:true with an already-expired
 *     (or absurdly far) validUntil when the injected clock was wrong.
 *  6. Bundler receipt/by-hash parsing accepted zero sender/EntryPoint,
 *     above-uint256 quantities, actualGasUsed above the including
 *     transaction's gasUsed, and partial inclusion evidence.
 *  7. An HTTP 5xx carrying a JSON-RPC error on eth_sendUserOperation
 *     was a DEFINITE rejection (reservation marked failed) although a
 *     proxy/server failure cannot prove the op was refused.
 *  8. executeSponsoredCall trusted a receipt whose sender/EntryPoint/
 *     nonce/cost contradicted the submitted op.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address, Hex, PublicClient, WalletClient } from 'viem';
import { getUserOperationHash } from 'viem/account-abstraction';
import {
  BundlerClient,
  createPaymasterRpcHandler,
  decodeBundlerError,
  decodePaymasterData,
  decodeSponsorshipError,
  encodePaymasterData,
  resolveConfig,
  signUnsignedUserOp,
  type BundlerUserOperation,
} from '../src/index.js';
import { executeSponsoredCall, type UnsignedUserOperation } from '../src/userOp.js';

const ACCOUNT = '0x1111111111111111111111111111111111111111' as Address;
const OTHER = '0x2222222222222222222222222222222222222222' as Address;
const PAYMASTER = '0x5555555555555555555555555555555555555555' as Address;
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032' as Address;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const HASH = `0x${'cd'.repeat(32)}` as Hex;

afterEach(() => vi.unstubAllGlobals());

function stubFetch(status: number, body: unknown): void {
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const req = JSON.parse(init.body) as { id: number };
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => null },
      body: undefined,
      json: async () => ({ jsonrpc: '2.0', id: req.id, ...(body as object) }),
    };
  });
}

const OP: BundlerUserOperation = {
  sender: ACCOUNT,
  nonce: '0x0',
  callData: '0x12345678',
  callGasLimit: '0x186a0',
  verificationGasLimit: '0x186a0',
  preVerificationGas: '0xc350',
  maxFeePerGas: '0x1',
  maxPriorityFeePerGas: '0x1',
  paymaster: PAYMASTER,
  paymasterVerificationGasLimit: '0x493e0',
  paymasterPostOpGasLimit: '0x9eb10',
  paymasterData: encodePaymasterData(POLICY_ID, 9_999_999_999n),
  signature: `0x${'11'.repeat(65)}`,
};

function receiptResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    userOpHash: HASH,
    entryPoint: EP,
    sender: ACCOUNT,
    nonce: '0x0',
    actualGasCost: '0x1234',
    actualGasUsed: '0x100',
    success: true,
    logs: [],
    receipt: {
      transactionHash: `0x${'ef'.repeat(32)}`,
      blockNumber: '0x10',
      status: '0x1',
      gasUsed: '0x200',
    },
    ...overrides,
  };
}

describe('1. signUnsignedUserOp binds the signature to this op', () => {
  const unsigned: UnsignedUserOperation = {
    sender: ACCOUNT,
    nonce: 0n,
    callData: '0x12345678',
    callGasLimit: 100_000n,
    verificationGasLimit: 100_000n,
    preVerificationGas: 50_000n,
    maxFeePerGas: 1n,
    maxPriorityFeePerGas: 1n,
    paymaster: PAYMASTER,
    paymasterVerificationGasLimit: 300_000n,
    paymasterPostOpGasLimit: 650_000n,
    paymasterData: encodePaymasterData(POLICY_ID, 9_999_999_999n),
    signature: `0x${'00'.repeat(65)}`,
  };

  function harness() {
    let signerCalls = 0;
    const cfg = {
      chainId: 688689,
      entryPointAddress: EP,
      signUserOp: async () => {
        signerCalls += 1;
        return `0x${'11'.repeat(65)}` as Hex;
      },
    } as never;
    const wallet = { account: { address: ACCOUNT } } as unknown as WalletClient;
    return { cfg, wallet, calls: () => signerCalls };
  }

  it('refuses a hash that is not this op hash, before prompting the signer', async () => {
    const { cfg, wallet, calls } = harness();
    await expect(
      signUnsignedUserOp(cfg, wallet, { ...unsigned }, `0x${'ff'.repeat(32)}` as Hex),
    ).rejects.toThrow(/does not match/);
    expect(calls()).toBe(0);
  });

  it('refuses a malformed hash before prompting the signer', async () => {
    const { cfg, wallet, calls } = harness();
    await expect(
      signUnsignedUserOp(cfg, wallet, { ...unsigned }, '0x1234' as Hex),
    ).rejects.toThrow();
    expect(calls()).toBe(0);
  });

  it('signs when the hash is the op hash', async () => {
    const { cfg, wallet, calls } = harness();
    const hash = getUserOperationHash({
      chainId: 688689,
      entryPointAddress: EP,
      entryPointVersion: '0.7',
      userOperation: unsigned,
    });
    const out = await signUnsignedUserOp(cfg, wallet, { ...unsigned }, hash);
    expect(out.userOpHash).toBe(hash);
    expect(calls()).toBe(1);
  });
});

describe('2. BundlerClient config validation', () => {
  it('rejects a non-URL / non-http bundler URL at construction', () => {
    expect(() => new BundlerClient('not a url')).toThrow(/valid URL/);
    expect(() => new BundlerClient('ftp://bundler.example')).toThrow(/http/);
    expect(() => new BundlerClient('')).toThrow();
  });

  it('rejects typo options instead of silently using defaults', () => {
    expect(
      () => new BundlerClient('https://bundler.example', { requestTimeoutMss: 5 } as never),
    ).toThrow(/unknown option/);
    // daily1214 S1: above 2^31-1 ms the AbortSignal timer overflows
    // to 1 ms in Node, so a huge timeout would fire immediately
    // (and every send would report ambiguous) — refuse it instead.
    expect(
      () => new BundlerClient('https://bundler.example', { requestTimeoutMs: 2_147_483_648 }),
    ).toThrow(/no greater than 2147483647/);
    expect(
      () => new BundlerClient('https://bundler.example', { requestTimeoutMs: 2_147_483_647 }),
    ).not.toThrow();
  });

  it('assertIdentity rejects a zero EntryPoint and typo keys before any request', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const client = new BundlerClient('https://bundler.example');
    await expect(
      client.assertIdentity({
        chainId: 688689,
        entryPoint: '0x0000000000000000000000000000000000000000' as Address,
      }),
    ).rejects.toThrow(/zero address/);
    await expect(
      client.assertIdentity({ chainId: 688689, entryPoint: EP, chainID: 1 } as never),
    ).rejects.toThrow(/unknown option/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('waitForUserOperationReceipt rejects typo poll options', async () => {
    const client = new BundlerClient('https://bundler.example');
    await expect(
      client.waitForUserOperationReceipt(HASH, 1000, 10, { maxPollMss: 50 } as never),
    ).rejects.toThrow(/unknown option/);
  });
});

describe('3. error text never echoes credentials', () => {
  const secretText =
    'upstream https://user:pass@rpc.example/v2/SECRETKEY?apiKey=ABC123 failed; ' +
    'Authorization: Basic dXNlcjpwYXNz; Bearer: tok-123; {"apiKey":"sk-live-123"}';

  it('decodeBundlerError redacts URL credentials, auth values and JSON secrets', () => {
    const err = decodeBundlerError({ code: -32500, message: secretText }, 'eth_sendUserOperation');
    for (const secret of ['pass@', 'SECRETKEY', 'ABC123', 'dXNlcjpwYXNz', 'tok-123', 'sk-live-123']) {
      expect(err.message).not.toContain(secret);
    }
    expect(err.message).toContain('rpc.example');
  });

  it('decodeSponsorshipError redacts the same shapes', () => {
    const err = decodeSponsorshipError(new Error(secretText));
    for (const secret of ['pass@', 'SECRETKEY', 'ABC123', 'dXNlcjpwYXNz', 'tok-123', 'sk-live-123']) {
      expect(err.message).not.toContain(secret);
    }
  });
});

describe('4. paymasterData encode/decode strictness', () => {
  it('encodePaymasterData rejects a non-bigint validUntil (was UTF-8-encoded)', () => {
    expect(() => encodePaymasterData(POLICY_ID, '123' as never)).toThrow(/bigint/);
    expect(() => encodePaymasterData(POLICY_ID, 123 as never)).toThrow(/bigint/);
  });

  it('decodePaymasterData rejects the zero policyId encode refuses to produce', () => {
    expect(() => decodePaymasterData(`0x${'00'.repeat(64)}` as Hex)).toThrow(/zero/);
  });
});

describe('5. ERC-7677 handler clock sanity', () => {
  const request = {
    jsonrpc: '2.0',
    id: 1,
    method: 'pm_getPaymasterStubData',
    params: [{ sender: ACCOUNT }, EP, '0xa8231'],
  };

  it.each([
    ['zero clock', 0n],
    ['past clock', 1_000_000_000n],
    ['absurd future clock', 9_999_999_999n],
  ])('refuses isFinal with a %s instead of an expired/absurd anchor', async (_n, now) => {
    const handler = createPaymasterRpcHandler({
      paymasterAddress: PAYMASTER,
      policyId: POLICY_ID,
      nowSeconds: () => now,
    });
    const res = await handler(request);
    expect('error' in res && res.error.code).toBe(-32603);
  });

  it('rejects typo keys inside sponsor', () => {
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY_ID,
        sponsor: { name: 'Sponsor', icn: 'data:image/png;base64,xx' } as never,
      }),
    ).toThrow(/unknown/);
  });
});

describe('6. bundler receipt / by-hash contradictions', () => {
  const client = () => new BundlerClient('https://bundler.example');

  it.each([
    ['zero sender', { sender: '0x0000000000000000000000000000000000000000' }],
    ['zero entryPoint', { entryPoint: '0x0000000000000000000000000000000000000000' }],
    ['nonce above uint256', { nonce: `0x1${'0'.repeat(64)}` }],
    ['actualGasCost above uint256', { actualGasCost: `0x1${'0'.repeat(64)}` }],
    ['actualGasUsed above uint256', { actualGasUsed: `0x1${'0'.repeat(64)}` }],
  ])('receipt rejects %s', async (_n, overrides) => {
    stubFetch(200, { result: receiptResult(overrides) });
    await expect(client().getUserOperationReceipt(HASH)).rejects.toThrow(/malformed|contradict|uint256|zero/i);
  });

  it('receipt accepts actualGasUsed above including tx gasUsed (preVerificationGas is accounted, not executed)', async () => {
    // Regression pin (2026-12-13): a real EntryPoint receipt reports
    // event actualGasUsed above the bundle tx gasUsed whenever
    // preVerificationGas is material; refusing it broke execute()
    // against any honest bundler. See bundler-execute-proof.test.ts.
    stubFetch(200, { result: receiptResult({ actualGasUsed: '0x9999' }) });
    const receipt = await client().getUserOperationReceipt(HASH);
    expect(receipt?.actualGasUsed).toBe(0x9999n);
    expect(receipt?.actualGasUsed as bigint).toBeGreaterThan(receipt?.receipt.gasUsed as bigint);
  });

  it('by-hash rejects partial inclusion evidence and zero sender', async () => {
    const base = {
      userOperation: {
        sender: ACCOUNT,
        nonce: '0x0',
        callData: '0x12345678',
        callGasLimit: '0x1',
        verificationGasLimit: '0x1',
        preVerificationGas: '0x1',
        maxFeePerGas: '0x1',
        maxPriorityFeePerGas: '0x1',
        signature: '0x11',
      },
      entryPoint: EP,
      blockNumber: '0x10',
      blockHash: null,
      transactionHash: null,
    };
    stubFetch(200, { result: base });
    await expect(client().getUserOperationByHash(HASH)).rejects.toThrow(/partial|contradict/i);
    stubFetch(200, {
      result: {
        ...base,
        blockNumber: null,
        userOperation: { ...base.userOperation, sender: '0x0000000000000000000000000000000000000000' },
      },
    });
    await expect(client().getUserOperationByHash(HASH)).rejects.toThrow(/zero/i);
  });
});

describe('7. HTTP 5xx on send is ambiguous, 4xx is definite', () => {
  it('5xx + JSON-RPC error keeps ambiguousSubmission', async () => {
    stubFetch(502, { error: { code: -32603, message: 'bad gateway' } });
    const client = new BundlerClient('https://bundler.example');
    const err = await client.sendUserOperation(OP, EP).catch((e: unknown) => e);
    expect((err as { ambiguousSubmission?: boolean }).ambiguousSubmission).toBe(true);
  });

  it('4xx + JSON-RPC error stays a definite rejection', async () => {
    stubFetch(400, { error: { code: -32500, message: 'invalid op' } });
    const client = new BundlerClient('https://bundler.example');
    const err = await client.sendUserOperation(OP, EP).catch((e: unknown) => e);
    expect((err as { ambiguousSubmission?: boolean }).ambiguousSubmission).toBe(false);
  });
});

describe('8. executeSponsoredCall receipt identity', () => {
  function harness(receiptOverrides: Record<string, unknown>) {
    const wallet = {
      account: { address: ACCOUNT },
      signMessage: async () => `0x${'11'.repeat(65)}`,
    } as unknown as WalletClient;
    const cfg = resolveConfig({
      walletClient: wallet,
      policyId: POLICY_ID,
      accountAddress: ACCOUNT,
      sponsorshipProvider: {
        bundlerUrl: 'https://bundler.example',
        registryAddress: OTHER,
        paymasterAddress: PAYMASTER,
      },
      gasLimits: { callGasLimit: 100_000n, verificationGasLimit: 100_000n, preVerificationGas: 50_000n },
      paymasterVerificationGasLimit: 300_000n,
      paymasterPostOpGasLimit: 650_000n,
      verifyContracts: false,
    });
    const publicClient = {
      readContract: async ({ functionName }: { functionName: string }) =>
        functionName === 'getNonce' ? 0n : { maxGasPerTx: 10_000_000n, maxSpendPerTx: 0n },
      estimateFeesPerGas: async () => ({ maxFeePerGas: 1n, maxPriorityFeePerGas: 1n }),
      getBlock: async () => ({ timestamp: BigInt(Math.floor(Date.now() / 1000)) }),
    } as unknown as PublicClient;
    let submittedHash: Hex = HASH;
    const bundler = {
      assertIdentity: async () => undefined,
      sendUserOperation: async (op: BundlerUserOperation) => {
        submittedHash = getUserOperationHash({
          chainId: cfg.chainId,
          entryPointAddress: cfg.entryPointAddress,
          entryPointVersion: '0.7',
          userOperation: {
            sender: op.sender,
            nonce: BigInt(op.nonce),
            callData: op.callData,
            callGasLimit: BigInt(op.callGasLimit),
            verificationGasLimit: BigInt(op.verificationGasLimit),
            preVerificationGas: BigInt(op.preVerificationGas),
            maxFeePerGas: BigInt(op.maxFeePerGas),
            maxPriorityFeePerGas: BigInt(op.maxPriorityFeePerGas),
            paymaster: op.paymaster,
            paymasterVerificationGasLimit: BigInt(op.paymasterVerificationGasLimit),
            paymasterPostOpGasLimit: BigInt(op.paymasterPostOpGasLimit),
            paymasterData: op.paymasterData,
            signature: op.signature,
          },
        });
        return submittedHash;
      },
      waitForUserOperationReceipt: async () => ({
        userOpHash: submittedHash,
        entryPoint: cfg.entryPointAddress,
        sender: ACCOUNT,
        nonce: 0n,
        actualGasCost: 100n,
        actualGasUsed: 100n,
        success: true,
        logs: [],
        receipt: {
          transactionHash: `0x${'ef'.repeat(32)}` as Hex,
          blockNumber: 16n,
          status: 'success' as const,
          gasUsed: 1_000_000n,
        },
        ...receiptOverrides,
      }),
    } as unknown as BundlerClient;
    return { cfg, publicClient, wallet, bundler };
  }

  const call = { to: OTHER, data: '0x12345678' as Hex };

  it('accepts a receipt that matches the submitted op', async () => {
    const { cfg, publicClient, wallet, bundler } = harness({});
    const out = await executeSponsoredCall(cfg, publicClient, wallet, bundler, call);
    expect(out.receipt.success).toBe(true);
  });

  it.each([
    ['sender', { sender: OTHER }],
    ['entryPoint', { entryPoint: OTHER }],
    ['nonce', { nonce: 9n }],
    // worst case = (100k+100k+50k+300k+650k) * 1 wei = 1_200_000
    ['actualGasCost above worst case', { actualGasCost: 1_200_001n }],
  ])('refuses a receipt contradicting the op (%s)', async (_n, overrides) => {
    const { cfg, publicClient, wallet, bundler } = harness(overrides);
    await expect(executeSponsoredCall(cfg, publicClient, wallet, bundler, call)).rejects.toThrow(
      /contradict|does not match|above/i,
    );
  });
});
