"""C4 item #1 (Phase 8.5.60, Sergeant 2 + coordinator D-DEP9): the three D2/B fallback topics.

The 8.5.50 gate-4 table found the D2 topics ABSENT from the
detector (EVENT_SIGNATURES held only 4 entries; 0 occurrences of the
D2 event names anywhere in the tree). Names + signatures confirmed
against the merged tree (GasPassPaymasterLib.sol:463/:474/:1057 and
sdk/src/abis.generated.ts:3656/:3713/:3675) — NOT guessed. Topic0s are
cast-computed (cast 1.10.1, 2026-12-10); the cancelled topic ALSO
matches the topic recorded in the lib doc comment (:471-472). The
third event (pin-mismatch) was added by the coordinator in 8.5.60
(D-DEP9): S1/S2 keyed on the first two only; S3 found the pin-mismatch
event at 0 hits.

The D2 events join the fallback scan, the fallback count and the storm
breakdown, decoded exactly like the three shipped fallback events
(same (bytes32 indexed streamId, uint256 amount) layout). A D2 episode
(1 named event + 1 base-only SpendSettled) counts 2 storm signals,
exactly like a shipped-fallback episode.
"""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))

from test_detector import FakeChain, fallback_log, make_detector, spend_settled_log  # noqa: E402
from detector.gaspass_detector import (  # noqa: E402
    EVENT_SIGNATURES,
    EVENT_TOPICS,
    EXPECTED_TOPICS,
    FALLBACK_EVENT_NAMES,
    OBSERVABLE_TOPICS,
    PAYMASTER_OBSERVABLE_NAMES,
)

# Cast-computed topic0s (cast 1.10.1, 2026-12-10), hardcoded here so the
# log builders work even on the UNMODIFIED port (where the names are
# absent from EVENT_TOPICS) — the fail-before run then shows the old
# detector recording the D2 log as malformed (unknown topic0) instead of
# decoding it.
D2_CANCELLED_TOPIC = "0x38e50b68fd37be27d22a7f762122656527468c1abb3f1166aab3bb7e065cd6d3"
D2_REVOKED_TOPIC = "0xf56351542963c7b756c470cc744224acdd6b5024ba7ac67f91d85fe9aed05908"
# Coordinator (8.5.60, D-DEP9): cast 1.10.1, 2026-12-10.
D2_PINMISMATCH_TOPIC = "0xbfb6a4769943a8cb75c6b8ed671092dec3f034d1979c853e998f760812e5d897"


def d2_log(name, stream_id="0x" + "01" * 32, amount=10 ** 15, log_index=0):
    topic = {
        "StreamCancelledFallbackToBase": D2_CANCELLED_TOPIC,
        "StreamSpenderRevokedFallbackToBase": D2_REVOKED_TOPIC,
        "StreamControllerPinMismatchFallbackToBase": D2_PINMISMATCH_TOPIC,
    }[name]
    return {
        "topics": [topic, stream_id],
        "data": "0x" + amount.to_bytes(32, "big").hex(),
        "blockNumber": "0x64",
        "transactionHash": "0x" + "ee" * 32,
        "logIndex": hex(log_index),
    }


def det(logs):
    chain = FakeChain()
    chain.logs = list(logs)
    return make_detector(chain)


class TestD2TopicsRegistered(unittest.TestCase):
    def test_all_three_d2_names_in_signatures(self):
        for name in ("StreamCancelledFallbackToBase",
                     "StreamSpenderRevokedFallbackToBase",
                     "StreamControllerPinMismatchFallbackToBase"):
            self.assertIn(name, EVENT_SIGNATURES)
            self.assertIn(name, EXPECTED_TOPICS)
            self.assertIn(name, EVENT_TOPICS)

    def test_d2_signatures_are_the_contract_signatures(self):
        self.assertEqual(
            EVENT_SIGNATURES["StreamCancelledFallbackToBase"],
            "StreamCancelledFallbackToBase(bytes32,uint256)")
        self.assertEqual(
            EVENT_SIGNATURES["StreamSpenderRevokedFallbackToBase"],
            "StreamSpenderRevokedFallbackToBase(bytes32,uint256)")
        self.assertEqual(
            EVENT_SIGNATURES["StreamControllerPinMismatchFallbackToBase"],
            "StreamControllerPinMismatchFallbackToBase(bytes32,uint256)")

    def test_d2_topics_match_cast(self):
        # The import-time keccak-vs-cast cross-check already enforces
        # this (a mismatch refuses the import); assert the values
        # explicitly so the test names them.
        self.assertEqual(EVENT_TOPICS["StreamCancelledFallbackToBase"],
                         D2_CANCELLED_TOPIC)
        self.assertEqual(EVENT_TOPICS["StreamSpenderRevokedFallbackToBase"],
                         D2_REVOKED_TOPIC)
        self.assertEqual(EVENT_TOPICS["StreamControllerPinMismatchFallbackToBase"],
                         D2_PINMISMATCH_TOPIC)

    def test_fallback_name_list_has_six(self):
        self.assertEqual(FALLBACK_EVENT_NAMES, (
            "StreamPausedFallbackToBase",
            "StreamStipendExhaustionFallbackToBase",
            "StreamDebitUnverifiedFallbackToBase",
            "StreamCancelledFallbackToBase",
            "StreamSpenderRevokedFallbackToBase",
            "StreamControllerPinMismatchFallbackToBase",
        ))


