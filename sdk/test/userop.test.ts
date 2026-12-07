/**
 * userop.test.ts — paymasterAndData encoding + PackedUserOperation packing
 * (no chain needed).
 *
 * The 84-byte `paymasterAndData` layout is the single most
 * security-relevant encoding in the SDK (the paymaster reverts
 * `InvalidPaymasterData` on anything else), so it is tested byte by
 * byte; `packUserOperation` is tested against the same encoder, so the
 * direct-`handleOps` path cannot drift from the bundler path.
 */
import { describe, expect, it } from 'vitest';
import { concat, pad, toHex, type Hex } from 'viem';
import {
  encodePaymasterAndData,
  encodePaymasterData,
  packUserOperation,
} from '../src/userOp.js';
import type { BundlerUserOperation } from '../src/bundler.js';

const PAYMASTER = '0x1111111111111111111111111111111111111111' as const;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const SENDER = '0x2222222222222222222222222222222222222222' as const;
const FACTORY = '0x3333333333333333333333333333333333333333' as const;

describe('encodePaymasterAndData', () => {
  it('is exactly 84 bytes: paymaster ++ pmVerification (16) ++ pmPostOp (16) ++ policyId (32)', () => {
    const encoded = encodePaymasterAndData(PAYMASTER, 100_000n, 50_000n, POLICY_ID);
    expect(encoded.length).toBe(2 + 84 * 2); // '0x' + 84 bytes hex
    expect(encoded.slice(0, 42).toLowerCase()).toBe(PAYMASTER.toLowerCase());
    expect(encoded.slice(42, 42 + 32)).toBe(pad(toHex(100_000n), { size: 16 }).slice(2));
    expect(encoded.slice(42 + 32, 42 + 64)).toBe(pad(toHex(50_000n), { size: 16 }).slice(2));
    expect(encoded.slice(42 + 64)).toBe(POLICY_ID.slice(2));
  });

  it('encodePaymasterData is just the policyId', () => {
    expect(encodePaymasterData(POLICY_ID)).toBe(POLICY_ID);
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
    paymasterVerificationGasLimit: toHex(100_000n),
    paymasterPostOpGasLimit: toHex(50_000n),
    paymasterData: POLICY_ID,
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

  it('rebuilds paymasterAndData with the same 84-byte encoder', () => {
    const packed = packUserOperation(bundlerOp);
    expect(packed.paymasterAndData).toBe(
      encodePaymasterAndData(PAYMASTER, 100_000n, 50_000n, POLICY_ID),
    );
  });

  it('uses empty initCode for a deployed account (no factory)', () => {
    const { factory: _f, factoryData: _fd, ...deployed } = bundlerOp;
    const packed = packUserOperation(deployed);
    expect(packed.initCode).toBe('0x');
  });
});
