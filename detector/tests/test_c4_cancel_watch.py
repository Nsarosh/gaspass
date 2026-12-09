"""C4 item #5 (Phase 8.5.60, Sergeant 2): S4F8 — a cancel event is
treated as "cancel, revoke status unknown".

The 8.5.50 gate-4 table found this ABSENT — no cancel/revoke event
handling at all. StreamCancelled(bytes32 indexed streamId, uint256
forfeited) is emitted by the stream controller (GasStreamController
cancelStream, merged tree :141/:410); cancelling a stream and revoking
its spender are separate owner actions (cancelStream vs setSpender),
so the event carries no revoke information and the detector infers
none — each cancellation is recorded with revokeStatus "unknown".

The watch is a SEPARATE, DEFAULT-OFF capability (same posture as the
UOE monitor and F2 storm alerting): when OFF, run() issues no extra
RPC call and behaves exactly as the pre-8.5.60 run. When ON, findings
are attention + reasons only: never a verdict change, never a storm
signal.
"""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))

from test_detector import (  # noqa: E402
    FakeChain, PAYMASTER, STREAM_CTRL, make_detector,
)
from detector.gaspass_detector import (  # noqa: E402
    CANCEL_EXPECTED_TOPIC,
    CANCEL_TOPIC,
    SELECTORS,
    _decode_stream_cancelled,
)

PINNED = "0x" + "ab" * 32
ZERO_ADDRESS = "0x" + "00" * 20


def cancel_log(stream_id="0x" + "01" * 32, forfeited=3 * 10 ** 15, log_index=0):
    return {
        "topics": [CANCEL_TOPIC, stream_id],
        "data": "0x" + forfeited.to_bytes(32, "big").hex(),
        "blockNumber": "0x64",
        "transactionHash": "0x" + "cc" * 32,
        "logIndex": hex(log_index),
        "address": STREAM_CTRL,
    }


class RoutedChain(FakeChain):
    """FakeChain that routes eth_getLogs by filter, like a real RPC:
    the cancel filter (topics == [CANCEL_TOPIC]) answers from
    cancel_logs only; every other filter answers from logs. (The stock
    FakeChain returns ALL logs to EVERY filter, which would make the
    fallback scan see cancel logs as malformed and vice versa.)"""

    def __init__(self, *args, controller=STREAM_CTRL,
                 fail_cancel_getlogs=False, **kwargs):
        super().__init__(*args, **kwargs)
        self.cancel_logs = []
        self.controller = controller
        self.fail_cancel_getlogs = fail_cancel_getlogs

    def __call__(self, method, params):
        if method in self.rpc_error_on:
            from detector.gaspass_detector import RpcError
            raise RpcError(f"fake RPC error on {method}")
        if method == "eth_call":
            # Intercepted here (not delegated): record the call like
            # FakeChain does, or call-count assertions see nothing.
            self.calls.append((method, params))
            data = params[0]["data"]
            if (params[0]["to"].lower() == PAYMASTER
                    and data[:10] == SELECTORS["streamController"]):
                return "0x" + "00" * 12 + self.controller[2:]
        if method == "eth_getLogs":
            self.calls.append((method, params))
            filt = params[0]
            if filt.get("topics") == [CANCEL_TOPIC]:
                if self.fail_cancel_getlogs:
                    from detector.gaspass_detector import RpcError
                    raise RpcError("fake: cancel eth_getLogs failed")
                return list(self.cancel_logs)
            return list(self.logs)
        return super().__call__(method, params)


def det(cancel_logs=None, logs=None, **kwargs):
    chain = RoutedChain()
    chain.cancel_logs = list(cancel_logs or [])
    chain.logs = list(logs or [])
    return make_detector(chain, **kwargs)


def cancel_filter_calls(chain):
    return [c for c in chain.calls
            if c[0] == "eth_getLogs"
            and c[1][0].get("topics") == [CANCEL_TOPIC]]


class TestCancelDecoder(unittest.TestCase):
    def test_topic_matches_cast(self):
        self.assertEqual(CANCEL_TOPIC, CANCEL_EXPECTED_TOPIC)

    def test_valid_cancel_decodes(self):
        d = _decode_stream_cancelled(cancel_log())
        self.assertEqual(d["streamId"], "0x" + "01" * 32)
        self.assertEqual(d["forfeited"], 3 * 10 ** 15)

    def test_wrong_topic0_is_malformed(self):
        from detector.gaspass_detector import MalformedResponse
        bad = cancel_log()
        bad["topics"] = ["0x" + "99" * 32, "0x" + "01" * 32]
        with self.assertRaises(MalformedResponse):
            _decode_stream_cancelled(bad)

    def test_short_data_is_malformed(self):
        from detector.gaspass_detector import MalformedResponse
        bad = cancel_log()
        bad["data"] = "0x" + (7).to_bytes(16, "big").hex()
        with self.assertRaises(MalformedResponse):
            _decode_stream_cancelled(bad)

    def test_missing_stream_id_is_malformed(self):
        from detector.gaspass_detector import MalformedResponse
        bad = cancel_log()
        bad["topics"] = [CANCEL_TOPIC]
        with self.assertRaises(MalformedResponse):
            _decode_stream_cancelled(bad)


