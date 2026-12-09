"""Pure-Python Keccak-256 (FIPS-202 padding variant used by Ethereum).

The detector needs event topic0 values (keccak256 of the canonical event
signature). The standard library has hashlib.sha3_256, but that is NIST
SHA-3 (different domain-separation padding) and does NOT match Ethereum's
Keccak-256, so it cannot be used here. This module implements Keccak-f[1600]
directly, with no third-party dependency.

Verified against `cast keccak` and the empty-string test vector
c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470
(see tests/test_detector.py::TestKeccak).
"""

_MASK64 = (1 << 64) - 1

# Rotation offsets r[x][y]
_R = [
    [0, 36, 3, 41, 18],
    [1, 44, 10, 45, 2],
    [62, 6, 43, 15, 61],
    [28, 55, 25, 21, 56],
    [27, 20, 39, 8, 14],
]

# Round constants
_RC = [
    0x0000000000000001, 0x0000000000008082, 0x800000000000808A,
    0x8000000080008000, 0x000000000000808B, 0x0000000080000001,
    0x8000000080008081, 0x8000000000008009, 0x000000000000008A,
    0x0000000000000088, 0x0000000080008009, 0x000000008000000A,
    0x000000008000808B, 0x800000000000008B, 0x8000000000008089,
    0x8000000000008003, 0x8000000000008002, 0x8000000000000080,
    0x000000000000800A, 0x800000008000000A, 0x8000000080008081,
    0x8000000000008080, 0x0000000080000001, 0x8000000080008008,
]


def _rotl(x: int, n: int) -> int:
    return ((x << n) | (x >> (64 - n))) & _MASK64 if n else x & _MASK64


def _keccak_f1600(state):
    # state: list of 25 lanes, indexed [x + 5*y]
    for rnd in range(24):
        # Theta
        c = [state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20]
             for x in range(5)]
        d = [c[(x + 4) % 5] ^ _rotl(c[(x + 1) % 5], 1) for x in range(5)]
        for x in range(5):
            for y in range(5):
                state[x + 5 * y] ^= d[x]
        # Rho + Pi
        b = [0] * 25
        for x in range(5):
            for y in range(5):
                b[y + 5 * ((2 * x + 3 * y) % 5)] = _rotl(state[x + 5 * y], _R[x][y])
        # Chi
        for x in range(5):
            for y in range(5):
                state[x + 5 * y] = (
                    b[x + 5 * y] ^ ((~b[((x + 1) % 5) + 5 * y]) & b[((x + 2) % 5) + 5 * y])
                ) & _MASK64
        # Iota
        state[0] ^= _RC[rnd]
    return state


def keccak_256(data: bytes) -> bytes:
    """Keccak-256 digest of `data` (Ethereum variant, rate 1088, suffix 0x01)."""
    rate = 136  # bytes per block for Keccak-256
    state = [0] * 25
    # Absorb full blocks
    offset = 0
    while offset + rate <= len(data):
        block = data[offset:offset + rate]
        for i in range(rate // 8):
            state[i] ^= int.from_bytes(block[i * 8:(i + 1) * 8], "little")
        _keccak_f1600(state)
        offset += rate
    # Pad the final block with pad10*1: 0x01, then zeros, then 0x80 in the
    # last byte of the final block (Keccak padding, NOT NIST SHA-3 0x06).
    # Edge case (S4-F1): when the remainder is exactly rate-1 bytes, the
    # 0x01 delimiter lands in the LAST byte of the block, so the 0x80 bit
    # must be OR-ed into that same byte (0x81) -- NOT appended as a second
    # block. The old loop padded to a second block and the absorb loop
    # below only reads the first block, so the 0x80 terminator was silently
    # dropped and the digest was wrong for lengths = 135 (mod 136).
    tail = bytearray(data[offset:])
    tail.append(0x01)
    while len(tail) % rate != 0:
        tail.append(0x00)
    tail[-1] |= 0x80
    assert len(tail) == rate, "keccak padding must produce exactly one block"
    for i in range(rate // 8):
        state[i] ^= int.from_bytes(bytes(tail[i * 8:(i + 1) * 8]), "little")
    _keccak_f1600(state)
    # Squeeze 32 bytes
    out = b"".join(state[i].to_bytes(8, "little") for i in range(4))
    return out


def keccak_hex(data: bytes) -> str:
    return "0x" + keccak_256(data).hex()
