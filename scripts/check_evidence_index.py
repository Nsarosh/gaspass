#!/usr/bin/env python3
"""Evidence-index completeness gate (CI + local).

Every repo-relative path cited in backticks in EVIDENCE_PACK_INDEX.md
must exist in the tree, and every evidence/ directory must be cited
in the index (reverse completeness: six evidence dirs — incl.
native-funding-live, a counts-manifest source of truth — were
uncited while the forward check passed). External paths (~/... operator-machine
records, URLs, globs) are counted and reported but not checked —
they are labelled external in the index itself. A renamed/moved
evidence file therefore fails CI instead of silently rotting the
index a judge follows.

Usage: python3 scripts/check_evidence_index.py
Exit: 0 = every cited repo path exists, 1 = missing paths.
"""

import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, "EVIDENCE_PACK_INDEX.md")

# Backticked tokens that are not paths (commands, hashes, figures).
NON_PATH_PREFIXES = ("http://", "https://", "~/", "0x", "npm ", "forge ", "./judge")


def main() -> int:
    text = open(INDEX, encoding="utf-8").read()
    tokens = sorted(set(re.findall(r"`([^`]+)`", text)))
    checked, external, missing = 0, 0, []
    for tok in tokens:
        if "/" not in tok or " " in tok or "*" in tok:
            continue
        if tok.startswith(NON_PATH_PREFIXES):
            external += 1
            continue
        # Only tokens that look like repo paths are checked; prose
        # fragments with a slash (e.g. "pause/cancel") are not paths.
        # A token is a path if it carries a file extension, ends in
        # "/", or starts with a known top-level repo directory — the
        # last clause covers extension-less directory citations such
        # as `detector/tests`, which the extension rule alone missed.
        known_top = (
            ".github/", "app/", "contracts/", "deployments/", "detector/",
            "docs/", "evidence/", "reports/", "scripts/", "sdk/",
            "submission-bundle/", "tests/",
        )
        if (
            not re.search(r"\.(md|json|ts|tsx|sol|sh|py|yml|toml|mjs)$", tok)
            and not tok.endswith("/")
            and not tok.startswith(known_top)
        ):
            continue
        checked += 1
        if not os.path.exists(os.path.join(ROOT, tok.rstrip("/"))):
            missing.append(tok)
    evidence_root = os.path.join(ROOT, "evidence")
    uncited = [
        f"evidence/{name}/"
        for name in sorted(os.listdir(evidence_root))
        if os.path.isdir(os.path.join(evidence_root, name))
        and f"`evidence/{name}/`" not in text
        and f"`evidence/{name}/" not in text
    ]
    print(f"Evidence index: {checked} repo paths checked, {external} external/URL tokens skipped")
    if checked == 0:
        # An index that cites nothing checkable must not pass on no
        # evidence (audit-fix S3) — same rule as the forge-lint gate.
        print("Evidence index gate: FAIL — zero repo paths checked (empty or unparseable index)")
        return 1
    if uncited:
        print("Evidence index gate: FAIL — evidence dirs not cited in index:")
        for tok in uncited:
            print(f"  - {tok}")
        return 1
    if missing:
        print("Evidence index gate: FAIL — cited paths missing from tree:")
        for tok in missing:
            print(f"  - {tok}")
        return 1
    print("Evidence index gate: PASS — every cited repo path exists.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
