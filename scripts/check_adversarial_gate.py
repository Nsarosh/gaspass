#!/usr/bin/env python3
"""Adversarial-suite CI gate with honest expected-fail handling.

Runs the full detector adversarial suite
(`python3 -m unittest discover -s detector/tests_adversarial`, which
includes the Anvil-backed real-paymaster tests — forge/anvil/cast must
be on PATH) and enforces the documented baseline instead of the raw
unittest exit code:

  * Baseline (2026-12-11, Candidate B): 85 tests, 83 passing, exactly
    2 failures — the documented expected-fail findings F3 (2 of 3
    fallback events unshipped on-chain) and F7 (mid-plan floor/trunc
    divergence when delta > H). See detector/tests_adversarial/README.md.
  * This gate FAILS on any regression beyond F3/F7: a new failure, any
    error, any skipped test (a skip would silently shrink coverage,
    e.g. if anvil were missing), fewer than 85 tests discovered, or
    unparseable output.
  * If F3 and/or F7 start passing (finding fixed), the gate still
    passes but prints a notice: update the baseline here and in
    README.md / detector/tests_adversarial/README.md in the same
    commit so the disclosure stays exact. An expected-fail that
    silently turns green must not stay documented as failing.

Usage: python3 scripts/check_adversarial_gate.py
Exit: 0 = baseline held (or improved), 1 = regression / broken run.
"""

import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MIN_RAN = 85
EXPECTED_FAILURES = {
    "test_f3_unshipped_events_have_no_onchain_definition",
    "test_f7_mid_diverges_when_delta_gt_halt_odd",
}


def main() -> int:
    proc = subprocess.run(
        [sys.executable, "-m", "unittest", "discover",
         "-s", "detector/tests_adversarial", "-v"],
        cwd=ROOT, capture_output=True, text=True,
    )
    log = proc.stdout + proc.stderr
    # Full log first: CI must show exactly what ran, never a summary only.
    print(log)

    ran_match = re.search(r"^Ran (\d+) tests? in ", log, re.MULTILINE)
    failures = set(re.findall(r"^FAIL: (\w+) \(", log, re.MULTILINE))
    errors = set(re.findall(r"^ERROR: (\w+) \(", log, re.MULTILINE))
    skipped_match = re.search(r"skipped=(\d+)", log)
    skipped = int(skipped_match.group(1)) if skipped_match else 0

    problems = []
    if ran_match is None:
        problems.append("no 'Ran N tests' summary found — suite crashed "
                        "before finishing or output format changed")
        ran = 0
    else:
        ran = int(ran_match.group(1))
        if ran < MIN_RAN:
            problems.append(
                f"only {ran} tests discovered, baseline is {MIN_RAN} — "
                "coverage shrank (deleted/renamed test file?)")
    if errors:
        problems.append(f"errors (never expected): {sorted(errors)}")
    if skipped:
        problems.append(
            f"{skipped} skipped test(s) — skips silently shrink coverage "
            "(is anvil/forge/cast on PATH?)")
    regressions = failures - EXPECTED_FAILURES
    if regressions:
        problems.append(
            f"new failures beyond documented F3/F7: {sorted(regressions)}")
    # unittest exits 1 when the 2 expected failures occur; that alone is
    # not a gate failure. Any other non-zero with no parsed cause is.
    if proc.returncode not in (0, 1):
        problems.append(f"unittest exit code {proc.returncode} (0 or 1 expected)")

    passed = ran - len(failures) - len(errors) - skipped
    print(f"Adversarial gate: ran={ran} passed={passed} "
          f"failures={sorted(failures)} errors={sorted(errors)} "
          f"skipped={skipped} (unittest exit {proc.returncode})")
    print("Baseline: 85 ran / 83 passed / failures exactly {F3, F7} / "
          "0 errors / 0 skipped.")

    fixed = EXPECTED_FAILURES - failures
    if fixed and not problems:
        print(f"NOTICE: expected-fail finding(s) now pass: {sorted(fixed)}. "
              "Update the baseline in scripts/check_adversarial_gate.py, "
              "README.md and detector/tests_adversarial/README.md.")

    if problems:
        print("Adversarial gate: FAIL")
        for p in problems:
            print(f"  - {p}")
        return 1
    print("Adversarial gate: PASS (no regression beyond documented F3/F7)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
