#!/usr/bin/env python3
"""Semantics B vs C1-C6 precedence proof (Phase 8.5.30, Task 4, Sergeant 3).

Question (owner decision 6): D4 must follow approved Semantics B, PROVIDED
precedence against C1-C6 is explicitly proven. C1-C6 are the R210
contract-side fallback rules (~/workspace/8524-r210/R210_COMBINED_RULE.md):
  C1 cheap combined-view failure  -> REVERT StreamNotFound
  C2 exhaustion combined-view     -> FALL BACK to base (StreamStipendExhaustionFallbackToBase)
  C3 cheap spend failure         -> REVERT StreamDebitFailed
  C4 exhaustion spend failure    -> FALL BACK to base (StreamStipendExhaustionFallbackToBase)
  C5 spend succeeds, spent mismatch -> FALL BACK to base (StreamDebitUnverifiedFallbackToBase)
  C6 spend reverts StreamIsPaused selector -> FALL BACK to base (StreamPausedFallbackToBase)

Semantics B (D4, 8.5.28): a malformed log demotes HEALTHY -> UNKNOWN only;
BRICKED / HALTED / STALE_OR_CHANGED stand (they derive from the
independently cross-checked eth_call reads, not from the logs).

Claim: the two rule systems are DISJOINT — they operate on different layers
and cannot contradict each other:
  * C1-C6 are ON-CHAIN dispositions inside debitStream/postOp, decided by
    the EVM (revert vs fallback) and partitioned by a gas test the
    detector never performs.
  * Semantics B is a REPORT rule of a read-only observer: it governs only
    what the detector ASSERTS about a scan window it could not fully
    verify. It never re-decides, overrides, or re-labels a C-class.
Evidence below is EXECUTED against the integration tree
(~/workspace/8530-detector), not argued from the text alone.

Run: python3 scripts/proof_semantics_b_vs_c1c6.py   (from the worktree root)
"""

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests_adversarial"))

from test_detector import fallback_log, make_detector, spend_settled_log  # noqa: E402
from test_detector_refinements import (  # noqa: E402
    WindowedChain,
    bricked_chain,
    halted_chain,
    uoe_log,
)
from test_adversarial import run_cli  # noqa: E402

PASS = []
FAIL = []


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(f"[{'PASS' if cond else 'FAIL'}] {name}"
          + (f" — {detail}" if detail else ""))


def malformed_fallback(name):
    log = fallback_log(name)
    log["data"] = "0x" + "ab" * 31  # 31 bytes, expected 32 -> D4 rule (a)
    return log


# ---------------------------------------------------------------------------
# Case A — C2 observed, well-formed: detector OBSERVES the fallback, does
# not re-decide it. HEALTHY reads + one well-formed
# StreamStipendExhaustionFallbackToBase -> HEALTHY + attention, fallback
# counted, storm signal 1. No C-class is asserted by the detector.
# ---------------------------------------------------------------------------
chain = WindowedChain(block_number=500)
chain.pool = [fallback_log("StreamStipendExhaustionFallbackToBase")]
rep = make_detector(chain).run()
check("A1 C2 well-formed + HEALTHY reads -> verdict HEALTHY",
      rep["verdict"] == "HEALTHY", f"verdict={rep['verdict']}")
check("A2 C2 event counted as 1 fallback signal, attention set",
      rep["eventScan"]["counts"]["StreamStipendExhaustionFallbackToBase"] == 1
      and rep["storm"]["count"] == 1 and rep["attention"] is True,
      f"counts={rep['eventScan']['counts']} storm={rep['storm']['count']}")
check("A3 detector asserts no C-class label of its own",
      not any("C1" in r or "C2" in r or "StreamNotFound" in r
              for r in rep["reasons"]),
      f"reasons={rep['reasons']}")

# ---------------------------------------------------------------------------
# Case B — the SAME C2 event, malformed (truncated data): Semantics B
# demotes HEALTHY -> UNKNOWN. The on-chain C2 disposition is untouched by
# construction: the event was emitted on-chain; the detector cannot un-emit
# it, it only reports that THIS window's event evidence is untrusted.
# The funding `status` (from verified reads) stays HEALTHY.
# ---------------------------------------------------------------------------
chain = WindowedChain(block_number=500)
chain.pool = [malformed_fallback("StreamStipendExhaustionFallbackToBase")]
rep = make_detector(chain).run()
check("B1 C2 malformed + HEALTHY reads -> verdict UNKNOWN (demotion)",
      rep["verdict"] == "UNKNOWN", f"verdict={rep['verdict']}")
