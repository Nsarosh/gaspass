#!/usr/bin/env python3
"""T2 — ERC-7562 TIMESTAMP opcode-trace scan (Phase 8.3).

For every production contract this script:

1. disassembles the COMPILED runtime bytecode with `cast disassemble`
   and counts real TIMESTAMP (0x42) opcodes (ground truth — a
   source grep alone cannot prove what the deployed code executes);
2. greps the SOURCES for `block.timestamp` code occurrences, with the
   enclosing function for each;
3. classifies every occurrence through CLASSIFICATION, keyed by
   (file, enclosing function). Any occurrence that is NOT in the table
   fails the script (exit 1) — a new TIMESTAMP use must be classified
   deliberately before it can land;
4. cross-checks per-contract opcode count == source token count
   (each source use compiles to exactly one TIMESTAMP opcode) and
   fails on mismatch.

Dispositions:
  EXECUTION   — state-changing admin/settlement/recording path. Never
                executed inside `validatePaymasterUserOp` simulation.
  ADVISORY    — view-only helper, or an entry point that is never
                simulated by a bundler (`evaluateSponsorship`). Never
                on the validation path.
  VALIDATION-LEGACY-R1  — TIMESTAMP executes in validation ONLY on the
                legacy 84-byte paymasterData path, and only while the
                migration flag is true. The new 116-byte path executes
                no TIMESTAMP. Disappears when the flag flips.
  (Phase 8.4: the former VALIDATION-RESIDUE-R4 — `GasStreamController.
  _accruedTotal` — is GONE. `accruedQuota` now reads only the stored
  checkpoint; `_accruedTotal` runs only from execution-phase
  `checkpointStream` / `cancelStream` and is classified EXECUTION.)

Usage:  python3 scripts/erc7562_timestamp_scan.py [--no-build]
Exit 0 = every TIMESTAMP accounted for; exit 1 = unclassified use or
count mismatch. This is a SCAN, not a proof of safe-mode compliance:
it names every TIMESTAMP the validation path can execute; the live
safe-mode verdict still needs a Debug-API tracer (design T13).
"""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTRACTS_DIR = ROOT / "contracts"
OUT_DIR = ROOT / "out"

# contract -> artifact file (out/<File>.sol/<Contract>.json)
CONTRACTS = {
    "GasPassRegistry": "GasPassRegistry.sol/GasPassRegistry.json",
    "GasPassNFT": "GasPassNFT.sol/GasPassNFT.json",
    "GasPassPaymaster": "GasPassPaymaster.sol/GasPassPaymaster.json",
    "GasStreamController": "GasStreamController.sol/GasStreamController.json",
    "SelfDefendingController": "SelfDefendingController.sol/SelfDefendingController.json",
    "SponsorshipReservation": "SponsorshipReservation.sol/SponsorshipReservation.json",
    "TrustRegistry": "TrustRegistry.sol/TrustRegistry.json",
}