class TestD2ScanDecoding(unittest.TestCase):
    def test_cancelled_fallback_decodes(self):
        report = det([d2_log("StreamCancelledFallbackToBase")]).run()
        es = report["eventScan"]
        self.assertEqual(es["counts"]["StreamCancelledFallbackToBase"], 1)
        ev = report["events"]["StreamCancelledFallbackToBase"][0]
        self.assertEqual(ev["streamId"], "0x" + "01" * 32)
        self.assertEqual(ev["amount"], 10 ** 15)
        self.assertEqual(report["storm"]["count"], 1)
        self.assertEqual(
            report["storm"]["breakdown"]["StreamCancelledFallbackToBase"], 1)
        self.assertTrue(report["attention"])

    def test_revoked_fallback_decodes(self):
        report = det([d2_log("StreamSpenderRevokedFallbackToBase",
                             stream_id="0x" + "02" * 32,
                             amount=2 * 10 ** 15)]).run()
        es = report["eventScan"]
        self.assertEqual(es["counts"]["StreamSpenderRevokedFallbackToBase"], 1)
        ev = report["events"]["StreamSpenderRevokedFallbackToBase"][0]
        self.assertEqual(ev["streamId"], "0x" + "02" * 32)
        self.assertEqual(ev["amount"], 2 * 10 ** 15)
        self.assertEqual(report["storm"]["count"], 1)
        self.assertEqual(
            report["storm"]["breakdown"]["StreamSpenderRevokedFallbackToBase"], 1)

    def test_pinmismatch_fallback_decodes(self):
        report = det([d2_log("StreamControllerPinMismatchFallbackToBase",
                             stream_id="0x" + "03" * 32,
                             amount=3 * 10 ** 15)]).run()
        es = report["eventScan"]
        self.assertEqual(es["counts"]["StreamControllerPinMismatchFallbackToBase"], 1)
        ev = report["events"]["StreamControllerPinMismatchFallbackToBase"][0]
        self.assertEqual(ev["streamId"], "0x" + "03" * 32)
        self.assertEqual(ev["amount"], 3 * 10 ** 15)
        self.assertEqual(report["storm"]["count"], 1)
        self.assertEqual(
            report["storm"]["breakdown"]["StreamControllerPinMismatchFallbackToBase"], 1)

    def test_d2_episode_counts_two_storm_signals(self):
        """1 D2 event + 1 base-only SpendSettled = 2 signals, exactly
        like a shipped-fallback episode (1 named event + 1 settle)."""
        report = det([
            d2_log("StreamCancelledFallbackToBase"),
            spend_settled_log(0),
        ]).run()
        self.assertEqual(report["storm"]["count"], 2)
        self.assertEqual(report["eventScan"]["spendSettledZeroStream"], 1)
        self.assertEqual(report["eventScan"]["loneBaseOnlySettlements"], 0)

    def test_scan_filter_carries_seven_topics(self):
        """The eth_getLogs filter pins exactly the six fallback topics
        + SpendSettled + the paymaster observable family (Candidate B;
        the UOE-style filter-pin rule, applied to the fallback scan)."""
        chain = FakeChain()
        det_obj = make_detector(chain)
        det_obj.run()
        filt = [c for c in chain.calls if c[0] == "eth_getLogs"][0][1][0]
        self.assertEqual(filt["address"], "0x" + "aa" * 20)
        self.assertEqual(filt["topics"], [[
            EVENT_TOPICS[name] for name in FALLBACK_EVENT_NAMES
            + ("SpendSettled",)
        ] + [OBSERVABLE_TOPICS[name]
             for name in PAYMASTER_OBSERVABLE_NAMES]])

    def test_malformed_d2_log_is_malformed_not_decoded(self):
        """D4 applies to the new topics too: a D2 log with the wrong
        data length is malformed and demotes HEALTHY to UNKNOWN."""
        bad = d2_log("StreamCancelledFallbackToBase")
        bad["data"] = "0x" + (123).to_bytes(16, "big").hex()
        report = det([bad]).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertEqual(report["eventScan"]["counts"]["StreamCancelledFallbackToBase"], 0)
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)

    def test_old_fallback_counts_unchanged(self):
        """The three shipped topics still decode exactly as before; the
        new zero-count keys do not disturb existing counts."""
        report = det([fallback_log("StreamPausedFallbackToBase")]).run()
        es = report["eventScan"]
        self.assertEqual(es["counts"]["StreamPausedFallbackToBase"], 1)
        self.assertEqual(es["counts"]["StreamCancelledFallbackToBase"], 0)
        self.assertEqual(es["counts"]["StreamSpenderRevokedFallbackToBase"], 0)
        self.assertEqual(es["counts"]["StreamControllerPinMismatchFallbackToBase"], 0)
        self.assertEqual(report["storm"]["count"], 1)


if __name__ == "__main__":
    unittest.main()
