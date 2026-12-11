#!/usr/bin/env python3
"""Candidate B detector tests: F2 storm default ON, F4 revoke watch,
F6 foreign-policy filtering, observable events, max_log_span,
removed-flag partition, HTTP 429 Retry-After, provenance fields."""
import os
import sys
import unittest
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))

from test_detector import (  # noqa: E402
    DEFENDER, FakeChain, PAYMASTER, POLICY_ID, REGISTRY, fallback_log,
    make_detector, spend_settled_log,
)
from detector.gaspass_detector import (  # noqa: E402
    OBSERVABLE_TOPICS, GasPassDetector, RateLimitedError, RpcClient,
    _decode_observable_event,
)

OTHER_POLICY = "0x" + "ff" * 32


def chain_with(logs, **kw):
    chain = FakeChain(**kw)
    chain.logs = list(logs)
    return chain
USER_TOPIC = "0x" + "00" * 12 + "dd" * 20


def dyn(payload: bytes) -> bytes:
    return (32).to_bytes(32, "big") + len(payload).to_bytes(32, "big") \
        + payload.ljust(((len(payload) + 31) // 32) * 32, b"\x00")


def obs_log(name, topics_tail=(), data=b"", block=100, log_index=0,
            address=PAYMASTER, removed=False):
    return {
        "topics": [OBSERVABLE_TOPICS[name], *topics_tail],
        "data": "0x" + data.hex(),
        "blockNumber": hex(block),
        "blockHash": "0x" + f"{block:064x}",
        "transactionHash": "0x" + "ab" * 32,
        "logIndex": hex(log_index),
        "address": address,
        "removed": removed,
    }


def revoke_log(policy=POLICY_ID, **kw):
    return obs_log("SpendSettledAfterRevoke",
                   [policy, USER_TOPIC, "0x" + "aa" * 32],
                   dyn(b"policy inactive"), **kw)


class TestF2StormDefault(unittest.TestCase):
    def test_storm_alerting_on_by_default(self):
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase",
                                   stream_id="0x" + f"{i:064x}")
                      for i in range(10)]
        report = make_detector(chain).run()
        self.assertTrue(report["storm"]["enabled"])
        self.assertTrue(report["storm"]["detected"])

    def test_storm_opt_out(self):
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase",
                                   stream_id="0x" + f"{i:064x}")
                      for i in range(10)]
        report = make_detector(chain, storm_alert=False).run()
        self.assertFalse(report["storm"]["enabled"])
        self.assertFalse(report["storm"]["detected"])
        self.assertEqual(report["storm"]["count"], 10)


class TestF4F6(unittest.TestCase):
    def test_spend_settled_after_revoke_watched(self):
        chain = chain_with([revoke_log()])
        report = make_detector(chain).run()
        self.assertEqual(
            report["eventScan"]["counts"]["SpendSettledAfterRevoke"], 1)
        self.assertTrue(report["attention"])
        self.assertEqual(report["storm"]["count"], 0)  # never a signal
        ev = report["events"]["SpendSettledAfterRevoke"][0]
        self.assertEqual(ev["reason"], "policy inactive")
        self.assertEqual(ev["policyId"], POLICY_ID)

    def test_foreign_policy_settle_not_counted(self):
        log = spend_settled_log(0, policy_id=OTHER_POLICY)
        report = make_detector(chain_with([log])).run()
        self.assertFalse(report["attention"])
        self.assertEqual(report["storm"]["count"], 0)
        self.assertEqual(report["eventScan"]["spendSettledZeroStream"], 0)
        self.assertEqual(report["eventScan"]["foreignPolicySpendSettled"], 1)

    def test_bound_policy_settle_counted(self):
        report = make_detector(
            chain_with([spend_settled_log(0)])).run()
        self.assertTrue(report["attention"])
        self.assertEqual(report["storm"]["count"], 1)

    def test_foreign_policy_observable_not_attention(self):
        report = make_detector(
            chain_with([revoke_log(policy=OTHER_POLICY)])).run()
        self.assertFalse(report["attention"])
        self.assertEqual(report["eventScan"]["observableForeignCount"], 1)


