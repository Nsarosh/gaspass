"""R7 adversarial hardening: risk predictor + contracts + attack patterns.

Each test pins a confirmed pre-fix failure: duplicate-evidence replay
inflating frequency, future/untimed inputs scoring a silent 0,
case-variant address splitting, cluster evasion by padding, invalid
quota snapshots fabricating tiers, unbounded ints crashing median,
untrusted policy/evidence text leaking into reports, NaN config
disabling rules, unbounded iterables defeating max_events, and
failure findings double-emitted under user+policy subjects.
Synthetic fixtures only.
"""
import json
import os
import sys
import unittest

INTEL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(os.path.dirname(INTEL))
sys.path.insert(0, REPO)

from detector.intelligence import attack_patterns as ap  # noqa: E402
from detector.intelligence.contracts import (  # noqa: E402
    Category, EventKind, EvidenceRef, Provenance, QuotaSnapshot,
    ReportStatus, SourceKind, SponsorshipEvent, sanitize_untrusted_text,
)
from detector.intelligence.risk_predictor import (  # noqa: E402
    RiskConfig, RiskPredictor,
)

NOW = 1_800_000_000
USER = "0x" + "aa" * 20
USER_CASE = "0x" + "Aa" * 20
TARGET = "0x" + "bb" * 20
POLICY = "0x" + "11" * 32
_seq = [0]


def ev(**kw):
    _seq[0] += 1
    d = dict(kind=EventKind.SETTLED, user=USER, policy_id=POLICY,
             timestamp=NOW - 10, gas_cost_wei=1000, success=True,
             evidence=EvidenceRef("SpendSettled",
                                  tx_hash="0x" + "22" * 32,
                                  block_number=100,
                                  log_index=_seq[0]))
    d.update(kw)
    return SponsorshipEvent(**d)


class TestReplayAndIdentity(unittest.TestCase):
    def setUp(self):
        _seq[0] = 0
        self.rp = RiskPredictor()

    def test_duplicate_evidence_replay_is_not_activity(self):
        e = ev()
        r = self.rp.analyze([e] * 20, now=NOW)
        self.assertEqual(r.data_quality["duplicateEventsExcluded"], 19)
        self.assertEqual(r.summary["eventsAnalysed"], 1)
        self.assertNotIn(Category.FREQUENCY,
                         [f.category for f in r.findings])

    def test_case_variant_user_is_one_entity(self):
        evs = [ev(user=USER) for _ in range(9)] + \
              [ev(user=USER_CASE) for _ in range(9)]
        r = self.rp.analyze(evs, now=NOW)
        self.assertEqual(r.summary["distinctUsers"], 1)
        self.assertIn(Category.FREQUENCY,
                      [f.category for f in r.findings])

    def test_failure_finding_not_doubled_user_and_policy(self):
        evs = [ev(kind=EventKind.FAILED, success=False)
               for _ in range(6)]
        r = self.rp.analyze(evs, now=NOW)
        fails = [f for f in r.findings
                 if f.category is Category.FAILURES]
        self.assertEqual(len(fails), 1)
        subjects = {fails[0].subject} | set(
            fails[0].metrics.get("alsoMatchesSubjects", []))
        self.assertEqual(subjects, {USER, POLICY})


class TestHonestyOfAbsence(unittest.TestCase):
    def setUp(self):
        _seq[0] = 0
        self.rp = RiskPredictor()

    def test_all_future_input_is_not_score_zero(self):
        r = self.rp.analyze(
            [ev(timestamp=NOW + 9999) for _ in range(20)], now=NOW)
        self.assertEqual(r.data_quality["eventsInFuture"], 20)
        self.assertEqual(r.data_quality["dataCompleteness"], 0.0)
        self.assertGreater(r.overall_score, 0)
        self.assertIn(Category.DATA_QUALITY,
                      [f.category for f in r.findings])

    def test_untimed_only_input_is_not_score_zero(self):
        r = self.rp.analyze([ev(timestamp=None) for _ in range(20)],
                            now=NOW)
        self.assertGreater(r.overall_score, 0)
        self.assertIn(Category.DATA_QUALITY,
                      [f.category for f in r.findings])

    def test_isolated_derived_anchor_is_flagged(self):
        evs = [ev() for _ in range(20)] + \
              [ev(timestamp=NOW + 10 * 3600)]
        r = self.rp.analyze(evs)  # now derived from the future event
        self.assertTrue(r.data_quality["nowDerivedFromLatestEvent"])
        self.assertTrue(r.data_quality["isolatedDerivedAnchor"])
        self.assertIn(Category.DATA_QUALITY,
                      [f.category for f in r.findings])


