"""Attack-pattern score transparency (Limitation 3): breakdown sums
to score, confidence derivation, baseline honesty, labelling parity
with contracts.py. Synthetic fixtures only."""
import os
import sys
import unittest

INTEL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(os.path.dirname(INTEL))
sys.path.insert(0, INTEL)
sys.path.insert(0, REPO)

import attack_patterns as ap  # noqa: E402
from detector.intelligence import contracts  # noqa: E402

POLICY = "0x" + "11" * 32
LABEL = ("rule-based risk score, not a probability; "
         "no labelled attack corpus, accuracy unmeasured")
_seq = [0]


def wallet(n):
    return "0x" + f"{n:02x}" * 20


def txhash(n):
    return "0x" + f"{n:064x}"


def ev(name, block, user=None, policy=POLICY, **extra):
    _seq[0] += 1
    n = _seq[0]
    d = {"event": name, "blockNumber": block, "logIndex": n % 7,
         "txHash": txhash(n), "blockHash": txhash(10_000 + block),
         "address": wallet(0xEE)}
    if user is not None:
        d["user"] = user
    if policy is not None:
        d["policyId"] = policy
    d.update(extra)
    return d


def rich_result():
    _seq[0] = 0
    events = []
    # repeated attempts + failures for one wallet
    events += [ev("SpendSettled", 100 + i, user=wallet(1))
               for i in range(9)]
    events += [ev("QuotaEngineConsumeFailed", 120 + i, user=wallet(2))
               for i in range(4)]
    events += [ev("SpendSettledAfterRevoke", 140 + i, user=wallet(3))
               for i in range(3)]
    return ap.analyze_events(events, source_kind="historical")


class TestAttackScoreTransparency(unittest.TestCase):
    def test_label_parity_with_contracts(self):
        self.assertEqual(ap.SCORE_BASIS_LABEL, LABEL)
        self.assertEqual(contracts.SCORE_BASIS_LABEL, LABEL)

    def test_every_finding_breakdown_sums_to_score(self):
        r = rich_result()
        self.assertTrue(r["findings"])
        self.assertEqual(r["score_basis"], LABEL)
        for f in r["findings"]:
            self.assertEqual(f["score_basis"], LABEL, f["pattern_type"])
            total = sum(c["points"] for c in f["score_breakdown"])
            self.assertEqual(total, f["score"], f["pattern_type"])
            for c in f["score_breakdown"]:
                self.assertIn("observedValue", c)
                self.assertIn("baselineOrThreshold", c)
                self.assertIn("weight", c)
                self.assertTrue(c["derivation"])

    def test_confidence_derivation_inputs_exposed(self):
        for f in rich_result()["findings"]:
            cd = f["confidence_derivation"]
            self.assertIn("patternBaseConfidence", cd)
            self.assertEqual(cd["evidenceCount"], f["evidence_count"])
            self.assertIn("windowSeconds", cd)
            self.assertIn("baselineSampleSize", cd)
            self.assertGreaterEqual(cd["dataCompleteness"], 0)
            self.assertLessEqual(cd["dataCompleteness"], 1)
            self.assertIn("not measured accuracy", cd["basis"])

    def test_baseline_comparison_present_and_honest(self):
        for f in rich_result()["findings"]:
            bc = f["baseline_comparison"]
            self.assertIn(bc["status"], ("sufficient_baseline",
                                         "insufficient_baseline",
                                         "not_applicable"))
            if bc["status"] != "sufficient_baseline":
                self.assertIsNone(bc["baselineMedian"])
                self.assertIsNone(bc["baselineMad"])

    def test_failure_correlation_insufficient_baseline(self):
        _seq[0] = 0
        events = [ev("QuotaEngineConsumeFailed", 5000 + i,
                     user=wallet(1 + i % 3)) for i in range(6)]
        r = ap.analyze_events(events, source_kind="historical")
        hits = [f for f in r["findings"]
                if f["pattern_type"] == "failure_correlation"]
        self.assertTrue(hits)
        bc = hits[0]["baseline_comparison"]
        self.assertEqual(bc["status"], "insufficient_baseline")
        self.assertIn("insufficient baseline", bc["note"])

    def test_contract_mapping_carries_transparency(self):
        r = rich_result()
        report = ap.to_contract_report(r)
        self.assertIsNotNone(report)
        d = report.to_dict()
        self.assertEqual(d["scoreBasis"], LABEL)
        for f in d["findings"]:
            self.assertEqual(f["scoreBreakdownStatus"], "provided")
            self.assertAlmostEqual(
                sum(c["points"] for c in f["scoreBreakdown"]),
                f["score"], places=3)
            self.assertIsNotNone(f["confidenceDerivation"])
            self.assertIsNotNone(f["baselineComparison"])


if __name__ == "__main__":
    unittest.main()
