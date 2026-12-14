#!/usr/bin/env python3
"""Phase 8.5.13 proof-ledger recount (Sergeant 3).

Durable in-repo copy of the Closer 12 coordinator's independent recount
(~/workspace/cl12-recount.py), extended with the 8.5.12 and 8.5.13 deltas.

Method: parse the COMPLETE master ledger tables in
docs/archive/PHASE_8_5_9_PROOF_LEDGER_UPDATE.md sections 4.1-4.4 (the last file
carrying complete tables), expand grouped ID cells and numeric ranges,
count by leading status token (counting rule §1: one row = one
obligation, one unique ID, one status; status is the leading status
token; channel inventory items CH-1..CH-48 are NOT proof obligations and
are NEVER folded into obligation totals), then apply the per-phase
deltas in order and compare against each phase's claimed headline.

Deltas applied (each asserted against the parsed rows before applying):
  8.5.10: CHG-13 C -> P (test-backed).
  8.5.11: no letter moves (F-S1-1 flag OPEN -> ACCEPTED is a flag, not
          a letter move; D-3..D-6 adoptions are decisions, not proofs).
  8.5.12: +6 new PROVEN finding rows C12-01..C12-06 (Closer 12).
  8.5.13 (Sergeant 3 ONLY): C12-02 P -> D (drift fixed + guarded),
          C12-06 P -> D (spec form deleted + re-derivation delivered),
          N-CFG-3 NP -> C (re-derivation delivered, conditional on the
          preconditions in docs/D3_REDERIVATION_8_5_13.md §9).
          Sergeants 1-2 moves (CH-48/C12-03, CH-43/C12-04, CH-10/C12-05,
          C12-01) are NOT applied here — the coordinator merges them.
          If any of those rows move, apply the same arithmetic
          (P->D: P-1, D+1; NP->C: NP-1, C+1; C->P: C-1, P+1).

Usage: python3 scripts/recount_ledger.py  (run from the repo root)
Exit code 0 iff every claimed headline reproduces exactly.
"""
import re
import sys
from collections import Counter

LEDGER = "docs/archive/PHASE_8_5_9_PROOF_LEDGER_UPDATE.md"

STATUS_TOKENS = {"P", "C", "NP", "R", "S", "D"}


def clean(s):
    return re.sub(r"[*_`]", "", s).strip()


def leading_status(cell):
    c = clean(cell)
    m = re.match(r"([A-Z]+)", c)
    if not m or m.group(1) not in STATUS_TOKENS:
        raise ValueError(f"unparsable status cell: {cell!r}")
    return m.group(1)


def expand_ids(cell):
    """Expand 'S-1, S-2, S-4' and 'W-1…W-5, W-11, W-12' into individual IDs."""
    ids = []
    for tok in clean(cell).split(","):
        tok = tok.strip()
        if not tok:
            continue
        # Only ellipsis / en-dash / em-dash / "..." denote a range; a plain
        # hyphen is part of an ID (e.g. "B2-1" is one row, not a range).
        m = re.match(r"^(.+?)(?:…|\.\.\.|–|—)(.+)$", tok)
        if m and re.search(r"\d+$", m.group(1)) and re.search(r"^\D*\d+$", m.group(2)):
            left, right = m.group(1), m.group(2)
            lm = re.match(r"^(.*?)(\d+)$", left)
            rm = re.match(r"^(.*?)(\d+)$", right)
            prefix = lm.group(1)
            a, b = int(lm.group(2)), int(rm.group(2))
            if rm.group(1) not in ("", prefix):
                raise ValueError(f"range prefix mismatch: {tok!r}")
            if b < a:
                raise ValueError(f"reversed range: {tok!r}")
            ids.extend(f"{prefix}{i}" for i in range(a, b + 1))
        else:
            ids.append(tok)
    return ids


def parse_section(lines, start_pat, end_pat):
    """Yield table-row cells between start_pat and end_pat headers."""
    in_sec = False
    for ln in lines:
        if re.match(start_pat, ln):
            in_sec = True
            continue
        if in_sec and re.match(end_pat, ln):
            break
        if not in_sec:
            continue
        if not ln.startswith("|"):
            continue
        cells = [c.strip() for c in ln.strip().strip("|").split("|")]
        if len(cells) < 2:
            continue
        if cells[0].lower() in ("id", "---") or set(cells[0]) <= {"-", " "}:
            continue
        if re.match(r"^:?-{2,}", cells[0]):
            continue
        yield cells


def count_section(lines, start_pat, end_pat, status_col):
    counter = Counter()
    status_by_id = {}
    for cells in parse_section(lines, start_pat, end_pat):
        if len(cells) <= status_col:
            continue
        status = leading_status(cells[status_col])
        for _id in expand_ids(cells[0]):
            counter[status] += 1
            if _id in status_by_id:
                raise ValueError(f"duplicate id {_id!r} in master tables")
            status_by_id[_id] = status
    return counter, status_by_id


def fmt(counter):
    n = sum(counter.values())
    return (f"{n} ids  P {counter['P']} / C {counter['C']} / "
            f"NP {counter['NP']} / R {counter['R']} / "
            f"S {counter['S']} / D {counter['D']}")


