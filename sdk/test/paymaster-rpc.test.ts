/**
 * paymaster-rpc.test.ts — 10H R3 S3: ERC-7677 paymaster web-service
 * handler. Pure/local: fixed injected clock, no socket, no chain.
 * Proves the wire shape wallets expect and the pinning boundary
 * (chain / EntryPoint / policy), not live wallet interoperability.
 */
import { describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';
import { ENTRYPOINT_V07_ADDRESS } from '../src/config.js';
import { ConfigurationError } from '../src/errors.js';
import {
  buildPaymasterServiceCapability,
  createPaymasterRpcHandler,
  type PaymasterRpcResponse,
} from '../src/paymasterRpc.js';
import { decodePaymasterData } from '../src/userOp.js';

const PAYMASTER = '0x2222222222222222222222222222222222222222' as Address;
const POLICY = `0x${'ab'.repeat(32)}` as Hex;
const OTHER_POLICY = `0x${'cd'.repeat(32)}` as Hex;
const NOW = 1_800_000_000n;

const handler = () =>
  createPaymasterRpcHandler({
    paymasterAddress: PAYMASTER,
    policyId: POLICY,
    nowSeconds: () => NOW,
  });

const request = (method: string, overrides: Record<string, unknown> = {}): unknown => ({
  jsonrpc: '2.0',
  id: 7,
  method,
  params: [
    {
      sender: '0x1111111111111111111111111111111111111111',
      nonce: '0x0',
      callData: '0xdeadbeef',
      callGasLimit: '0x186a0',
      verificationGasLimit: '0x186a0',
      preVerificationGas: '0xc350',
      maxFeePerGas: '0x3b9aca00',
      maxPriorityFeePerGas: '0x3b9aca00',
    },
    ENTRYPOINT_V07_ADDRESS,
    `0x${(688689).toString(16)}`,
    {},
  ],
  ...overrides,
});

const resultOf = (res: PaymasterRpcResponse) => {
  if (!('result' in res)) throw new Error(`expected result, got ${JSON.stringify(res)}`);
  return res.result;
};
const errorOf = (res: PaymasterRpcResponse) => {
  if (!('error' in res)) throw new Error(`expected error, got ${JSON.stringify(res)}`);
  return res.error;
};

describe('ERC-7677 paymaster RPC handler', () => {
  it('stub data is final (no signature in paymasterData) and decodes to the pinned policy', async () => {
    const res = await handler()(request('pm_getPaymasterStubData'));
    expect(res.id).toBe(7);
    const result = resultOf(res);
    expect(result.isFinal).toBe(true);
    expect(result.paymaster).toBe(PAYMASTER);
    expect(BigInt(result.paymasterVerificationGasLimit)).toBe(300_000n);
    expect(BigInt(result.paymasterPostOpGasLimit)).toBe(650_000n);
    const decoded = decodePaymasterData(result.paymasterData);
    expect(decoded.policyId.toLowerCase()).toBe(POLICY);
    expect(decoded.validUntil).toBe(NOW + 900n);
  });

  it('pm_getPaymasterData returns the same fields without isFinal', async () => {
    const stub = resultOf(await handler()(request('pm_getPaymasterStubData')));
    const final = resultOf(await handler()(request('pm_getPaymasterData')));
    expect(final.isFinal).toBeUndefined();
    expect(final.paymasterData).toBe(stub.paymasterData);
  });

  it('refuses wrong chain and wrong EntryPoint with -32602', async () => {
    const h = handler();
    const wrongChain = request('pm_getPaymasterStubData') as { params: unknown[] };
    wrongChain.params[2] = '0x688'; // Pacific mainnet 1672
    expect(errorOf(await h(wrongChain)).code).toBe(-32602);
    const wrongEp = request('pm_getPaymasterStubData') as { params: unknown[] };
    wrongEp.params[1] = '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789'; // v0.6 EntryPoint
    expect(errorOf(await h(wrongEp)).message).toMatch(/Unsupported EntryPoint/);
  });

  it('refuses a context asking for a different policy than pinned', async () => {
    const req = request('pm_getPaymasterStubData') as { params: unknown[] };
    req.params[3] = { policyId: OTHER_POLICY };
    expect(errorOf(await handler()(req)).code).toBe(-32602);
    const matching = request('pm_getPaymasterStubData') as { params: unknown[] };
    matching.params[3] = { policyId: POLICY };
    expect(resultOf(await handler()(matching)).paymaster).toBe(PAYMASTER);
  });

  it('rejects unknown methods, malformed envelopes and bad senders without throwing', async () => {
    const h = handler();
    expect(errorOf(await h(request('pm_sponsorUserOperation'))).code).toBe(-32601);
    expect(errorOf(await h(null)).code).toBe(-32600);
    expect(errorOf(await h({ jsonrpc: '1.0', method: 'pm_getPaymasterData' })).code).toBe(-32600);
    const badSender = request('pm_getPaymasterData') as { params: Record<string, unknown>[] };
    badSender.params[0] = { sender: '0x0000000000000000000000000000000000000000' };
    expect(errorOf(await h(badSender)).code).toBe(-32602);
  });

  it('authorize hook can refuse sponsorship', async () => {
    const h = createPaymasterRpcHandler({
      paymasterAddress: PAYMASTER,
      policyId: POLICY,
      nowSeconds: () => NOW,
      authorize: (op) => op.sender !== '0x1111111111111111111111111111111111111111',
    });
    expect(errorOf(await h(request('pm_getPaymasterStubData'))).code).toBe(-32000);
  });

  it('resolvePolicyId chooses per request', async () => {
    const h = createPaymasterRpcHandler({
      paymasterAddress: PAYMASTER,
      nowSeconds: () => NOW,
      resolvePolicyId: (context) => (context.tier === 'pro' ? OTHER_POLICY : POLICY),
    });
    const req = request('pm_getPaymasterData') as { params: unknown[] };
    req.params[3] = { tier: 'pro' };
    expect(decodePaymasterData(resultOf(await h(req)).paymasterData).policyId.toLowerCase()).toBe(
      OTHER_POLICY,
    );
  });

  it('config validation: exactly one policy source, gas floors, data-URI icon', () => {
    expect(() => createPaymasterRpcHandler({ paymasterAddress: PAYMASTER })).toThrowError(
      ConfigurationError,
    );
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        resolvePolicyId: () => POLICY,
      }),
    ).toThrowError(ConfigurationError);
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        paymasterPostOpGasLimit: 1n,
      }),
    ).toThrowError(/below the paymaster's enforced floor/);
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        sponsor: { name: 'GasPass', icon: 'https://example.com/icon.png' },
      }),
    ).toThrowError(/data URI/);
  });

  it('buildPaymasterServiceCapability shapes the EIP-5792 capability and validates the URL', () => {
    expect(buildPaymasterServiceCapability('https://sponsor.example/rpc', { policyId: POLICY })).toEqual(
      { paymasterService: { url: 'https://sponsor.example/rpc', context: { policyId: POLICY } } },
    );
    expect(() => buildPaymasterServiceCapability('ftp://nope')).toThrowError();
  });

  it('R9 S1: paymaster service URL must be https (loopback http ok) and credential-free', () => {
    // The URL is handed to the wallet, which POSTs the unsigned
    // UserOperation to it: remote plain http is MITM-able and
    // userinfo credentials would leak to the wallet/logs.
    expect(() => buildPaymasterServiceCapability('http://sponsor.example/rpc')).toThrowError(/https/);
    expect(() =>
      buildPaymasterServiceCapability('https://user:secret@sponsor.example/rpc'),
    ).toThrowError(/credentials/);
    expect(buildPaymasterServiceCapability('http://127.0.0.1:8787/rpc').paymasterService.url).toBe(
      'http://127.0.0.1:8787/rpc',
    );
    expect(buildPaymasterServiceCapability('http://localhost:8787/rpc').paymasterService.url).toBe(
      'http://localhost:8787/rpc',
    );
    // The rejection must not echo the credential back.
    try {
      buildPaymasterServiceCapability('https://user:secret@sponsor.example/rpc');
      expect.unreachable();
    } catch (err) {
      expect(String(err)).not.toContain('secret');
    }
  });

  it('R9 S1: authorize/resolve hook exceptions never leak to the caller', async () => {
    const secret = 'postgres://sponsor:hunter2@db.internal:5432/prod';
    const h = createPaymasterRpcHandler({
      paymasterAddress: PAYMASTER,
      policyId: POLICY,
      nowSeconds: () => NOW,
      authorize: () => {
        throw new Error(`authorize backend down: ${secret}`);
      },
    });
    const err = errorOf(await h(request('pm_getPaymasterData')));
    expect(err.code).toBe(-32603);
    expect(err.message).toBe('Internal error.');
    expect(JSON.stringify(err)).not.toContain('hunter2');
  });

  it('R18: zero policyId is refused pinned, resolved, and in capability context', async () => {
    const ZERO = `0x${'00'.repeat(32)}` as Hex;
    expect(() =>
      createPaymasterRpcHandler({ paymasterAddress: PAYMASTER, policyId: ZERO }),
    ).toThrowError(/must not be zero/);
    const resolved = createPaymasterRpcHandler({
      paymasterAddress: PAYMASTER,
      resolvePolicyId: () => ZERO,
      nowSeconds: () => NOW,
    });
    // Sponsor-side bug: generic internal error, never an isFinal
    // answer sponsoring a policy that cannot exist on-chain.
    expect(errorOf(await resolved(request('pm_getPaymasterStubData'))).code).toBe(-32603);
    expect(() =>
      buildPaymasterServiceCapability('https://sponsor.example/rpc', { policyId: ZERO }),
    ).toThrowError(/must not be zero/);
  });

  it('R18: gas limits must be bigint fitting uint128; config typos/hooks fail eagerly', () => {
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        paymasterVerificationGasLimit: 2n ** 200n,
      }),
    ).toThrowError(/uint128/);
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        paymasterPostOpGasLimit: 650_000 as never,
      }),
    ).toThrowError(/uint128/);
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        validtyWindowSeconds: 60,
      } as never),
    ).toThrowError(/Unknown createPaymasterRpcHandler config key/);
    expect(() => createPaymasterRpcHandler(null as never)).toThrowError(ConfigurationError);
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        authorize: 'yes' as never,
      }),
    ).toThrowError(/authorize must be a function/);
  });

  it('R18: odd-length callData and oversized nonce/chainId are invalid params', async () => {
    const h = handler();
    const odd = request('pm_getPaymasterStubData') as { params: Record<string, unknown>[] };
    (odd.params[0] as Record<string, unknown>).callData = '0x123';
    expect(errorOf(await h(odd)).code).toBe(-32602);
    const bigNonce = request('pm_getPaymasterStubData') as { params: Record<string, unknown>[] };
    (bigNonce.params[0] as Record<string, unknown>).nonce = `0x${'f'.repeat(65)}`;
    expect(errorOf(await h(bigNonce)).code).toBe(-32602);
    const bigChain = request('pm_getPaymasterStubData') as { params: unknown[] };
    bigChain.params[2] = `0x${'f'.repeat(65)}`;
    expect(errorOf(await h(bigChain)).code).toBe(-32602);
    // Empty stub calldata during estimation stays allowed.
    const empty = request('pm_getPaymasterStubData') as { params: Record<string, unknown>[] };
    (empty.params[0] as Record<string, unknown>).callData = '0x';
    expect(resultOf(await h(empty)).isFinal).toBe(true);
  });

  it('R18: sponsor icon must be an image data URI; authorize must return boolean', async () => {
    expect(() =>
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        sponsor: { name: 'GasPass', icon: 'data:text/html,<script>1</script>' },
      }),
    ).toThrowError(/image data URI/);
    expect(
      createPaymasterRpcHandler({
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        sponsor: { name: 'GasPass', icon: 'data:image/png;base64,iVBORw0KGgo=' },
        nowSeconds: () => NOW,
      }),
    ).toBeTypeOf('function');
    const lying = createPaymasterRpcHandler({
      paymasterAddress: PAYMASTER,
      policyId: POLICY,
      nowSeconds: () => NOW,
      authorize: () => 'false' as never,
    });
    expect(errorOf(await lying(request('pm_getPaymasterStubData'))).code).toBe(-32603);
  });
});
