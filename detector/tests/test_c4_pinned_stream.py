"""C4 item #3 (Phase 8.5.60, Sergeant 2): correlation with the pinned
stream id.

The 8.5.50 gate-4 table found this ABSENT — "pinned" in the detector
meant pinned blocks/snapshots, not event/stream-id matching. When the
operator pins a stream id (--pinned-stream-id, config, never hardcoded
— the RIG pin is REHEARSAL-ONLY):
  * fallback events (which carry streamId) are partitioned into
    matched / other-stream;
  * base-only SpendSettleds (which carry NO streamId) are resolved via
    the paymaster's streamOf(policyId, user) view at the pinned block
    and partitioned the same way (resolved / unlinked / unknown).
Observability only: no verdict, no storm-count, no exit-code change.
Without a pin, correlation is off and the run is exactly the
pre-8.5.60 run (no streamOf call is issued at all).
"""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))

from test_detector import (  # noqa: E402
    FakeChain, PAYMASTER, POLICY_ID, fallback_log, make_detector,
    spend_settled_log,
)
from test_s3f2_keying import s2p4_shaped_log  # noqa: E402
from detector.gaspass_detector import SELECTORS  # noqa: E402

PINNED = "0x" + "ab" * 32
OTHER_STREAM = "0x" + "cd" * 32
# The 20-byte user address (the s2p4 log carries it as a 32-byte topic
# word, "0x" + "00"*12 + "dd"*20; the detector decodes it to this).
USER = "0x" + "dd" * 20


class StreamOfChain(FakeChain):
    """FakeChain + a streamOf(policyId, user) mapping. stream_of maps
    (policyId.lower(), user.lower()) -> stream id hex (or None for
    bytes32(0) = unlinked). When stream_of_raises is set, the streamOf
    call raises RpcError (unreadable)."""

    def __init__(self, *args, stream_of=None, stream_of_raises=False, **kwargs):
        super().__init__(*args, **kwargs)
        self.stream_of = stream_of or {}
        self.stream_of_raises = stream_of_raises

    def __call__(self, method, params):
        if method == "eth_call":
            data = params[0]["data"]
            if data[:10] == SELECTORS["streamOf"]:
                from detector.gaspass_detector import RpcError
                if self.stream_of_raises:
                    raise RpcError("fake: streamOf reverted")
                policy_id = "0x" + data[10:74]
                user = "0x" + data[74 + 24:138]
                sid = self.stream_of.get((policy_id.lower(), user.lower()))
                return "0x" + ("00" * 32 if sid is None else sid[2:])
        return super().__call__(method, params)


def det(logs, stream_of=None, stream_of_raises=False, **kwargs):
    chain = StreamOfChain(stream_of=stream_of,
                          stream_of_raises=stream_of_raises)
    chain.logs = list(logs)
    return make_detector(chain, **kwargs)


def streamof_calls(chain):
    return [c for c in chain.calls
            if c[0] == "eth_call"
            and c[1][0]["data"][:10] == SELECTORS["streamOf"]]


class TestPinnedStreamOff(unittest.TestCase):
    def test_no_pin_means_no_correlation_section(self):
        report = det([fallback_log("StreamPausedFallbackToBase")]).run()
        ps = report["pinnedStream"]
        self.assertFalse(ps["configured"])
        self.assertIsNone(ps["streamId"])
        self.assertEqual(ps["matchedCount"], 0)
        self.assertEqual(ps["otherCount"], 0)

    def test_no_pin_means_no_streamof_call(self):
        """Without a pin the detector must not spend RPC calls resolving
        stream ids — the run is exactly the pre-8.5.60 run."""
        chain = StreamOfChain()
        chain.logs = [s2p4_shaped_log()]
        make_detector(chain).run()
        self.assertEqual(streamof_calls(chain), [])

    def test_no_pin_base_only_record_unresolved(self):
        report = det([s2p4_shaped_log()]).run()
        rec = report["eventScan"]["baseOnlySettlements"][0]
        self.assertIsNone(rec["streamId"])
        self.assertEqual(rec["streamIdResolution"], "not-resolved")