class TestCancelWatchOff(unittest.TestCase):
    def test_default_off_issues_no_cancel_call(self):
        chain = RoutedChain()
        chain.cancel_logs = [cancel_log()]
        make_detector(chain).run()
        self.assertEqual(cancel_filter_calls(chain), [])

    def test_default_off_reports_not_enabled(self):
        report = det([cancel_log()]).run()
        sc = report["streamCancellations"]
        self.assertFalse(sc["enabled"])
        self.assertFalse(sc["scanned"])
        self.assertEqual(sc["count"], None)
        self.assertFalse(report["attention"])


class TestCancelWatchOn(unittest.TestCase):
    def test_one_cancel_is_recorded_unknown(self):
        report = det([cancel_log()], cancel_watch=True).run()
        sc = report["streamCancellations"]
        self.assertTrue(sc["enabled"])
        self.assertTrue(sc["scanned"])
        self.assertEqual(sc["controller"], STREAM_CTRL)
        self.assertEqual(sc["count"], 1)
        rec = sc["cancellations"][0]
        self.assertEqual(rec["streamId"], "0x" + "01" * 32)
        self.assertEqual(rec["forfeited"], 3 * 10 ** 15)
        self.assertEqual(rec["revokeStatus"], "unknown")
        self.assertIn("cancel, revoke status unknown", rec["treatment"])
        self.assertFalse(rec["pinnedStream"])
        self.assertTrue(report["attention"])
        self.assertTrue(any("cancel, revoke status unknown" in r
                            for r in report["reasons"]))

    def test_cancel_never_changes_verdict_or_storm(self):
        report = det([cancel_log()], cancel_watch=True).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["storm"]["count"], 0)
        self.assertEqual(report["storm"]["detected"], False)

    def test_cancel_filter_pins_controller_and_topic(self):
        chain = RoutedChain()
        chain.cancel_logs = [cancel_log()]
        make_detector(chain, cancel_watch=True).run()
        calls = cancel_filter_calls(chain)
        self.assertEqual(len(calls), 1)
        filt = calls[0][1][0]
        self.assertEqual(filt["address"], STREAM_CTRL)
        self.assertEqual(filt["topics"], [CANCEL_TOPIC])

    def test_cancel_on_pinned_stream_flagged(self):
        report = det([cancel_log(stream_id=PINNED)],
                     cancel_watch=True, pinned_stream_id=PINNED).run()
        rec = report["streamCancellations"]["cancellations"][0]
        self.assertTrue(rec["pinnedStream"])

    def test_cancel_on_other_stream_not_flagged(self):
        report = det([cancel_log(stream_id="0x" + "02" * 32)],
                     cancel_watch=True, pinned_stream_id=PINNED).run()
        rec = report["streamCancellations"]["cancellations"][0]
        self.assertFalse(rec["pinnedStream"])

    def test_malformed_cancel_demotes_healthy(self):
        bad = cancel_log()
        bad["data"] = "0x" + (7).to_bytes(16, "big").hex()
        report = det([bad], cancel_watch=True).run()
        sc = report["streamCancellations"]
        self.assertEqual(sc["count"], 0)
        self.assertEqual(len(sc["malformedLogs"]), 1)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertTrue(any("D4 fail-closed (cancel window)" in r
                            for r in report["reasons"]))

    def test_zero_controller_skips_scan(self):
        chain = RoutedChain(controller=ZERO_ADDRESS)
        chain.cancel_logs = [cancel_log()]
        report = make_detector(chain, cancel_watch=True).run()
        sc = report["streamCancellations"]
        self.assertFalse(sc["scanned"])
        self.assertIn("zero address", sc["reason"])
        self.assertEqual(cancel_filter_calls(chain), [])
        self.assertEqual(report["verdict"], "HEALTHY")

    def test_cancel_scan_failure_fails_closed(self):
        """A failing cancel scan (RPC error) fails the run to UNKNOWN,
        never reports "0 cancellations" — while the fallback scan
        itself succeeds, so the failure is the cancel scan's own."""
        chain = RoutedChain(fail_cancel_getlogs=True)
        report = make_detector(chain, cancel_watch=True).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertTrue(any("eth_getLogs" in r for r in report["reasons"]))


class TestCancelCli(unittest.TestCase):
    def test_help_lists_cancel_watch(self):
        import io
        from contextlib import redirect_stdout
        from detector.gaspass_detector import main
        buf = io.StringIO()
        with redirect_stdout(buf):
            with self.assertRaises(SystemExit) as ctx:
                main(["--help"])
        self.assertEqual(ctx.exception.code, 0)
        self.assertIn("--cancel-watch", buf.getvalue())


if __name__ == "__main__":
    unittest.main()