check("B2 malformed C2 event recorded with diagnostic, NOT counted",
      len(rep["eventScan"]["malformedLogs"]) == 1
      and rep["eventScan"]["counts"]["StreamStipendExhaustionFallbackToBase"] == 0
      and rep["storm"]["count"] == 0,
      f"malformed={rep['eventScan']['malformedLogs']}")
check("B3 funding status from verified reads stays HEALTHY (report-only)",
      rep["status"] == "HEALTHY", f"status={rep['status']}")
code, out = run_cli(chain)
check("B4 CLI exit 3 for malformed C2 event", code == 3, f"exit={code}")

# ---------------------------------------------------------------------------
# Case C — C6 (pause selector -> D2-P fallback) malformed, alongside a
# BRICKED funding state: Semantics B says BRICKED stands. The C6 on-chain
# fallback already happened; the detector's BRICKED verdict comes from the
# eth_call reads, not from the (malformed) log.
# ---------------------------------------------------------------------------
chain = bricked_chain(block_number=500)
chain.pool = [malformed_fallback("StreamPausedFallbackToBase")]
rep = make_detector(chain).run()
check("C1 C6 malformed + BRICKED reads -> BRICKED_SURPLUS stands",
      rep["verdict"] == "BRICKED_SURPLUS", f"verdict={rep['verdict']}")
code, _ = run_cli(chain)
check("C2 CLI exit 2 (funding verdict beats malformed-log demotion)",
      code == 2, f"exit={code}")

# ---------------------------------------------------------------------------
# Case D — C5 (spend succeeded, spent mismatch -> E fallback) well-formed,
# alongside a HALTED funding state: HALTED stands; the C5 event is counted
# and reported, never reclassified as anything else.
# ---------------------------------------------------------------------------
chain = halted_chain(block_number=500)
chain.pool = [fallback_log("StreamDebitUnverifiedFallbackToBase"),
              spend_settled_log(0)]
rep = make_detector(chain).run()
check("D1 C5 well-formed + HALTED reads -> HALTED_SHORTFALL stands",
      rep["verdict"] == "HALTED_SHORTFALL", f"verdict={rep['verdict']}")
check("D2 C5 event counted; base-only SpendSettled counted as signal",
      rep["eventScan"]["counts"]["StreamDebitUnverifiedFallbackToBase"] == 1
      and rep["storm"]["count"] == 2,
      f"counts={rep['eventScan']['counts']} storm={rep['storm']['count']}")
code, _ = run_cli(chain)
check("D3 CLI exit 2", code == 2, f"exit={code}")

# ---------------------------------------------------------------------------
# Case E — C1 / C3 (revert classes): a revert emits NO log, so there is
# nothing in the scan window for D4 to demote. The observable consequence
# of a C1/C3 drain (charge unrecorded -> shortfall in the ledger reads)
# is seen by the detector as HALTED via eth_call reads, and a malformed
# log arriving alongside it cannot demote HALTED (Semantics B).
# Structural check: the detector contains no debitStream call, no subcall
# gas measurement, and no C1-C6 disposition code at all.
# ---------------------------------------------------------------------------
chain = halted_chain(block_number=500)
chain.pool = [malformed_fallback("StreamStipendExhaustionFallbackToBase")]
rep = make_detector(chain).run()
check("E1 HALTED reads (C1/C3 drain shape) + malformed log -> HALTED stands",
      rep["verdict"] == "HALTED_SHORTFALL", f"verdict={rep['verdict']}")
src = open(os.path.join(ROOT, "detector", "gaspass_detector.py")).read()
check("E2 detector never calls debitStream (no C-class decision point)",
      "debitStream" not in src)
check("E3 detector never measures subcall gas (no gasleft / gas test)",
      "gasleft" not in src and "gas:" not in src.replace("actualGasCost", "")
      and "5_000" not in src and "47_000" not in src)
