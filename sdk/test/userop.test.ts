/**
 * userop.test.ts — paymasterAndData encoding + PackedUserOperation packing
 * (no chain needed).
 *
 * The 116-byte `paymasterAndData` layout (Phase 8.3, R1) is the single
 * most security-relevant encoding in the SDK (the paymaster reverts
 * `InvalidPaymasterData` on anything else), so it is tested byte by
 * byte — including byte-for-byte equality with `abi.encode(policyId,
 * validUntil)`, which is exactly what the paymaster's `_parseUserOp`
 * decodes; `packUserOperation` is tested against the same encoder, so
 * the direct-`handleOps` path cannot drift from the bundler path.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { concat, createPublicClient, createWalletClient, custom, encodeAbiParameters, encodeErrorResult, encodeFunctionData, encodeFunctionResult, pad, size, toHex, zeroAddress, type Address, type Hex, type PublicClient, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { entryPoint07Abi, getUserOperationHash } from 'viem/account-abstraction';
import {
  assertWithinPolicyCaps,
  buildSignedUserOp,
  buildUnsignedUserOp,
  computeValidUntil,
  computeWorstCaseCost,
  decodePaymasterData,
  encodePaymasterAndData,
  encodePaymasterData,
  executeSponsoredCall,
  packUserOperation,
} from '../src/userOp.js';
import {
  ENTRYPOINT_V07_ADDRESS,
  PAYMASTER_POST_OP_GAS_FLOOR,
  PAYMASTER_VERIFICATION_GAS_FLOOR,
  resolveConfig,
  type ResolvedGasPassConfig,
} from '../src/config.js';
import { BundlerError, ConfigurationError, GasBoundExceededError, GasPassErrorCode, MaxSpendPerTxExceededError, PaymasterGasFloorError } from '../src/errors.js';
import { gasPassPaymasterErrorsAbi, gasPassRegistryAbi } from '../src/abis.generated.js';
import type { BundlerClient, BundlerUserOperation, EstimatedGas } from '../src/bundler.js';

const PAYMASTER = '0x1111111111111111111111111111111111111111' as const;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const SENDER = '0x2222222222222222222222222222222222222222' as const;
const FACTORY = '0x3333333333333333333333333333333333333333' as const;
/** Fixed anchor for the encoding fixtures (not a live timestamp). */
const VALID_UNTIL = 1_800_000_000n;

describe('encodePaymasterAndData', () => {
  it('is exactly 116 bytes: paymaster ++ pmVerification (16) ++ pmPostOp (16) ++ abi.encode(policyId, validUntil) (64)', () => {
    const encoded = encodePaymasterAndData(PAYMASTER, 300_000n, 500_000n, POLICY_ID, VALID_UNTIL);
    expect(encoded.length).toBe(2 + 116 * 2); // '0x' + 116 bytes hex
    expect(encoded.slice(0, 42).toLowerCase()).toBe(PAYMASTER.toLowerCase());
    expect(encoded.slice(42, 42 + 32)).toBe(pad(toHex(300_000n), { size: 16 }).slice(2));
    expect(encoded.slice(42 + 32, 42 + 64)).toBe(pad(toHex(500_000n), { size: 16 }).slice(2));
    // [52:84] policyId, [84:116] the abi.encode uint48 word (right-aligned).
    expect(encoded.slice(42 + 64, 42 + 64 + 64)).toBe(POLICY_ID.slice(2));
    expect(encoded.slice(42 + 64 + 64)).toBe(pad(toHex(VALID_UNTIL), { size: 32 }).slice(2));
  });

  it('encodePaymasterData is abi.encode(policyId, validUntil), byte-for-byte', () => {
    const encoded = encodePaymasterData(POLICY_ID, VALID_UNTIL);
    expect(encoded.length).toBe(2 + 64 * 2); // '0x' + 64 bytes hex
    // Byte-for-byte equality with viem's abi.encode — the exact
    // encoding the paymaster's `_parseUserOp` decodes with
    // `abi.decode(data[52:], (bytes32, uint48))`
    // (GasPassPaymaster.sol:1097-1113). Any drift here is a
    // validation revert on-chain.
    expect(encoded).toBe(
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'uint48' }],
        // viem types uint48 as number; the SDK encodes the bigint anchor.
        [POLICY_ID, Number(VALID_UNTIL)],
      ),
    );
    expect(size(encoded)).toBe(64);
    const decoded = decodePaymasterData(encoded);
    expect(decoded.policyId).toBe(POLICY_ID);
    expect(decoded.validUntil).toBe(VALID_UNTIL);
  });

  it('decodePaymasterData rejects the legacy 32-byte encoding (no anchor)', () => {
    expect(() => decodePaymasterData(POLICY_ID)).toThrow(ConfigurationError);
    expect(() => decodePaymasterData(`0x${'00'.repeat(63)}` as Hex)).toThrow(ConfigurationError);
  });

  it('decodePaymasterData rejects a zero validUntil anchor (bug-hunt 2026-12-16 10:30)', () => {
    const zeroAnchor = concat([POLICY_ID, pad('0x0', { size: 32 })]);
    expect(() => decodePaymasterData(zeroAnchor)).toThrow(/validUntil is 0/);
  });

  it('encodePaymasterData rejects a validUntil that does not fit uint48', () => {
    expect(() => encodePaymasterData(POLICY_ID, 1n << 48n)).toThrow(ConfigurationError);
    expect(() => encodePaymasterData(POLICY_ID, -1n)).toThrow(ConfigurationError);
  });
});