# (source file, enclosing function) -> (disposition, note)
CLASSIFICATION = {
    ("GasPassRegistry.sol", "createPolicy"): ("EXECUTION", "admin tx; validates policy at creation"),
    ("GasPassRegistry.sol", "activatePolicy"): ("EXECUTION", "admin tx; expiry check at activation"),
    ("GasPassRegistry.sol", "updatePolicy"): ("EXECUTION", "admin tx; validates updated policy"),
    ("GasPassRegistry.sol", "authorizeUser"): ("EXECUTION", "admin tx; rejects expiry in the past"),
    ("GasPassRegistry.sol", "isAuthorized"): ("ADVISORY", "time-aware helper; validation uses the stored granted flag"),
    ("GasPassRegistry.sol", "isPolicyActive"): ("ADVISORY", "time-aware helper; validation uses isPolicyActiveStored"),
    ("GasPassRegistry.sol", "rollover"): ("EXECUTION", "permissionless epoch advance (day)"),
    ("GasPassRegistry.sol", "rolloverWindow"): ("EXECUTION", "permissionless epoch advance (window)"),
    ("GasPassRegistry.sol", "rolloverHour"): ("EXECUTION", "permissionless epoch advance (hour)"),
    ("GasPassNFT.sol", "isExpired"): ("EXECUTION/ADVISORY", "view; NFT transfer hook + advisory reads; never validation"),
    ("SelfDefendingController.sol", "recordFailure"): ("EXECUTION", "postOp/recording path; minute bucket"),
    ("SelfDefendingController.sol", "recordSpend"): ("EXECUTION", "postOp/recording path; minute bucket"),
    ("SelfDefendingController.sol", "getSpendRate"): ("ADVISORY", "monitoring view; minute bucket"),
    ("SelfDefendingController.sol", "getFailureRate"): ("ADVISORY", "monitoring view; minute bucket"),
    ("SelfDefendingController.sol", "_trip"): ("EXECUTION", "circuit-breaker trip; records trip time"),
    ("GasStreamController.sol", "pauseStream"): ("EXECUTION", "admin tx; records pause start"),
    ("GasStreamController.sol", "unpauseStream"): ("EXECUTION", "admin tx; settles paused duration"),
    ("GasStreamController.sol", "checkpointStream"): ("EXECUTION", "Phase 8.4: permissionless checkpoint tx; materialises accrued quota; never validation"),
    ("GasStreamController.sol", "_materializeCheckpoint"): ("EXECUTION", "Phase 8.4: internal checkpoint write; called only from checkpointStream/cancelStream"),
    ("GasStreamController.sol", "_accruedTotal"): ("EXECUTION", "Phase 8.4: live wall-clock computation; called ONLY from execution-phase checkpointStream/cancelStream — never from accruedQuota/validation"),
    ("GasPassPaymaster.sol", "evaluateSponsorship"): ("ADVISORY", "advisory only; never simulated by a bundler"),
    ("GasPassPaymaster.sol", "_packValidationData"): ("VALIDATION-LEGACY-R1", "legacy 84-byte path ONLY, flag-gated; new 116-byte path executes no TIMESTAMP"),
    ("TrustRegistry.sol", "recordOutcome"): ("EXECUTION", "recording path; hour bucket"),
    ("TrustRegistry.sol", "recordViolation"): ("EXECUTION", "recording path; day bucket"),
    ("TrustRegistry.sol", "explainTrust"): ("ADVISORY", "monitoring view; hour/day buckets"),
    ("TrustRegistry.sol", "getSpendThisHour"): ("ADVISORY", "monitoring view; hour bucket"),
    ("TrustRegistry.sol", "getFailuresThisHour"): ("ADVISORY", "monitoring view; hour bucket"),
    ("TrustRegistry.sol", "getQuotaExhaustionsToday"): ("ADVISORY", "monitoring view; day bucket"),
    ("SponsorshipReservation.sol", "reserve"): ("EXECUTION", "execution tx; expiry + createdAt"),
    ("SponsorshipReservation.sol", "releaseExpired"): ("EXECUTION", "monitor sweep; absolute expiry"),
    ("SponsorshipReservation.sol", "isActive"): ("ADVISORY", "monitor view; absolute expiry"),
}


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(f"FAILED: {' '.join(cmd)}\n{r.stdout}\n{r.stderr}", file=sys.stderr)
        sys.exit(1)
    return r.stdout


def find_cast():
    for cand in [Path.home() / ".foundry/bin/cast", "cast"]:
        try:
            subprocess.run([str(cand), "--version"], capture_output=True, check=True)
            return str(cand)
        except Exception:
            continue
    print("cast not found (expected ~/.foundry/bin/cast)", file=sys.stderr)
    sys.exit(1)


