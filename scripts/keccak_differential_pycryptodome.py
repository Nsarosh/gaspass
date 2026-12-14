#!/usr/bin/env python3
"""Differential test: vendored detector keccak_256 vs pycryptodome
Crypto.Hash.keccak (SECOND independent reference, true Keccak-256).

Faithful recreation of the 8.5.27 inline driver (see
~/workspace/8527-keccak/KECCAK_ROOT_CAUSE_AND_FIX_REPORT.md section 5.4
and logs/differential_vs_pycryptodome_fixed.log). The 8.5.27 run used an
inline heredoc, not a saved script, so this file re-creates it exactly:

  boundary n=0,1,54,55,56,57,134,135,136,137,270,271,272,273: 14 checks
  sweep 0..300 (b'a' * n): 301 checks
  random 40 lengths (seed 20261209, same RNG sequence as
    keccak_differential.py: sorted(random.Random(20261209).sample(range(0,601),40))):
    40 checks
  TOTAL: 355 checks.

Also prints the pycryptodome keccak('') vs SHA3_256('') contrast to prove
the reference is true Keccak-256, not NIST SHA3-256.

Usage: ~/workspace/puzzle-tools/venv/bin/python scripts/keccak_differential_pycryptodome.py
Exit code 0 iff every check matches pycryptodome keccak.
"""
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "detector"))
from keccak import keccak_256  # noqa: E402
from Crypto.Hash import keccak as pyc_keccak  # noqa: E402
from Crypto.Hash import SHA3_256  # noqa: E402


def ref(data: bytes) -> str:
    h = pyc_keccak.new(digest_bits=256)
    h.update(data)
    return "0x" + h.hexdigest()


def main() -> int:
    failures = []
    checked = 0

    print("pycryptodome keccak('') =", ref(b""))
    print("pycryptodome SHA3_256('') =", "0x" + SHA3_256.new(b"").hexdigest(),
          "(NIST SHA3, must DIFFER)")

    # 1. Boundary lengths (same 14 as 8.5.27).
    print("== boundary lengths (b'a' * n) ==")
    for n in [0, 1, 54, 55, 56, 57, 134, 135, 136, 137, 270, 271, 272, 273]:
        data = b"a" * n
        got = "0x" + keccak_256(data).hex()
        want = ref(data)
        ok = got == want
        print(f"  n={n:3d} {'OK' if ok else 'FAIL'} {got}")
        checked += 1
        if not ok:
            failures.append(f"boundary n={n}")

    # 2. Exhaustive sweep 0..300.
    print("== sweep 0..300 (b'a' * n) ==")
    bad = []
    for n in range(0, 301):
        if "0x" + keccak_256(b"a" * n).hex() != ref(b"a" * n):
            bad.append(n)
    checked += 301
    print(f"  checked 301 lengths, mismatches: {bad if bad else 'none'}")
    failures += [f"sweep n={n}" for n in bad]

    # 3. Random lengths + random bytes, seed 20261209 (same sequence as
    #    keccak_differential.py).
    rng = random.Random(20261209)
    rand_lengths = sorted(rng.sample(range(0, 601), 40))
    print(f"== random 40 lengths (seed=20261209) ==")
    print(f"  lengths tested: {rand_lengths}")
    bad = []
    for n in rand_lengths:
        data = bytes(rng.randrange(256) for _ in range(n))
        if "0x" + keccak_256(data).hex() != ref(data):
            bad.append(n)
    checked += len(rand_lengths)
    print(f"  mismatches: {bad if bad else 'none'}")
    failures += [f"random n={n}" for n in bad]

    print(f"SUMMARY: {checked} checks vs pycryptodome Crypto.Hash.keccak, "
          f"failures: {failures if failures else 'none'}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