class TestClusterEvasion(unittest.TestCase):
    def setUp(self):
        _seq[0] = 0
        self.rp = RiskPredictor()

    def test_old_padding_event_cannot_hide_burst(self):
        users = ["0x" + f"{i:02x}" * 20 for i in range(1, 7)]
        evs = [ev(user=u, target=TARGET, selector="0x12345678")
               for u in users[:5]]
        evs.append(ev(user=users[5], target=TARGET,
                      selector="0x12345678", timestamp=NOW - 3000))
        r = self.rp.analyze(evs, now=NOW)
        self.assertIn(Category.CLUSTER,
                      [f.category for f in r.findings])

    def test_target_case_variant_cannot_split_cluster(self):
        users = ["0x" + f"{i:02x}" * 20 for i in range(1, 7)]
        evs = [ev(user=users[i],
                  target=TARGET if i < 3 else "0x" + "Bb" * 20,
                  selector="0x12345678") for i in range(6)]
        r = self.rp.analyze(evs, now=NOW)
        self.assertIn(Category.CLUSTER,
                      [f.category for f in r.findings])


class TestQuotaAdversarial(unittest.TestCase):
    def setUp(self):
        _seq[0] = 0
        self.rp = RiskPredictor()

    def test_invalid_snapshots_are_unknown_never_tiers(self):
        bad = [
            QuotaSnapshot(quota_remaining_wei=-5),
            QuotaSnapshot(quota_total_wei=100,
                          quota_remaining_wei=10 ** 9),
            QuotaSnapshot(quota_total_wei=True,
                          quota_remaining_wei=False),
            QuotaSnapshot(quota_total_wei=100.5, quota_used_wei=99.5),
            QuotaSnapshot(quota_total_wei=float("nan"),
                          quota_used_wei=1),
            QuotaSnapshot(quota_total_wei=100, quota_used_wei=60,
                          quota_remaining_wei=60),
            "junk",
        ]
        for q in bad:
            r = self.rp.analyze([], quota=q, now=NOW)
            f = [x for x in r.findings if x.category is Category.QUOTA]
            self.assertEqual(len(f), 1, q)
            self.assertIn("UNKNOWN", f[0].title, q)
            self.assertEqual(f[0].score, 15, q)

    def test_burn_counts_settled_only_and_case_canonical_user(self):
        q = QuotaSnapshot(user=USER_CASE, quota_total_wei=10 ** 6,
                          quota_remaining_wei=5000)
        failed = [ev(kind=EventKind.FAILED, success=False,
                     gas_cost_wei=4000)]
        r = self.rp.analyze(failed, quota=q, now=NOW)
        f = [x for x in r.findings if x.category is Category.QUOTA][0]
        self.assertIsNone(f.metrics["burnWeiPerSecond"])
        settled = [ev(gas_cost_wei=4000)]
        r = self.rp.analyze(settled, quota=q, now=NOW)
        f = [x for x in r.findings if x.category is Category.QUOTA][0]
        self.assertIsNotNone(f.metrics["burnWeiPerSecond"])