def check(name, counter, claimed):
    ok = (sum(counter.values()) == claimed["n"]
          and all(counter[k] == v for k, v in claimed.items() if k != "n"))
    print(f"{name}: {fmt(counter)}  "
          f"[claimed P {claimed['P']}/C {claimed['C']}/NP {claimed['NP']}/"
          f"R {claimed['R']}/S {claimed['S']}/D {claimed['D']} "
          f"({claimed['n']} ids)] -> {'REPRODUCED EXACTLY' if ok else 'MISMATCH — investigate'}")
    return ok


def main():
    with open(LEDGER) as f:
        lines = f.read().splitlines()

    # §4.1: | ID | Status | Δ | Note | -> status col 1
    c41, ids41 = count_section(lines, r"^### 4\.1 ", r"^### 4\.2 ", 1)
    # §4.2: same layout
    c42, ids42 = count_section(lines, r"^### 4\.2 ", r"^### 4\.3 ", 1)
    # §4.3: same layout
    c43, ids43 = count_section(lines, r"^### 4\.3 ", r"^### 4\.4 ", 1)
    # §4.4: two tables, | ID | Change/Item | Status | Evidence | -> status col 2
    c44, ids44 = count_section(lines, r"^### 4\.4 ", r"^## 5\. ", 2)

    total = Counter()
    for c in (c41, c42, c43, c44):
        total.update(c)
    status_by_id = {}
    for d in (ids41, ids42, ids43, ids44):
        status_by_id.update(d)

    print(f"§4.1 Baseline-89: {fmt(c41)}")
    print(f"§4.2 Annex A:    {fmt(c42)}")
    print(f"§4.3 Annex B:    {fmt(c43)}")
    print(f"§4.4 Annex C:    {fmt(c44)}")

    all_ok = True
    all_ok &= check("TOTAL 8.5.9", total,
                    {"n": 160, "P": 57, "C": 50, "NP": 14, "R": 17, "S": 13, "D": 9})

    # --- 8.5.10 delta: CHG-13 C -> P ---
    assert status_by_id.get("CHG-13") == "C", "CHG-13 must be C in §4.4 before the 8.5.10 delta"
    t = Counter(total)
    t["C"] -= 1
    t["P"] += 1
    all_ok &= check("After 8.5.10 delta (CHG-13 C->P)", t,
                    {"n": 160, "P": 58, "C": 49, "NP": 14, "R": 17, "S": 13, "D": 9})

    # --- 8.5.11 delta: no letter moves ---
    all_ok &= check("After 8.5.11 delta (no letter moves)", t,
                    {"n": 160, "P": 58, "C": 49, "NP": 14, "R": 17, "S": 13, "D": 9})

    # --- 8.5.12 delta: +6 new PROVEN finding rows C12-01..C12-06 ---
    for row in ("C12-01", "C12-02", "C12-03", "C12-04", "C12-05", "C12-06"):
        assert row not in status_by_id, f"{row} must not exist in the 8.5.9 master tables"
        status_by_id[row] = "P"
        t["P"] += 1
    all_ok &= check("After 8.5.12 delta (+6 P rows C12-01..C12-06)", t,
                    {"n": 166, "P": 64, "C": 49, "NP": 14, "R": 17, "S": 13, "D": 9})

    # --- 8.5.13 delta (Sergeant 3 ONLY) ---
    assert status_by_id.get("N-CFG-3") == "NP", "N-CFG-3 must be NP before the 8.5.13 delta"
    assert status_by_id.get("C12-02") == "P", "C12-02 must be P before the 8.5.13 delta"
    assert status_by_id.get("C12-06") == "P", "C12-06 must be P before the 8.5.13 delta"
    status_by_id["N-CFG-3"] = "C"   # re-derivation delivered, conditional (§9 of the derivation doc)
    t["NP"] -= 1
    t["C"] += 1
    status_by_id["C12-02"] = "D"    # drift fixed at source + 50-op guard + record correction
    t["P"] -= 1
    t["D"] += 1
    status_by_id["C12-06"] = "D"    # spec form deleted + re-derivation delivered
    t["P"] -= 1
    t["D"] += 1
    all_ok &= check("After 8.5.13 delta, Sergeant 3 only (N-CFG-3 NP->C; C12-02 P->D; C12-06 P->D)", t,
                    {"n": 166, "P": 62, "C": 50, "NP": 13, "R": 17, "S": 13, "D": 11})

    print("NOTE: Sergeants 1-2 moves (C12-01, C12-03, C12-04, C12-05) are NOT "
          "applied here; the coordinator merges them. Each further P->D move "
          "is P-1/D+1; each NP->C is NP-1/C+1; each C->P is C-1/P+1.")
    print("unique ids in master tables: "
          f"{len(status_by_id) - 6} (8.5.9) + 6 (C12 rows) = {len(status_by_id)} total")
    if not all_ok:
        print("RESULT: MISMATCH — do not trust the headline; investigate.")
        sys.exit(1)
    print("RESULT: all claimed headlines reproduced exactly.")


if __name__ == "__main__":
    main()
