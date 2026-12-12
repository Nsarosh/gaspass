"""Score transparency (Limitation 3): breakdown sums to score,
confidence derivation, baseline comparison, mandatory labelling.
Synthetic fixtures only."""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

from detector.intelligence import (  # noqa: E402
    SCORE_BASIS_LABEL, Category, EventKind, EvidenceRef, Finding,
    ClaimType, Provenance, QuotaSnapshot, RecommendedAction,
    RiskPredictor, ScoreContribution, SourceKind, SponsorshipEvent,
)

NOW = 1_800_000_000
USER = "0x" + "aa" * 20
TARGET = "0x" + "cc" * 20
POLICY = "0x" + "11" * 32
LABEL = ("rule-based risk score, not a probability; "
         "no labelled attack corpus, accuracy unmeasured")


_ev_seq = [0]


def ev(ts, user=USER, kind=EventKind.SETTLED, cost=1000, **kw):
    # R7: unique evidence identity per event — identical
    # (txHash, logIndex) is one on-chain log, deduped as a replay.
    _ev_seq[0] += 1
    return SponsorshipEvent(
        kind, user=user, policy_id=POLICY, timestamp=ts,
        gas_cost_wei=cost, success=kind is EventKind.SETTLED,
        evidence=EvidenceRef("SpendSettled", tx_hash="0x" + "22" * 32,
                             block_number=100, log_index=_ev_seq[0]), **kw)


def baseline(n=60, user=USER, cost=1000):
    return [ev(NOW - 3600 - 300 * (i + 1), user=user, cost=cost)
            for i in range(n)]


def rich_events():
    # frequency anomaly + failures + gas outlier + cluster inputs
    _ev_seq[0] = 0  # deterministic evidence ids across rebuilds
    events = baseline()
    events += [ev(NOW - 60 * i) for i in range(1, 41)]
    events += [ev(NOW - 30 * i, kind=EventKind.FAILED)
               for i in range(1, 9)]
    events += [ev(NOW - 45, cost=50_000)]
    events += [ev(NOW - 20 * i, user="0x" + f"{i:02x}" * 20,
                  target=TARGET, selector="0x12345678")
               for i in range(1, 8)]
    return events


