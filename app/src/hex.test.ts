/**
 * hex.test.ts — differential tests for src/hex.ts against viem.
 * viem is the oracle here (test-only import): the eager bundle no
 * longer ships viem, so these assertions are what guarantees the
 * local formatEther/EIP-55/hex semantics did not loosen.
 *   node src/hex.test.ts
 */
import { formatEther, isAddress, isHex, keccak256, toHex } from 'viem';
import {
  formatEtherExact,
  isAddressStrict,
  isHexString,
  keccak256AsciiHex,
} from './hex.ts';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL: ${name}`);
  }
}

/* Keccak-256 known vectors + differential vs viem. */
check('keccak("") known vector',
  keccak256AsciiHex('') ===
    'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
check('keccak("abc") known vector',
  keccak256AsciiHex('abc') ===
    '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
// Lengths 135/271 pin the pad10*1 edge (suffix in the block's last
// byte, 0x81) — A-Z audit regression; 134/136/272 bracket it.
for (const s of ['a', '52908400098527886e0f7030069857d2e4169ee7', 'x'.repeat(200),
  'a'.repeat(134), 'a'.repeat(135), 'a'.repeat(136), 'a'.repeat(271), 'a'.repeat(272)]) {
  check(`keccak differential len=${s.length}`,
    `0x${keccak256AsciiHex(s)}` === keccak256(toHex(s)));
}

/* formatEther differential: zero, dust, negatives, huge, trailing. */
const amounts = [
  0n, 1n, -1n, 10n ** 18n, 15n * 10n ** 17n, -15n * 10n ** 17n,
  1234567890123456789n, -1234567890123456789n,
  2n ** 256n - 1n, -(2n ** 255n), 1000000000000000001n,
  42000000000000000000n, 7n * 10n ** 14n,
];
for (const v of amounts) {
  check(`formatEtherExact(${v}) === viem`, formatEtherExact(v) === formatEther(v));
}

/* isAddress differential: EIP-55 spec vectors + corruptions. */
const addresses = [
  '0x52908400098527886E0F7030069857D2E4169EE7', // EIP-55 checksummed
  '0x8617E340B3D01FA5F11F306F4090FD50E238070D',
  '0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe',
  '0x27b1fdb04752bbc536007a920d24acb045561c26', // all lower
  '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
  '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
  '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
  '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb',
  '0x52908400098527886e0f7030069857d2e4169ee7', // lower of checksummed
  '0x52908400098527886E0F7030069857D2E4169EE7'.toUpperCase().replace('0X', '0x'),
  // Corrupted checksum: one letter's case flipped.
  '0x52908400098527886e0F7030069857D2E4169EE7',
  '0xde0b295669a9FD93d5F28D9Ec85E40f4cb697BAe',
  '0x123', '0xZZ908400098527886E0F7030069857D2E4169EE7',
  '52908400098527886E0F7030069857D2E4169EE7', '', '0x',
];
for (const a of addresses) {
  check(`isAddressStrict(${a}) === viem isAddress`,
    isAddressStrict(a) === isAddress(a as `0x${string}`));
}
check('non-string address rejected', !isAddressStrict(42) && !isAddressStrict(null));

/* isHex differential. */
for (const h of ['0x', '0x0', '0xabc', '0xABCDEF', '0xg', 'abc', '', '0X12']) {
  check(`isHexString(${JSON.stringify(h)}) === viem isHex`,
    isHexString(h) === isHex(h as `0x${string}`));
}
check('non-string hex rejected', !isHexString(12) && !isHexString(undefined));

console.log(`hex: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} hex test(s) failed`);