describe('packUserOperation', () => {
  const bundlerOp: BundlerUserOperation = {
    sender: SENDER,
    nonce: '0x3',
    factory: FACTORY,
    factoryData: '0xdeadbeef',
    callData: '0xb61d27f6',
    callGasLimit: toHex(200_000n),
    verificationGasLimit: toHex(500_000n),
    preVerificationGas: toHex(100_000n),
    maxFeePerGas: toHex(2_000_000_000n),
    maxPriorityFeePerGas: toHex(1_000_000_000n),
    paymaster: PAYMASTER,
    paymasterVerificationGasLimit: toHex(300_000n),
    paymasterPostOpGasLimit: toHex(500_000n),
    paymasterData: encodePaymasterData(POLICY_ID, VALID_UNTIL),
    signature: `0x${'cd'.repeat(65)}` as Hex,
  };

  it('packs v0.7 fields: accountGasLimits/gasFees are (high 128 | low 128)', () => {
    const packed = packUserOperation(bundlerOp);
    expect(packed.sender).toBe(SENDER);
    expect(packed.nonce).toBe(3n);
    expect(packed.initCode).toBe(concat([FACTORY, '0xdeadbeef']));
    expect(packed.callData).toBe('0xb61d27f6');
    expect(packed.accountGasLimits).toBe(toHex((500_000n << 128n) | 200_000n, { size: 32 }));
    expect(packed.preVerificationGas).toBe(100_000n);
    expect(packed.gasFees).toBe(toHex((1_000_000_000n << 128n) | 2_000_000_000n, { size: 32 }));
    expect(packed.signature).toBe(`0x${'cd'.repeat(65)}`);
  });

  it('rebuilds paymasterAndData with the same 116-byte encoder', () => {
    const packed = packUserOperation(bundlerOp);
    expect(packed.paymasterAndData).toBe(
      encodePaymasterAndData(PAYMASTER, 300_000n, 500_000n, POLICY_ID, VALID_UNTIL),
    );
    expect(size(packed.paymasterAndData)).toBe(116);
  });

  it('packUserOperation rejects zero paymaster gas limits (bug-hunt 2026-12-16 10:30)', () => {
    expect(() =>
      packUserOperation({ ...bundlerOp, paymasterVerificationGasLimit: '0x0' }),
    ).toThrow(/paymasterVerificationGasLimit/);
    expect(() =>
      packUserOperation({ ...bundlerOp, paymasterPostOpGasLimit: '0x0' }),
    ).toThrow(/paymasterPostOpGasLimit/);
  });

  it('uses empty initCode for a deployed account (no factory)', () => {
    const { factory: _f, factoryData: _fd, ...deployed } = bundlerOp;
    const packed = packUserOperation(deployed);
    expect(packed.initCode).toBe('0x');
  });
});

// ---------------------------------------------------------------------------
// P0 gas-floor regression tests (Phase 8.2,
// SDK_GAS_ESTIMATION_P0_ANALYSIS.md §5). The SDK's old 100k/50k
// placeholders predate the paymaster floors (300k/650k,
// GasPassPaymaster.sol:307,323) and made the default path revert
// PmVerificationGasTooLow(100000, 300000) before anything was signed.
// These tests use a mock bundler + mock chain (no anvil needed):
// buildSignedUserOp only needs getNonce / fee estimation from the
// public client and estimateUserOperationGas from the bundler.
// ---------------------------------------------------------------------------

const TEST_CHAIN = {
  id: 31337,
  name: 'Anvil Local',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } },
} as const;

// --- Mock registry policy (Phase 8.4 follow-up, F-SDK-EST-1) ---
// The pre-sign cap check in buildUnsignedUserOp reads the stored
// policy via getPolicy, so the mock chain must answer it. Caps are
// generous by default (every pre-existing test fits under them) and
// mutable per test via withMockPolicyCaps(); the failure flag makes
// the read throw, proving the fail-closed path.
const mockPolicyCaps = {
  maxGasPerTx: 10_000_000n,
  maxSpendPerTx: 10n * 10n ** 18n, // 10 ether
};
let mockPolicyReadFails = false;

const GET_NONCE_SELECTOR = encodeFunctionData({
  abi: entryPoint07Abi,
  functionName: 'getNonce',
  args: [SENDER, 0n],
}).slice(0, 10);
const GET_POLICY_SELECTOR = encodeFunctionData({
  abi: gasPassRegistryAbi,
  functionName: 'getPolicy',
  args: [POLICY_ID],
}).slice(0, 10);