class TestScoreTransparency(unittest.TestCase):
    def setUp(self):
        self.rp = RiskPredictor()
        self.prov = Provenance(SourceKind.HISTORICAL, chain_id=688689)

    def report(self, events=None, quota=None):
        return self.rp.analyze(
            rich_events() if events is None else events, quota=quota,
            now=NOW, provenance=self.prov)

    def test_label_constant_exact(self):
        self.assertEqual(SCORE_BASIS_LABEL, LABEL)

    def test_every_finding_breakdown_sums_to_score(self):
        quota = QuotaSnapshot(policy_id=POLICY, user=USER,
                              quota_total_wei=10**17,
                              quota_remaining_wei=10**15)
        r = self.report(quota=quota)
        self.assertGreaterEqual(len(r.findings), 4)
        for f in r.findings:
            d = f.to_dict()
            self.assertEqual(d["scoreBreakdownStatus"], "provided", f.title)
            total = sum(c["points"] for c in d["scoreBreakdown"])
            self.assertAlmostEqual(total, f.score, places=3, msg=f.title)
            for c in d["scoreBreakdown"]:
                self.assertIn("signal", c)
                self.assertIn("observedValue", c)
                self.assertIn("baselineOrThreshold", c)
                self.assertIn("weight", c)
                self.assertTrue(c["derivation"])

    def test_labelling_present_in_report_and_findings(self):
        d = self.report().to_dict()
        self.assertEqual(d["scoreBasis"], LABEL)
        self.assertIn(LABEL, d["overallScoreBasis"])
        for f in d["findings"]:
            self.assertEqual(f["scoreBasis"], LABEL)
            self.assertIn("not measured accuracy",
                          f["confidenceDerivation"]["basis"])
        # No probability/accuracy claim sneaks in as a number field.
        blob = str(d).lower()
        self.assertNotIn("probability of attack", blob)
        self.assertNotIn("accuracy:", blob)

    def test_confidence_derivation_deterministic_and_complete(self):
        a = self.report().to_dict()
        b = self.report().to_dict()
        self.assertEqual(a, b)
        for f in a["findings"]:
            cd = f["confidenceDerivation"]
            self.assertIsNotNone(cd, f["title"])
            self.assertTrue(cd["formula"])
            self.assertIsInstance(cd["evidenceCount"], int)
            self.assertIn("windowSeconds", cd)
            self.assertIn("baselineSampleSize", cd)
            self.assertIn("dataCompleteness", cd)

    def test_frequency_baseline_median_mad_and_samples(self):
        r = self.report()
        f = [x for x in r.findings
             if x.category is Category.FREQUENCY][0].to_dict()
        bc = f["baselineComparison"]
        self.assertEqual(bc["status"], "sufficient_baseline")
        self.assertEqual(bc["baselineSampleSize"], 60)
        self.assertGreaterEqual(bc["recentSampleSize"], 40)
        self.assertIsNotNone(bc["baselineMedian"])
        self.assertIsNotNone(bc["baselineMad"])
        self.assertEqual(bc["observedValue"], bc["recentSampleSize"])

    def test_insufficient_baseline_path_is_honest(self):
        r = self.report([ev(NOW - 60 * i) for i in range(1, 21)])
        f = [x for x in r.findings
             if x.category is Category.FREQUENCY][0].to_dict()
        bc = f["baselineComparison"]
        self.assertEqual(bc["status"], "insufficient_baseline")
        self.assertIsNone(bc["baselineMedian"])
        self.assertIsNone(bc["baselineMad"])
        self.assertEqual(bc["baselineSampleSize"], 0)
        self.assertEqual(bc["minimumBaselineSampleSize"], 5)
        self.assertIn("insufficient baseline", bc["note"])
        # Breakdown is the fixed tier only — no ratio term invented.
        self.assertEqual(len(f["scoreBreakdown"]), 1)
        self.assertEqual(f["scoreBreakdown"][0]["points"], 25)

    def test_gas_baseline_is_median_mad_of_samples(self):
        r = self.report()
        f = [x for x in r.findings
             if x.category is Category.GAS][0].to_dict()
        bc = f["baselineComparison"]
        self.assertEqual(bc["status"], "sufficient_baseline")
        self.assertEqual(bc["unit"], "wei")
        self.assertEqual(bc["baselineMedian"], f["metrics"]["medianWei"])
        self.assertEqual(bc["baselineMad"], f["metrics"]["madWei"])
        self.assertEqual(bc["observedValue"], f["metrics"]["worstWei"])

    def test_clamp_adjustment_entry_when_raw_exceeds_100(self):
        # Extreme frequency: raw rule output far above 100.
        events = baseline() + [ev(NOW - i) for i in range(1, 400)]
        r = self.report(events)
        f = [x for x in r.findings
             if x.category is Category.FREQUENCY][0]
        self.assertEqual(f.score, 100)
        signals = [c.signal for c in f.score_breakdown]
        self.assertIn("clamp_rounding_adjustment", signals)
        self.assertAlmostEqual(
            sum(c.points for c in f.score_breakdown), 100, places=6)

    def test_breakdown_mismatch_is_rejected(self):
        with self.assertRaises(ValueError):
            Finding(Category.FREQUENCY, ClaimType.ANOMALY, 50, "t", "e",
                    RecommendedAction.MONITOR, 0.5, NOW,
                    score_breakdown=(ScoreContribution(
                        "x", 1, 0, 10, 1.0, "wrong sum"),))

    def test_legacy_finding_without_breakdown_is_explicit(self):
        f = Finding(Category.FREQUENCY, ClaimType.FACT, 10, "t", "e",
                    RecommendedAction.MONITOR, 0.5, NOW)
        d = f.to_dict()
        self.assertEqual(d["scoreBreakdown"], [])
        self.assertEqual(d["scoreBreakdownStatus"],
                         "not_provided_by_producer")
        self.assertEqual(d["scoreBasis"], LABEL)


if __name__ == "__main__":
    unittest.main()