def strip_metadata(bytecode_hex):
    """Strip the trailing CBOR metadata hash before disassembly.

    The deployed bytecode ends with `<code><metadata><2-byte length>`.
    The metadata bytes are DATA, not code: a linear disassembly of the
    metadata region can mis-decode a hash byte as an opcode — including
    a spurious TIMESTAMP. (Phase 8.4: the paymaster's metadata hash
    changed with the P1 edits and produced exactly such a phantom
    TIMESTAMP at 0x56d1, inside metadata starting at 0x56c5, while the
    real code has only 2.) The last two bytes encode the metadata
    length; cut there. If the length is implausible, keep the full
    bytecode rather than guessing.
    """
    raw = bytecode_hex[2:] if bytecode_hex.startswith("0x") else bytecode_hex
    b = bytes.fromhex(raw)
    if len(b) < 3:
        return bytecode_hex
    meta_len = int.from_bytes(b[-2:], "big")
    if 0 < meta_len < len(b) - 2:
        return "0x" + b[: len(b) - 2 - meta_len].hex()
    return bytecode_hex


def disassembly_timestamp_count(cast, bytecode_hex):
    bytecode_hex = strip_metadata(bytecode_hex)
    out = run([cast, "disassemble", bytecode_hex])
    offsets = [line.split(":")[0] for line in out.splitlines() if "TIMESTAMP" in line]
    return len(offsets), offsets


def source_occurrences():
    """Yield (file, line, function, code) for every `block.timestamp`
    token in code (// comments stripped)."""
    found = []
    for path in sorted(CONTRACTS_DIR.glob("*.sol")):
        lines = path.read_text().splitlines()
        cur_fn = "<top-level>"
        for i, raw in enumerate(lines, 1):
            code = raw.split("//")[0]
            m = re.search(r"\bfunction\s+(\w+)\s*\(", code)
            if m:
                cur_fn = m.group(1)
            n = code.count("block.timestamp")
            for _ in range(n):
                found.append((path.name, i, cur_fn, code.strip()))
    return found


def main():
    no_build = "--no-build" in sys.argv
    if not no_build:
        print("== forge build ==")
        run(["forge", "build", "--quiet"])
    cast = find_cast()

    print("== bytecode TIMESTAMP opcode counts (cast disassemble) ==")
    opcode_counts = {}
    for contract, artifact in sorted(CONTRACTS.items()):
        data = json.loads((OUT_DIR / artifact).read_text())
        bytecode = data["deployedBytecode"]["object"]
        count, offsets = disassembly_timestamp_count(cast, bytecode)
        opcode_counts[contract] = count
        print(f"  {contract:26s} {count} TIMESTAMP opcode(s) at {offsets}")

    print("== source occurrences + classification ==")
    occurrences = source_occurrences()
    errors = []
    by_contract = {}
    for fname, line, fn, code in occurrences:
        contract = fname[:-4]  # GasPassRegistry.sol -> GasPassRegistry
        by_contract[contract] = by_contract.get(contract, 0) + 1
        key = (fname, fn)
        if key not in CLASSIFICATION:
            errors.append(f"UNCLASSIFIED: {fname}:{line} in {fn}(): {code}")
            print(f"  !! {fname}:{line} {fn}(): UNCLASSIFIED — {code}")
            continue
        disp, note = CLASSIFICATION[key]
        print(f"  {fname}:{line} {fn}(): [{disp}] {note}")

    print("== cross-check: opcode count vs source token count ==")
    for contract in sorted(CONTRACTS):
        op = opcode_counts.get(contract, 0)
        src = by_contract.get(contract, 0)
        status = "OK" if op == src else "MISMATCH"
        print(f"  {contract:26s} bytecode={op} source={src} {status}")
        if op != src:
            errors.append(
                f"{contract}: bytecode TIMESTAMP count ({op}) != source token count ({src})"
            )

    print("== validation-path residue (the only TIMESTAMPs validation can execute) ==")
    for fname, line, fn, code in occurrences:
        disp, _ = CLASSIFICATION.get((fname, fn), ("?", ""))
        if disp.startswith("VALIDATION"):
            print(f"  {fname}:{line} {fn}(): [{disp}] {code}")

    if errors:
        print(f"\nFAILED with {len(errors)} error(s):")
        for e in errors:
            print(f"  - {e}")
        sys.exit(1)
    print(
        f"\nOK: {len(occurrences)} source occurrence(s) across "
        f"{len(CONTRACTS)} contracts, all classified; bytecode counts match."
    )


if __name__ == "__main__":
    main()