function mockPolicyResult(): Record<string, unknown> {
  return {
    policyId: POLICY_ID,
    sponsor: SENDER,
    paymaster: PAYMASTER,
    entitlementTokenId: 0n,
    // Phase 8.5.8 (N5): the generated registry ABI carries the
    // per-policy `entitlementToken` field; the mock must encode it
    // (address(0) = use the registry-global token).
    entitlementToken: zeroAddress,
    maxGasPerTx: mockPolicyCaps.maxGasPerTx,
    maxCallGasLimit: 1_500_000n,
    maxVerificationGasLimit: 400_000n,
    maxPreVerificationGas: 100_000n,
    maxSpendPerTx: mockPolicyCaps.maxSpendPerTx,
    perUserCap: 10n * 10n ** 18n,
    sponsorBudget: 100n * 10n ** 18n,
    txCountCap: 0n,
    dailyTxLimit: 0n,
    dailySpendLimit: 0n,
    windowSeconds: 0n,
    maxTxPerWindow: 0n,
    allowedTargets: [],
    allowedSelectors: [],
    expiry: 0n,
    status: 1, // ACTIVE
    requiresReservation: false,
  };
}

async function withMockPolicyCaps(
  caps: Partial<typeof mockPolicyCaps>,
  fn: () => Promise<void>,
): Promise<void> {
  const prev = { ...mockPolicyCaps };
  Object.assign(mockPolicyCaps, caps);
  try {
    await fn();
  } finally {
    Object.assign(mockPolicyCaps, prev);
  }
}

const mockPublicClient = createPublicClient({
  chain: TEST_CHAIN as never,
  transport: custom({
    request: async ({ method, params }: { method: string; params?: readonly unknown[] }) => {
      switch (method) {
        case 'eth_chainId':
          return '0x7a69';
        case 'eth_blockNumber':
          return '0x1';
        case 'eth_getBlockByNumber':
          return {
            baseFeePerGas: '0x3b9aca00',
            difficulty: '0x0',
            extraData: '0x',
            gasLimit: '0x1c9c380',
            gasUsed: '0x0',
            hash: `0x${'11'.repeat(32)}`,
            logsBloom: `0x${'00'.repeat(256)}`,
            miner: '0x0000000000000000000000000000000000000000',
            mixHash: `0x${'00'.repeat(32)}`,
            nonce: '0x0000000000000000',
            number: '0x1',
            parentHash: `0x${'00'.repeat(32)}`,
            receiptsRoot: `0x${'00'.repeat(32)}`,
            sha3Uncles: `0x${'00'.repeat(32)}`,
            size: '0x0',
            stateRoot: `0x${'00'.repeat(32)}`,
            timestamp: '0x1',
            totalDifficulty: '0x0',
            transactions: [],
            transactionsRoot: `0x${'00'.repeat(32)}`,
            uncles: [],
          };
        case 'eth_call': {
          // getNonce (EntryPoint) -> 0; getPolicy (registry) -> the
          // mock policy above; anything else is an unmocked call.
          const call = (params as [{ data?: Hex }])[0];
          const data = call?.data ?? '0x';
          if (data.slice(0, 10).toLowerCase() === GET_POLICY_SELECTOR.toLowerCase()) {
            if (mockPolicyReadFails) throw new Error('mock registry: getPolicy failed');
            return encodeFunctionResult({
              abi: gasPassRegistryAbi,
              functionName: 'getPolicy',
              result: mockPolicyResult() as never,
            });
          }
          if (data.slice(0, 10).toLowerCase() === GET_NONCE_SELECTOR.toLowerCase()) {
            return `0x${'00'.repeat(32)}`; // getNonce -> 0
          }
          throw new Error(`mock public client: unmocked eth_call ${data.slice(0, 10)}`);
        }
        case 'eth_feeHistory':
          return {
            baseFeePerGas: ['0x3b9aca00', '0x3b9aca00', '0x3b9aca00', '0x3b9aca00', '0x3b9aca00'],
            gasUsedRatio: [0, 0, 0, 0],
            oldestBlock: '0x1',
            reward: [['0x0'], ['0x0'], ['0x0'], ['0x0']],
          };
        case 'eth_maxPriorityFeePerGas':
          return '0x0';
        case 'eth_gasPrice':
          return '0x3b9aca00';
        case 'eth_getCode':
          return '0x';
        default:
          throw new Error(`mock public client: unmocked method ${method}`);
      }
    },
  }),
});

// The custom-transport mock's inferred client type is not statically
// assignable to viem's bare PublicClient/WalletClient generics
// (contravariant `call`); cast once here instead of at every call site.
const mockPublicClientTyped = mockPublicClient as unknown as PublicClient;

const testAccount = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');