class TestPinnedStreamFallback(unittest.TestCase):
    def test_matched_fallback_event(self):
        report = det([fallback_log("StreamPausedFallbackToBase",
                                   stream_id=PINNED)],
                     pinned_stream_id=PINNED).run()
        ps = report["pinnedStream"]
        self.assertTrue(ps["configured"])
        self.assertEqual(ps["streamId"], PINNED)
        self.assertEqual(ps["matchedCount"], 1)
        self.assertEqual(ps["otherCount"], 0)
        self.assertEqual(len(ps["matchedFallbackEvents"]), 1)
        self.assertEqual(ps["matchedFallbackEvents"][0]["streamId"], PINNED)
        self.assertEqual(ps["matchedFallbackEvents"][0]["event"],
                         "StreamPausedFallbackToBase")
        self.assertTrue(any("pinned stream" in r and "match" in r
                            for r in report["reasons"]))

    def test_other_stream_fallback_event(self):
        report = det([fallback_log("StreamPausedFallbackToBase",
                                   stream_id=OTHER_STREAM)],
                     pinned_stream_id=PINNED).run()
        ps = report["pinnedStream"]
        self.assertEqual(ps["matchedCount"], 0)
        self.assertEqual(ps["otherCount"], 1)
        self.assertEqual(len(ps["otherStreamFallbackEvents"]), 1)
        self.assertTrue(any("OTHER streams" in r for r in report["reasons"]))

    def test_d2_fallback_event_on_pinned_stream_matches(self):
        from test_c4_d2_topics import d2_log
        report = det([d2_log("StreamCancelledFallbackToBase",
                             stream_id=PINNED)],
                     pinned_stream_id=PINNED).run()
        ps = report["pinnedStream"]
        self.assertEqual(ps["matchedCount"], 1)
        self.assertEqual(ps["matchedFallbackEvents"][0]["event"],
                         "StreamCancelledFallbackToBase")

    def test_verdict_and_storm_unchanged_by_correlation(self):
        """Correlation is observability only: a matched D2 event still
        reports HEALTHY (attention only) with the same storm count."""
        report = det([fallback_log("StreamPausedFallbackToBase",
                                   stream_id=PINNED)],
                     pinned_stream_id=PINNED).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["storm"]["count"], 1)

    def test_invalid_pinned_id_is_usage_error(self):
        from detector.gaspass_detector import GasPassDetector
        with self.assertRaises(ValueError):
            GasPassDetector(rpc_url="http://fake:8545", paymaster=PAYMASTER,
                            chain_id=31337, pinned_stream_id="0x1234")


class TestPinnedStreamBaseOnly(unittest.TestCase):
    def test_base_only_resolves_to_pinned_stream(self):
        """The S2P4-shaped settle (policy 0x1111..., user 0xdddd...)
        resolves via streamOf to the pinned id."""
        chain = StreamOfChain(stream_of={
            ("0x" + "11" * 32, USER): PINNED,
        })
        chain.logs = [s2p4_shaped_log()]
        report = make_detector(chain, pinned_stream_id=PINNED).run()
        rec = report["eventScan"]["baseOnlySettlements"][0]
        self.assertEqual(rec["streamId"], PINNED)
        self.assertEqual(rec["streamIdResolution"], "resolved")
        ps = report["pinnedStream"]
        self.assertEqual(ps["matchedCount"], 1)
        self.assertEqual(len(ps["matchedBaseOnlySettlements"]), 1)

    def test_base_only_resolves_to_other_stream(self):
        chain = StreamOfChain(stream_of={
            ("0x" + "11" * 32, USER): OTHER_STREAM,
        })
        chain.logs = [s2p4_shaped_log()]
        report = make_detector(chain, pinned_stream_id=PINNED).run()
        ps = report["pinnedStream"]
        self.assertEqual(ps["matchedCount"], 0)
        self.assertEqual(ps["otherCount"], 1)
        self.assertEqual(len(ps["otherStreamBaseOnlySettlements"]), 1)

    def test_base_only_unlinked_is_unresolved_not_matched(self):
        """streamOf returning bytes32(0) means unlinked at the pinned
        block — it must NOT match the pin and must NOT be reported as
        another stream's settle either."""
        chain = StreamOfChain(stream_of={})
        chain.logs = [s2p4_shaped_log()]
        report = make_detector(chain, pinned_stream_id=PINNED).run()
        rec = report["eventScan"]["baseOnlySettlements"][0]
        self.assertIsNone(rec["streamId"])
        self.assertEqual(rec["streamIdResolution"], "unlinked")
        ps = report["pinnedStream"]
        self.assertEqual(ps["matchedCount"], 0)
        self.assertEqual(ps["otherCount"], 0)
        self.assertEqual(len(ps["unresolvedBaseOnlySettlements"]), 1)

    def test_base_only_unreadable_is_unknown_not_fatal(self):
        """A reverting streamOf read must not fail the run: the settle
        is unresolved and the verdict stands."""
        chain = StreamOfChain(stream_of_raises=True)
        chain.logs = [s2p4_shaped_log()]
        report = make_detector(chain, pinned_stream_id=PINNED).run()
        rec = report["eventScan"]["baseOnlySettlements"][0]
        self.assertIsNone(rec["streamId"])
        self.assertEqual(rec["streamIdResolution"], "unknown")
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["storm"]["count"], 1)

    def test_stream_settle_is_not_resolved(self):
        """Only BASE-ONLY SpendSettleds are resolved: a normal stream
        settle (streamPortion != 0) issues no streamOf call."""
        chain = StreamOfChain(stream_of={
            (POLICY_ID.lower(), USER): PINNED,
        })
        chain.logs = [spend_settled_log(10 ** 15)]
        make_detector(chain, pinned_stream_id=PINNED).run()
        self.assertEqual(streamof_calls(chain), [])


if __name__ == "__main__":
    unittest.main()