# E4 refined (8.5.60, coordinator): C4 item #6 (postOp-revert watch)
# legitimately watches the StreamDebitFailed / StreamNotFound log topics
# and labels them — that is observation, not an on-chain revert. The
# names therefore appear in the source ONLY as string data / comments
# (selector-table labels, classification strings, docstrings). Strip
# strings + comments (tokenize, incl. f-string middles) and assert no
# occurrence remains as code — i.e. the detector contains no C1-C6
# disposition code at all. (Pre-refinement the check grepped the raw
# source, which predates item #6; S1's 20/20 was on a tree without it.)
def _code_only(text):
    import io
    import tokenize
    _skip = {tokenize.STRING, tokenize.COMMENT}
    for _name in ("FSTRING_START", "FSTRING_MIDDLE", "FSTRING_END"):
        _t = getattr(tokenize, _name, None)
        if _t is not None:
            _skip.add(_t)
    parts = []
    try:
        for _tok in tokenize.generate_tokens(io.StringIO(text).readline):
            if _tok.type in _skip:
                continue
            parts.append(_tok.string)
    except tokenize.TokenError:
        return text
    return " ".join(parts)

_code = _code_only(src)
check("E4 detector never reverts or falls back on-chain (no C1-C6 verbs)",
      "StreamNotFound" not in _code and "StreamDebitFailed" not in _code
      and "StreamIsPaused" not in _code.replace(
          "StreamPausedFallbackToBase", ""))

# ---------------------------------------------------------------------------
# Case F — malformed UOE logs (owner's explicit question): they DO follow
# D4 demotion, but ONLY when the monitor is enabled, and only as a report
# rule. Monitor OFF: no UOE call is issued at all, so a malformed UOE can
# never demote anything. Monitor ON + HEALTHY -> UNKNOWN; + HALTED -> HALTED.
# ---------------------------------------------------------------------------
chain = WindowedChain(block_number=500)
bad = uoe_log(block_number=100)
bad["data"] = "0x" + "00" * 96  # 96 bytes, expected 128 -> malformed
chain.uoe_pool = [bad]
rep = make_detector(chain, uoe_monitor=True).run()
check("F1 malformed UOE + HEALTHY (monitor ON) -> UNKNOWN",
      rep["verdict"] == "UNKNOWN"
      and len(rep["uoeScan"]["malformedLogs"]) == 1,
      f"verdict={rep['verdict']}")
code, _ = run_cli(chain, extra=("--uoe-monitor",))
check("F2 CLI exit 3 for malformed UOE", code == 3, f"exit={code}")
chain = halted_chain(block_number=500)
chain.uoe_pool = [bad]
rep = make_detector(chain, uoe_monitor=True).run()
check("F3 malformed UOE + HALTED (monitor ON) -> HALTED stands",
      rep["verdict"] == "HALTED_SHORTFALL", f"verdict={rep['verdict']}")
chain = WindowedChain(block_number=500)
chain.uoe_pool = [bad]
rep = make_detector(chain).run()  # monitor OFF (default)
check("F4 malformed UOE + monitor OFF -> HEALTHY, no UOE call issued",
      rep["verdict"] == "HEALTHY" and rep["uoeScan"]["enabled"] is False
      and rep["uoeScan"]["count"] is None and chain.getlogs_calls == 1,
      f"verdict={rep['verdict']} getlogs_calls={chain.getlogs_calls}")

# ---------------------------------------------------------------------------
# Case G — CH-45 boundary (honest statement, not a pass): on-chain, an
# unknown stream's combined-view read OOGs at the 6,000 stipend, so the
# guard fires C2 instead of the semantically-right C1. The detector sees
# ONLY the emitted StreamStipendExhaustionFallbackToBase event; it performs
# no gas measurement, so it cannot tell a genuine exhaustion from a CH-45
# misclassification — and it does not claim to. It records the event as
# emitted (Case A). The CH-45 misclassification instance therefore
# remains OPEN on the contract side; the detector neither fixes it nor
# worsens it, and no detector verdict contradicts either C1 or C2 here.
# ---------------------------------------------------------------------------
print("[NOTE] G: CH-45 — detector records the emitted C2 event as emitted; "
      "it cannot distinguish genuine exhaustion from the unknown-stream "
      "OOG instance (no gas measurement exists in the detector). "
      "CH-45 stays OPEN contract-side; no detector verdict asserts C1 or C2.")

print()
print(f"Precedence proof: {len(PASS)} PASS, {len(FAIL)} FAIL")
if FAIL:
    print("FAILED:", FAIL)
    sys.exit(1)
print("RESULT: Semantics B precedence vs C1-C6 PROVEN (disjoint layers, "
      "executed cases A-F; CH-45 boundary stated in G).")