const mockWalletClient = createWalletClient({
  // Anvil's public well-known test key #1 (local-only, never funded on
  // any live network). Signing here is local; no RPC is ever called.
  account: testAccount,
  chain: TEST_CHAIN as never,
  transport: custom({
    request: async ({ method, params }: { method: string; params?: readonly unknown[] }) => {
      // The SDK passes the signer as an address (not the Account
      // object) to signMessage, so viem routes it via `personal_sign`
      // — answer it with the local key instead of an RPC.
      if (method === 'personal_sign') {
        const [message] = params as [Hex, Address];
        return testAccount.signMessage({ message: { raw: message } });
      }
      throw new Error('mock wallet client: no RPC');
    },
  }),
});

const mockWalletClientTyped = mockWalletClient as unknown as WalletClient;

const TEST_CALL = { to: '0x5555555555555555555555555555555555555555' as const, data: '0x12345678' as Hex };

function makeCfg(opts: {
  paymasterVerificationGasLimit?: bigint;
  paymasterPostOpGasLimit?: bigint;
  gasLimits?: { callGasLimit: bigint; verificationGasLimit: bigint; preVerificationGas: bigint };
  validityWindowSeconds?: number;
} = {}): ResolvedGasPassConfig {
  return resolveConfig({
    walletClient: mockWalletClientTyped,
    policyId: POLICY_ID,
    accountAddress: SENDER,
    sponsorshipProvider: {
      bundlerUrl: 'http://127.0.0.1:3000',
      registryAddress: '0x4444444444444444444444444444444444444444',
      paymasterAddress: PAYMASTER,
      rpcUrl: 'http://127.0.0.1:8545',
      chainId: 31337,
    },
    publicClient: mockPublicClientTyped,
    ...(opts.paymasterVerificationGasLimit !== undefined
      ? { paymasterVerificationGasLimit: opts.paymasterVerificationGasLimit }
      : {}),
    ...(opts.paymasterPostOpGasLimit !== undefined
      ? { paymasterPostOpGasLimit: opts.paymasterPostOpGasLimit }
      : {}),
    ...(opts.gasLimits !== undefined ? { gasLimits: opts.gasLimits } : {}),
    ...(opts.validityWindowSeconds !== undefined
      ? { validityWindowSeconds: opts.validityWindowSeconds }
      : {}),
  });
}

function mockBundler(estimate: EstimatedGas, capture?: (req: BundlerUserOperation) => void, reject?: unknown): BundlerClient {
  return {
    estimateUserOperationGas: async (req: BundlerUserOperation) => {
      capture?.(req);
      if (reject !== undefined) throw reject;
      return estimate;
    },
  } as unknown as BundlerClient;
}

const FULL_ESTIMATE = (
  pmVerif: bigint,
  pmPostOp: bigint,
  extra: Partial<EstimatedGas> = {},
): EstimatedGas => ({
  callGasLimit: 200_000n,
  verificationGasLimit: 500_000n,
  preVerificationGas: 100_000n,
  paymasterVerificationGasLimit: pmVerif,
  paymasterPostOpGasLimit: pmPostOp,
  ...extra,
});

