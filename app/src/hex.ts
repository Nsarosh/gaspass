/**
 * hex.ts — dependency-free hex/address/unit helpers for the EAGER
 * bundle path (Round 5 S2, performance).
 *
 * Why this exists: format.ts, query.ts and the Overview charts are in
 * the index chunk, and their only viem value-imports were
 * `formatEther`, `isAddress` and `isHex`. That dragged all of viem
 * (~306 kB vendor chunk shared with React) into the bytes every
 * visitor pays before first paint — including demo mode and the
 * Proof/Developer screens, which never make a chain call. The live
 * adapter, detector feed and lazy screens still use viem from their
 * own lazy chunks; this module keeps the shell honest and light.
 *
 * Semantics are NOT loosened to get there:
 * - formatEtherExact is exact BigInt arithmetic, byte-identical to
 *   viem's formatEther (sign, trailing-zero trim, "0" for zero).
 * - isAddressStrict matches viem's isAddress default (strict): a
 *   mixed-case address must carry a valid EIP-55 checksum, so a
 *   typo'd checksummed address is still rejected instead of silently
 *   inspecting the wrong user. All-lower/all-upper are accepted, as
 *   in viem. That needs Keccak-256, implemented below (BigInt lanes,
 *   ~60 lines) and differentially tested against viem in
 *   hex.test.ts — viem is a test-only oracle here, never imported
 *   by shipped eager code.
 * - isHexString matches viem's isHex for string input.
 */

/* ---------------- Keccak-256 (EIP-55 checksum only) ---------------- */

const MASK64 = (1n << 64n) - 1n;

/** Round constants for Keccak-f[1600]. */
const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an,
  0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an,
  0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n,
  0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

/** Rotation offsets r[x][y], flattened as [x + 5*y]. */
const ROT = [
  0, 1, 62, 28, 27,
  36, 44, 6, 55, 20,
  3, 10, 43, 25, 39,
  41, 45, 15, 21, 8,
  18, 2, 61, 56, 14,
];

/** Pi permutation target lane for lane [x + 5*y]. */
const PI = [
  0, 10, 20, 5, 15,
  16, 1, 11, 21, 6,
  7, 17, 2, 12, 22,
  23, 8, 18, 3, 13,
  14, 24, 9, 19, 4,
];

function rotl(v: bigint, n: number): bigint {
  if (n === 0) return v;
  const b = BigInt(n);
  return ((v << b) | (v >> (64n - b))) & MASK64;
}

function keccakF(state: bigint[]): void {
  for (let round = 0; round < 24; round += 1) {
    // Theta
    const c: bigint[] = [];
    for (let x = 0; x < 5; x += 1) {
      c[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
    }
    for (let x = 0; x < 5; x += 1) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 5; y += 1) state[x + 5 * y] ^= d;
    }
    // Rho + Pi
    const b: bigint[] = new Array<bigint>(25).fill(0n);
    for (let i = 0; i < 25; i += 1) b[PI[i]] = rotl(state[i], ROT[i]);
    // Chi
    for (let y = 0; y < 5; y += 1) {
      for (let x = 0; x < 5; x += 1) {
        state[x + 5 * y] =
          b[x + 5 * y] ^ (~b[((x + 1) % 5) + 5 * y] & b[((x + 2) % 5) + 5 * y]);
        state[x + 5 * y] &= MASK64;
      }
    }
    // Iota
    state[0] ^= RC[round];
  }
}

/** Keccak-256 of an ASCII string, as lowercase hex without 0x.
 *  Exported for the differential test; shipped use is the EIP-55
 *  checksum of a 40-char lowercase address. */
export function keccak256AsciiHex(input: string): string {
  const rate = 136; // bytes, for 256-bit output / 512-bit capacity
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) bytes.push(input.charCodeAt(i) & 0xff);
  // pad10*1 with Keccak domain suffix 0x01 (not SHA3's 0x06). When
  // the suffix lands in the block's last byte (input length % rate
  // === rate - 1) the final pad bit shares that byte (0x81) instead
  // of opening a new block — the A-Z audit found the naive form
  // hashed 135/271-byte inputs wrong (differential vs viem).
  if (bytes.length % rate === rate - 1) {
    bytes.push(0x81);
  } else {
    bytes.push(0x01);
    while (bytes.length % rate !== rate - 1) bytes.push(0x00);
    bytes.push(0x80);
  }
  const state: bigint[] = new Array<bigint>(25).fill(0n);
  for (let block = 0; block < bytes.length; block += rate) {
    for (let i = 0; i < rate; i += 1) {
      const lane = Math.floor(i / 8);
      state[lane] ^= BigInt(bytes[block + i]) << BigInt(8 * (i % 8));
    }
    keccakF(state);
  }
  let out = '';
  for (let i = 0; i < 32; i += 1) {
    const byte = Number((state[Math.floor(i / 8)] >> BigInt(8 * (i % 8))) & 0xffn);
    out += byte.toString(16).padStart(2, '0');
  }
  return out;
}

/* ---------------- Validators (viem-compatible) ---------------- */

/** viem isHex (string input): 0x-prefixed, even/any hex body.
 *  viem accepts '0x' alone and odd-length bodies; callers that need
 *  an exact byte length check .length separately (query.ts does). */
export function isHexString(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && /^0x[0-9a-fA-F]*$/.test(value);
}

/** viem isAddress default (strict EIP-55 for mixed case). */
export function isAddressStrict(value: unknown): value is `0x${string}` {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(value)) return false;
  const body = value.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return true;
  const hash = keccak256AsciiHex(body.toLowerCase());
  for (let i = 0; i < 40; i += 1) {
    const ch = body[i];
    const isLetter = /[a-fA-F]/.test(ch);
    if (!isLetter) continue;
    const shouldBeUpper = parseInt(hash[i], 16) >= 8;
    if (shouldBeUpper !== (ch === ch.toUpperCase())) return false;
  }
  return true;
}

/* ---------------- Unit formatting (viem-compatible) ---------------- */

/** Exact wei -> ether decimal string, identical to viem formatEther:
 *  no exponent, fraction trimmed of trailing zeros, "0" for zero,
 *  leading "-" for negatives. BigInt only — no float anywhere. */
export function formatEtherExact(value: bigint): string {
  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  const whole = magnitude / 10n ** 18n;
  const fraction = (magnitude % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  const body = fraction ? `${whole.toString()}.${fraction}` : whole.toString();
  return negative ? `-${body}` : body;
}