class TestObservable(unittest.TestCase):
    def test_paused_unpaused_record_failed_attention(self):
        logs = [
            obs_log("Paused", data=bytes.fromhex("00" * 12 + "aa" * 20),
                    log_index=0),
            obs_log("SpendRecordFailed", [POLICY_ID, USER_TOPIC],
                    (123).to_bytes(32, "big") + dyn(b"nope")[0:0]
                    + (64).to_bytes(32, "big")
                    + (4).to_bytes(32, "big") + b"nope".ljust(32, b"\x00"),
                    log_index=1),
        ]
        report = make_detector(chain_with(logs)).run()
        self.assertEqual(report["eventScan"]["counts"]["Paused"], 1)
        self.assertEqual(
            report["eventScan"]["counts"]["SpendRecordFailed"], 1)
        self.assertTrue(report["attention"])
        self.assertEqual(report["verdict"], "HEALTHY")  # precedence held
        ev = report["events"]["SpendRecordFailed"][0]
        self.assertEqual(ev["amount"], 123)
        self.assertEqual(ev["reasonHex"], "0x" + b"nope".hex())

    def test_defender_and_registry_scan_observable(self):
        chain = FakeChain()
        chain.logs = [
            obs_log("CircuitBreakerTripped",
                    ["0x" + "00" * 12 + "cc" * 20], dyn(b"rate"),
                    address=DEFENDER),
            obs_log("PolicyRevoked", [POLICY_ID], b"", address=REGISTRY,
                    log_index=1),
        ]
        det = make_detector(chain)
        # FakeChain returns all logs for any filter; scan_observable
        # must reject the wrong-family topic as malformed, not decode.
        res = det.scan_observable(0, 100, DEFENDER,
                                  ("CircuitBreakerTripped",))
        self.assertEqual(len(res["events"]), 1)
        self.assertEqual(res["events"][0]["reason"], "rate")
        self.assertEqual(len(res["malformed"]), 1)

    def test_malformed_observable_demotes_healthy(self):
        bad = obs_log("Paused", data=b"\x00" * 16)
        report = make_detector(chain_with([bad])).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_decoder_rejects_wrong_topic_count(self):
        log = obs_log("PolicyRevoked", [], b"")
        with self.assertRaises(Exception):
            _decode_observable_event(log, "PolicyRevoked")

    def test_removed_log_not_counted(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log.update({"removed": True, "blockHash": "0x" + "01" * 32,
                    "logIndex": "0x0", "address": PAYMASTER})
        report = make_detector(chain_with([log])).run()
        self.assertEqual(report["storm"]["count"], 0)
        self.assertFalse(report["attention"])
        self.assertEqual(len(report["eventScan"]["removedLogs"]), 1)

    def test_provenance_fields_on_decoded(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log.update({"blockHash": "0x" + "02" * 32, "logIndex": "0x3",
                    "address": PAYMASTER})
        report = make_detector(chain_with([log])).run()
        ev = report["events"]["StreamPausedFallbackToBase"][0]
        self.assertEqual(ev["blockHash"], "0x" + "02" * 32)
        self.assertEqual(ev["logIndex"], "0x3")
        self.assertEqual(ev["address"], PAYMASTER)
        self.assertFalse(ev["removed"])


class TestMaxLogSpan(unittest.TestCase):
    def test_split_range_default_unchanged(self):
        self.assertEqual(GasPassDetector._split_range(0, 999), [(0, 999)])
        self.assertEqual(GasPassDetector._split_range(0, 1000),
                         [(0, 999), (1000, 1000)])

    def test_split_range_alchemy_span_9(self):
        chunks = GasPassDetector._split_range(0, 99, 9)
        self.assertEqual(len(chunks), 10)
        self.assertTrue(all(b - a <= 9 for a, b in chunks))
        self.assertEqual(chunks[0], (0, 9))
        self.assertEqual(chunks[-1], (90, 99))

    def test_detector_uses_configured_span(self):
        chain = FakeChain()
        det = make_detector(chain, max_log_span=9)
        det.run(from_block=0, to_block=99)
        spans = []
        for method, params in chain.calls:
            if method == "eth_getLogs":
                f = params[0]
                spans.append(int(f["toBlock"], 16)
                             - int(f["fromBlock"], 16))
        self.assertTrue(spans and all(s <= 9 for s in spans))

    def test_invalid_span_rejected(self):
        with self.assertRaises(ValueError):
            make_detector(FakeChain(), max_log_span=-1)
        with self.assertRaises(ValueError):
            make_detector(FakeChain(), max_log_span=True)


class TestRateLimited(unittest.TestCase):
    def test_429_retry_after_parsed(self):
        def fake_urlopen(req, timeout=None):
            raise urllib.error.HTTPError(
                req.full_url, 429, "Too Many Requests",
                {"Retry-After": "17"}, None)
        orig = urllib.request.urlopen
        urllib.request.urlopen = fake_urlopen
        try:
            with self.assertRaises(RateLimitedError) as ctx:
                RpcClient("http://fake:8545").call("eth_blockNumber", [])
            self.assertEqual(ctx.exception.retry_after, 17.0)
        finally:
            urllib.request.urlopen = orig


    def test_429_retry_after_untrusted_values_bounded(self):
        # R2-S1: inf/1e999/huge headers are untrusted RPC output.
        for header, want in (("inf", None), ("1e999", None),
                             ("999999999", 3600.0), ("-5", 0.0)):
            def fake_urlopen(req, timeout=None, _h=header):
                raise urllib.error.HTTPError(
                    req.full_url, 429, "Too Many Requests",
                    {"Retry-After": _h}, None)
            orig = urllib.request.urlopen
            urllib.request.urlopen = fake_urlopen
            try:
                with self.assertRaises(RateLimitedError) as ctx:
                    RpcClient("http://fake:8545").call("eth_blockNumber", [])
                self.assertEqual(ctx.exception.retry_after, want, header)
            finally:
                urllib.request.urlopen = orig


if __name__ == "__main__":
    unittest.main()