describe('P0 paymaster gas floors (Phase 8.2)', () => {
  it('test 1: estimation request carries >= floors', async () => {
    let captured: BundlerUserOperation | undefined;
    const bundler = mockBundler(FULL_ESTIMATE(350_000n, 550_000n), (req) => {
      captured = req;
    });
    await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    expect(captured).toBeDefined();
    expect(BigInt((captured as BundlerUserOperation).paymasterVerificationGasLimit)).toBeGreaterThanOrEqual(300_000n);
    expect(BigInt((captured as BundlerUserOperation).paymasterPostOpGasLimit)).toBeGreaterThanOrEqual(650_000n);
  });

  it('test 2: bundler returns 0n for pm fields -> floors', async () => {
    const bundler = mockBundler(FULL_ESTIMATE(0n, 0n));
    const { userOp } = await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    expect(userOp.paymasterVerificationGasLimit).toBe(toHex(300_000n));
    expect(userOp.paymasterPostOpGasLimit).toBe(toHex(650_000n));
  });

  it('test 3: bundler returns below-floor estimates (old 100k/50k) -> clamped to floors', async () => {
    const bundler = mockBundler(FULL_ESTIMATE(100_000n, 50_000n));
    const { userOp } = await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    expect(userOp.paymasterVerificationGasLimit).toBe(toHex(300_000n));
    expect(userOp.paymasterPostOpGasLimit).toBe(toHex(650_000n));
  });

  it('test 4: bundler returns above-floor estimates -> verbatim, never padded', async () => {
    const bundler = mockBundler(FULL_ESTIMATE(350_000n, 650_000n));
    const { userOp } = await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    expect(userOp.paymasterVerificationGasLimit).toBe(toHex(350_000n));
    expect(userOp.paymasterPostOpGasLimit).toBe(toHex(650_000n));
  });

  it('test 5: bundler returns realistic measured values (218488/436706) -> clamped to floors', async () => {
    const bundler = mockBundler(FULL_ESTIMATE(218_488n, 436_706n));
    const { userOp } = await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    expect(userOp.paymasterVerificationGasLimit).toBe(toHex(300_000n));
    expect(userOp.paymasterPostOpGasLimit).toBe(toHex(650_000n));
  });

  it('test 6: explicit config below floor -> throws ConfigurationError at resolveConfig', () => {
    expect(() => makeCfg({ paymasterVerificationGasLimit: 100_000n })).toThrow(ConfigurationError);
    expect(() => makeCfg({ paymasterVerificationGasLimit: 100_000n })).toThrow(/300000/);
    expect(() => makeCfg({ paymasterPostOpGasLimit: 50_000n })).toThrow(ConfigurationError);
    expect(() => makeCfg({ paymasterPostOpGasLimit: 50_000n })).toThrow(/650000/);
    expect(() => makeCfg({ paymasterVerificationGasLimit: 299_999n })).toThrow(ConfigurationError);
    expect(() => makeCfg({ paymasterPostOpGasLimit: 599_999n })).toThrow(ConfigurationError);
  });

  it('test 7: explicit config at/above floor -> passes through unchanged, no bundler call', async () => {
    const gasLimits = { callGasLimit: 200_000n, verificationGasLimit: 500_000n, preVerificationGas: 100_000n };
    for (const [pmVerif, pmPostOp] of [
      [300_000n, 650_000n],
      [400_000n, 650_000n],
    ] as const) {
      const { userOp } = await buildSignedUserOp(
        makeCfg({ paymasterVerificationGasLimit: pmVerif, paymasterPostOpGasLimit: pmPostOp, gasLimits }),
        mockPublicClientTyped,
        mockWalletClientTyped,
        TEST_CALL,
      );
      expect(userOp.paymasterVerificationGasLimit).toBe(toHex(pmVerif));
      expect(userOp.paymasterPostOpGasLimit).toBe(toHex(pmPostOp));
    }
  });

  it('test 8: estimation revert decodes to the typed PaymasterGasFloorError', async () => {
    for (const [fn, code] of [
      ['PmVerificationGasTooLow', GasPassErrorCode.PM_VERIFICATION_GAS_TOO_LOW],
      ['PmPostOpGasTooLow', GasPassErrorCode.PM_POST_OP_GAS_TOO_LOW],
    ] as const) {
      const revertData = encodeErrorResult({
        abi: gasPassPaymasterErrorsAbi,
        errorName: fn,
        args: [100_000n, 300_000n],
      });
      const bundler = mockBundler(
        FULL_ESTIMATE(350_000n, 550_000n),
        undefined,
        new Error(`bundler estimation failed: ${revertData}`),
      );
      let caught: unknown;
      try {
        await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(PaymasterGasFloorError);
      expect((caught as PaymasterGasFloorError).code).toBe(code);
    }
  });

  it('test 9: floor constants stay in sync with the paymaster (guard test)', () => {
    // Deliberately brittle: if GasPassPaymaster.VALIDATION_GAS_FLOOR /
    // POST_OP_GAS_FLOOR (contracts/GasPassPaymaster.sol:340,366) move,
    // this fails until the SDK constants move in the same change.
    expect(PAYMASTER_VERIFICATION_GAS_FLOOR).toBe(300_000n);
    expect(PAYMASTER_POST_OP_GAS_FLOOR).toBe(650_000n);
  });

  it('test 10: other gas fields are still filled from the bundler estimate with no floor logic', async () => {
    const bundler = mockBundler(
      FULL_ESTIMATE(350_000n, 550_000n, {
        callGasLimit: 123_456n,
        verificationGasLimit: 234_567n,
        preVerificationGas: 34_567n,
      }),
    );
    const { userOp } = await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    expect(userOp.callGasLimit).toBe(toHex(123_456n));
    expect(userOp.verificationGasLimit).toBe(toHex(234_567n));
    expect(userOp.preVerificationGas).toBe(toHex(34_567n));
  });
});

// ---------------------------------------------------------------------------
// 116-byte paymasterData + validUntil anchor (Phase 8.3, R1).
// The SDK used to emit 84-byte paymasterAndData (abi.encode(policyId)
// only). Legacy ops anchor validUntil at block.timestamp +
// validityWindow on-chain and are safe-mode-incompatible by design, so
// the SDK must emit 116 bytes with a caller-supplied anchor. The mock
// chain's latest block timestamp is 0x1 (see mockPublicClient above),
// so the default 900 s window anchors at validUntil 901 — fully
// deterministic here; the anvil tests (sponsored-call, reservation)
// prove the same anchor against live block timestamps.
// ---------------------------------------------------------------------------

describe('validUntil anchor — 116-byte paymasterData (Phase 8.3, R1)', () => {
  it('default anchor is chainNow + 900 s', async () => {
    const bundler = mockBundler(FULL_ESTIMATE(350_000n, 550_000n));
    const { userOp } = await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    expect(size(userOp.paymasterData)).toBe(64);
    const decoded = decodePaymasterData(userOp.paymasterData);
    expect(decoded.policyId).toBe(POLICY_ID);
    expect(decoded.validUntil).toBe(1n + 900n); // mock block timestamp 1 + default window 900
    // And the packed (direct-handleOps) form is 116 bytes total.
    expect(size(packUserOperation(userOp).paymasterAndData)).toBe(116);
  });

  it('configurable validityWindowSeconds is honoured', async () => {
    for (const [window, expected] of [
      [60, 61n],
      [3600, 3601n],
      [300, 301n],
    ] as const) {
      const bundler = mockBundler(FULL_ESTIMATE(350_000n, 550_000n));
      const { userOp } = await buildSignedUserOp(
        makeCfg({ validityWindowSeconds: window }),
        mockPublicClientTyped,
        mockWalletClientTyped,
        TEST_CALL,
        bundler,
      );
      expect(decodePaymasterData(userOp.paymasterData).validUntil).toBe(expected);
    }
  });

  it('the SDK no longer emits 84-byte paymasterAndData by default', async () => {
    const bundler = mockBundler(FULL_ESTIMATE(350_000n, 550_000n));
    const { userOp } = await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    expect(size(userOp.paymasterData)).not.toBe(32);
    expect(size(userOp.paymasterData)).toBe(64);
    expect(size(packUserOperation(userOp).paymasterAndData)).not.toBe(84);
    expect(size(packUserOperation(userOp).paymasterAndData)).toBe(116);
  });

  it('validityWindowSeconds outside 60..3600 throws at resolveConfig (expired-anchor edge)', () => {
    // Below 60 s a bundler rejects the op as expiring too soon; above
    // 3600 s the anchor outlives every reservation TTL the SDK issues.
    // The config gate is what stops an expired/too-short anchor from
    // ever being built — not a runtime check at submit time.
    expect(() => makeCfg({ validityWindowSeconds: 0 })).toThrow(ConfigurationError);
    expect(() => makeCfg({ validityWindowSeconds: 59 })).toThrow(ConfigurationError);
    expect(() => makeCfg({ validityWindowSeconds: 3601 })).toThrow(ConfigurationError);
    expect(() => makeCfg({ validityWindowSeconds: 1.5 })).toThrow(ConfigurationError);
  });

  it('computeValidUntil rejects a window outside 60..3600 and a uint48 overflow', () => {
    expect(() => computeValidUntil(1_000n, 59)).toThrow(ConfigurationError);
    expect(() => computeValidUntil(1_000n, 3601)).toThrow(ConfigurationError);
    expect(() => computeValidUntil((1n << 48n) - 1n, 60)).toThrow(ConfigurationError);
    expect(computeValidUntil(1_000n, 900)).toBe(1_900n);
  });

  it('the estimation request already carries the final 116-byte paymasterData', async () => {
    let captured: BundlerUserOperation | undefined;
    const bundler = mockBundler(FULL_ESTIMATE(350_000n, 550_000n), (req) => {
      captured = req;
    });
    await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    expect(captured).toBeDefined();
    expect(size((captured as BundlerUserOperation).paymasterData)).toBe(64);
    expect(decodePaymasterData((captured as BundlerUserOperation).paymasterData).validUntil).toBe(901n);
  });
});

describe('pre-reservation hashes the FINAL UserOp (Phase 8.3, R1 step b)', () => {
  it('reserve() commits against the final userOpHash with the final 116-byte paymasterData', async () => {
    const estimate = FULL_ESTIMATE(350_000n, 550_000n);
    let submittedOp: BundlerUserOperation | undefined;
    const stubBundler = {
      estimateUserOperationGas: async () => estimate,
      assertIdentity: async () => {},
      sendUserOperation: async (op: BundlerUserOperation, entryPointAddress: Address) => {
        submittedOp = op;
        return getUserOperationHash({
          chainId: 31337,
          entryPointAddress,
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
      },
      waitForUserOperationReceipt: async (userOpHash: Hex) => ({
        userOpHash,
        entryPoint: ENTRYPOINT_V07_ADDRESS,
        sender: SENDER,
        nonce: 0n,
        actualGasCost: 100n,
        actualGasUsed: 100n,
        success: true,
        logs: [],
        receipt: {
          transactionHash: `0x${'99'.repeat(32)}` as Hex,
          blockNumber: 1n,
          status: 'success' as const,
          gasUsed: 1_000_000n,
        },
      }),
    } as unknown as BundlerClient;

    let reservedHash: Hex | undefined;
    let reservedCost: bigint | undefined;
    const validatedHashes: Hex[] = [];
    const preReservation = {
      reserve: async ({ userOpHash, worstCaseCost }: { userOpHash: Hex; worstCaseCost: bigint }) => {
        reservedHash = userOpHash;
        reservedCost = worstCaseCost;
      },
      markValidated: async (userOpHash: Hex) => {
        validatedHashes.push(userOpHash);
      },
      markFailed: async () => {},
    };

    const result = await executeSponsoredCall(
      makeCfg(),
      mockPublicClientTyped,
      mockWalletClientTyped,
      stubBundler,
      TEST_CALL,
      preReservation,
    );

    // The reservation was computed against the FINAL op: the hash the
    // reservation committed to is the hash the bundler returned for
    // the submitted (signed) op, and re-hashing the submitted op
    // reproduces it — so no field (in particular paymasterData) could
    // have changed between reserve() and submission.
    expect(reservedHash).toBe(result.userOpHash);
    expect(submittedOp).toBeDefined();
    const recomputed = getUserOperationHash({
      chainId: 31337,
      entryPointAddress: ENTRYPOINT_V07_ADDRESS,
      entryPointVersion: '0.7',
      userOperation: {
        sender: (submittedOp as BundlerUserOperation).sender,
        nonce: BigInt((submittedOp as BundlerUserOperation).nonce),
        callData: (submittedOp as BundlerUserOperation).callData,
        callGasLimit: BigInt((submittedOp as BundlerUserOperation).callGasLimit),
        verificationGasLimit: BigInt((submittedOp as BundlerUserOperation).verificationGasLimit),
        preVerificationGas: BigInt((submittedOp as BundlerUserOperation).preVerificationGas),
        maxFeePerGas: BigInt((submittedOp as BundlerUserOperation).maxFeePerGas),
        maxPriorityFeePerGas: BigInt((submittedOp as BundlerUserOperation).maxPriorityFeePerGas),
        paymaster: (submittedOp as BundlerUserOperation).paymaster,
        paymasterVerificationGasLimit: BigInt((submittedOp as BundlerUserOperation).paymasterVerificationGasLimit),
        paymasterPostOpGasLimit: BigInt((submittedOp as BundlerUserOperation).paymasterPostOpGasLimit),
        paymasterData: (submittedOp as BundlerUserOperation).paymasterData,
        signature: (submittedOp as BundlerUserOperation).signature,
      },
    });
    expect(recomputed).toBe(result.userOpHash);
    // The submitted op itself carries the 116-byte format.
    const decoded = decodePaymasterData((submittedOp as BundlerUserOperation).paymasterData);
    expect(decoded.policyId).toBe(POLICY_ID);
    expect(decoded.validUntil).toBe(901n);
    expect(size(packUserOperation(submittedOp as BundlerUserOperation).paymasterAndData)).toBe(116);
    // And the reserved amount is the worst-case cost of that final op.
    expect(reservedCost).toBe(
      computeWorstCaseCost({
        callGasLimit: BigInt((submittedOp as BundlerUserOperation).callGasLimit),
        verificationGasLimit: BigInt((submittedOp as BundlerUserOperation).verificationGasLimit),
        preVerificationGas: BigInt((submittedOp as BundlerUserOperation).preVerificationGas),
        paymasterVerificationGasLimit: BigInt((submittedOp as BundlerUserOperation).paymasterVerificationGasLimit),
        paymasterPostOpGasLimit: BigInt((submittedOp as BundlerUserOperation).paymasterPostOpGasLimit),
        maxFeePerGas: BigInt((submittedOp as BundlerUserOperation).maxFeePerGas),
      }),
    );
    expect(validatedHashes).toEqual([result.userOpHash]);
  });
});

// ---------------------------------------------------------------------------
// Pre-sign policy-cap check (Phase 8.4 follow-up, F-SDK-EST-1).
// Before this fix the SDK copied the bundler's gas estimates verbatim,
// signed, reserved, and only learned the op was over-cap when the
// paymaster rejected it at validation (check 7/8) — after a reservation
// had already committed quota on-chain. buildUnsignedUserOp now reads
// the stored policy and rejects over-cap ops BEFORE the hash is
// computed, so before signing and before any pre-reservation.
// ---------------------------------------------------------------------------

describe('pre-sign policy-cap check (F-SDK-EST-1)', () => {
  afterEach(() => {
    mockPolicyCaps.maxGasPerTx = 10_000_000n;
    mockPolicyCaps.maxSpendPerTx = 10n * 10n ** 18n;
    mockPolicyReadFails = false;
  });

  /** Wallet client that counts personal_sign calls (proves "before signing"). */
  function countingWalletClient(): { client: WalletClient; signs: () => number } {
    let signs = 0;
    const client = createWalletClient({
      account: testAccount,
      chain: TEST_CHAIN as never,
      transport: custom({
        request: async ({ method, params }: { method: string; params?: readonly unknown[] }) => {
          if (method === 'personal_sign') {
            signs++;
            const [message] = params as [Hex, Address];
            return testAccount.signMessage({ message: { raw: message } });
          }
          throw new Error('mock wallet client: no RPC');
        },
      }),
    });
    return { client: client as unknown as WalletClient, signs: () => signs };
  }

  it('bundler estimate over maxGasPerTx throws GasBoundExceededError before signing', async () => {
    const { client, signs } = countingWalletClient();
    await withMockPolicyCaps({ maxGasPerTx: 500_000n }, async () => {
      // FULL_ESTIMATE total gas = 200k + 500k + 100k = 800k > 500k.
      const bundler = mockBundler(FULL_ESTIMATE(350_000n, 550_000n));
      let caught: unknown;
      try {
        await buildSignedUserOp(makeCfg(), mockPublicClientTyped, client, TEST_CALL, bundler);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(GasBoundExceededError);
      expect((caught as GasBoundExceededError).code).toBe(GasPassErrorCode.GAS_BOUND_EXCEEDED);
      expect((caught as GasBoundExceededError).details).toEqual({
        totalGasLimit: 800_000n,
        maxGasPerTx: 500_000n,
      });
      expect(signs()).toBe(0);
    });
  });

  it('worst-case cost over maxSpendPerTx throws MaxSpendPerTxExceededError before signing', async () => {
    const { client, signs } = countingWalletClient();
    await withMockPolicyCaps({ maxSpendPerTx: 1_000_000_000_000_000n }, async () => {
      // Worst case = 1,750,000 gas x 2 gwei = 3.5e15 wei > 1e15 wei.
      const bundler = mockBundler(FULL_ESTIMATE(350_000n, 550_000n));
      let caught: unknown;
      try {
        await buildSignedUserOp(makeCfg(), mockPublicClientTyped, client, TEST_CALL, bundler);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(MaxSpendPerTxExceededError);
      expect((caught as MaxSpendPerTxExceededError).code).toBe(GasPassErrorCode.MAX_SPEND_PER_TX_EXCEEDED);
      expect(signs()).toBe(0);
    });
  });

  it('caps exactly at the bound pass (boundary is inclusive)', async () => {
    // First build with generous caps to measure the exact worst-case cost.
    const bundler = mockBundler(FULL_ESTIMATE(350_000n, 550_000n));
    const { userOp } = await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
    const worst = computeWorstCaseCost({
      callGasLimit: BigInt(userOp.callGasLimit),
      verificationGasLimit: BigInt(userOp.verificationGasLimit),
      preVerificationGas: BigInt(userOp.preVerificationGas),
      paymasterVerificationGasLimit: BigInt(userOp.paymasterVerificationGasLimit),
      paymasterPostOpGasLimit: BigInt(userOp.paymasterPostOpGasLimit),
      maxFeePerGas: BigInt(userOp.maxFeePerGas),
    });
    // Total gas 800k; worst-case cost as measured above.
    await withMockPolicyCaps({ maxGasPerTx: 800_000n, maxSpendPerTx: worst }, async () => {
      const again = await buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler);
      expect(again.userOp.callGasLimit).toBe(userOp.callGasLimit);
    });
  });

  it('explicit over-cap gasLimits throw with no bundler involved', async () => {
    const { client, signs } = countingWalletClient();
    await withMockPolicyCaps({ maxGasPerTx: 1_000_000n }, async () => {
      // Explicit limits, no bundler: 650k + 500k + 100k = 1.25M > 1M.
      const cfg = makeCfg({
        paymasterVerificationGasLimit: 300_000n,
        paymasterPostOpGasLimit: 650_000n,
        gasLimits: { callGasLimit: 650_000n, verificationGasLimit: 500_000n, preVerificationGas: 100_000n },
      });
      let caught: unknown;
      try {
        await buildSignedUserOp(cfg, mockPublicClientTyped, client, TEST_CALL);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(GasBoundExceededError);
      expect(signs()).toBe(0);
    });
  });

  it('policy-read failure fails closed (no signing on an unverified policy)', async () => {
    mockPolicyReadFails = true;
    try {
      const bundler = mockBundler(FULL_ESTIMATE(350_000n, 550_000n));
      await expect(
        buildSignedUserOp(makeCfg(), mockPublicClientTyped, mockWalletClientTyped, TEST_CALL, bundler),
      ).rejects.toThrow(BundlerError);
    } finally {
      mockPolicyReadFails = false;
    }
  });

  it('assertWithinPolicyCaps rejects an over-cap unsigned op directly', async () => {
    const { op } = await buildUnsignedUserOp(
      makeCfg(),
      mockPublicClientTyped,
      mockWalletClientTyped,
      TEST_CALL,
      mockBundler(FULL_ESTIMATE(350_000n, 550_000n)),
    );
    // Direct unit check: same op, tighter cap — no build/sign involved.
    await withMockPolicyCaps({ maxGasPerTx: 100_000n }, async () => {
      await expect(assertWithinPolicyCaps(makeCfg(), mockPublicClientTyped, op)).rejects.toThrow(
        GasBoundExceededError,
      );
    });
    await expect(assertWithinPolicyCaps(makeCfg(), mockPublicClientTyped, op)).resolves.toBeUndefined();
  });
});