class TestInputBounds(unittest.TestCase):
    def setUp(self):
        _seq[0] = 0
        self.rp = RiskPredictor()

    def test_huge_gas_is_malformed_not_a_crash(self):
        evs = [ev() for _ in range(10)] + [ev(gas_cost_wei=10 ** 400)]
        r = self.rp.analyze(evs, now=NOW)
        self.assertEqual(r.data_quality["eventsMalformed"], 1)
        r2 = self.rp.analyze_or_unknown(
            lambda: ([ev(gas_cost_wei=10 ** 400)] * 10, None), now=NOW)
        self.assertIsNone(r2.overall_score)

    def test_unbounded_generator_is_consumed_lazily(self):
        consumed = [0]

        def gen():
            for _ in range(50000):
                consumed[0] += 1
                yield ev()

        r = self.rp.analyze(gen(), now=NOW)
        self.assertTrue(r.data_quality["truncated"])
        self.assertLessEqual(consumed[0],
                             self.rp.config.max_events + 1)

    def test_nan_and_negative_config_rejected(self):
        for cfg in (RiskConfig(frequency_ratio_warn=float("nan")),
                    RiskConfig(failure_rate_warn=2.0),
                    RiskConfig(cluster_window_seconds=-5),
                    RiskConfig(gas_mad_k=float("inf")),
                    RiskConfig(min_baseline_events=0),
                    RiskConfig(max_events=True)):
            with self.assertRaises(ValueError, msg=str(cfg)):
                RiskPredictor(cfg)


class TestUntrustedTextBoundaries(unittest.TestCase):
    def setUp(self):
        _seq[0] = 0
        self.rp = RiskPredictor()

    def test_policy_and_evidence_injection_rejected(self):
        bad_policy = ev(kind=EventKind.FAILED, success=False,
                        policy_id="x\napi_key=supersecret123")
        bad_evidence = ev(
            evidence=EvidenceRef("X", tx_hash="api_key=supersecret123"))
        r = self.rp.analyze([bad_policy, bad_evidence], now=NOW)
        self.assertEqual(r.data_quality["eventsMalformed"], 2)
        self.assertNotIn("supersecret123", json.dumps(r.to_dict()))

    def test_rpc_url_path_key_redacted_and_host_only(self):
        out = sanitize_untrusted_text(
            "https://rpc.example/v2/SECRETKEY123456 failed")
        self.assertNotIn("SECRETKEY123456", out)
        prov = Provenance(
            SourceKind.LIVE,
            rpc_host="https://user:pw@rpc.example/v2/SECRETKEY?k=1")
        r = self.rp.analyze([ev()], now=NOW, provenance=prov)
        blob = json.dumps(r.to_dict())
        self.assertNotIn("SECRETKEY", blob)
        self.assertEqual(r.to_dict()["provenance"]["rpcHost"],
                         "rpc.example")


class TestAttackPatternBounds(unittest.TestCase):
    def test_unbounded_batch_consumed_lazily(self):
        consumed = [0]

        def gen():
            for i in range(100000):
                consumed[0] += 1
                yield {"event": "SpendSettled", "blockNumber": i}

        eng = ap.CorrelationEngine({"max_input_batch": 100})
        r = eng.ingest(gen(), source_kind="historical")
        self.assertEqual(r["status"], "UNAVAILABLE")
        self.assertLessEqual(consumed[0], 101)

    def test_junk_config_falls_back_to_defaults(self):
        eng = ap.CorrelationEngine(
            {"max_events": -5, "window_blocks": float("nan"),
             "repeated_attempts_min": "x"})
        self.assertEqual(eng.cfg["max_events"],
                         ap.DEFAULT_CONFIG["max_events"])
        self.assertEqual(eng.cfg["window_blocks"],
                         ap.DEFAULT_CONFIG["window_blocks"])
        self.assertEqual(eng.cfg["repeated_attempts_min"],
                         ap.DEFAULT_CONFIG["repeated_attempts_min"])

    def test_negative_amount_and_block_are_not_evidence(self):
        evn, reason = ap.normalize_event(
            {"event": "SpendSettled", "blockNumber": -3,
             "logIndex": -1, "amount": -100}, source_kind="historical")
        self.assertIsNone(reason)
        self.assertIsNone(evn.amount)
        self.assertIsNone(evn.block_number)
        self.assertIsNone(evn.log_index)

    def test_retracted_keys_bare_string(self):
        eng = ap.CorrelationEngine()
        r = eng.ingest([], source_kind="historical",
                       retracted_keys="0xabc:1")
        self.assertEqual(r["status"], "OK")
        self.assertEqual(r["ingestion"]["retracted"], 0)


if __name__ == "__main__":
    unittest.main()
