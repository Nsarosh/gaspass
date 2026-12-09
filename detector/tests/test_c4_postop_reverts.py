"""C4 item #6 (Phase 8.5.60, Sergeant 2): StreamDebitFailed /
StreamNotFound postOp-revert watches as drain signals (S4F1/S4F5).

The 8.5.50 gate-4 table found this ABSENT — 0 occurrences in the
detector. StreamDebitFailed / StreamNotFound are ERRORS, not events, so
they cannot be watched via eth_getLogs directly. The on-chain observable
of a postOp revert is the EntryPoint v0.7 event
  PostOpRevertReason(bytes32 indexed userOpHash, address indexed sender,
    uint256 nonce, bytes revertReason)
verified against the @account-abstraction/contracts 0.7.0 artifact
(EntryPoint.json). The drain errors are identified by the 4-byte error
selector at the head of the ABI-encoded revertReason bytes.

v0.7 carries NO paymaster topic (v0.6 did; v0.7 removed it and added
nonce), so the filter cannot restrict to our paymaster: attribution is
by JOINING to UserOperationEvent on userOpHash in the same window (the
UOE carries the paymaster). Only reverts attributed to THIS paymaster
are drain signals; other-paymaster reverts are recorded separately and
unattributed reverts (no matching UOE in the window) are never silently
counted as ours.

The watch is a SEPARATE, DEFAULT-OFF capability (same posture as the
UOE monitor and F2 storm alerting). Findings are attention + reasons
only: never a verdict change, never a storm signal. LIVE DECODING
STAYS INCONCLUSIVE until actual live PostOpRevertReason logs are
observed.
"""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))

from test_detector import FakeChain, PAYMASTER, make_detector  # noqa: E402
from detector.gaspass_detector import (  # noqa: E402
    POST_OP_REVERT_EXPECTED_TOPIC,
    POST_OP_REVERT_TOPIC,
    STREAM_DEBIT_FAILED_SELECTOR,
    STREAM_NOT_FOUND_SELECTOR,
    UOE_TOPIC,
    _decode_post_op_revert,
)

OTHER_PAYMASTER = "0x" + "33" * 20
SENDER = "0x" + "44" * 20
STREAM_ID = "0x" + "ab" * 32
UOH = "0x" + "aa" * 32


def _encode_reason(reason: bytes) -> str:
    """ABI-encode (uint256 nonce=0, bytes reason) as log data."""
    padded = ((len(reason) + 31) // 32) * 32
    data = (b"".join([
        (0).to_bytes(32, "big"),
        (64).to_bytes(32, "big"),
        len(reason).to_bytes(32, "big"),
        reason + b"\x00" * (padded - len(reason)),
    ]))
    return "0x" + data.hex()


def debit_failed_reason(stream_id=STREAM_ID, amount=7 * 10 ** 15):
    return (bytes.fromhex(STREAM_DEBIT_FAILED_SELECTOR[2:])
            + bytes.fromhex(stream_id[2:])
            + amount.to_bytes(32, "big"))


def not_found_reason(stream_id=STREAM_ID):
    return (bytes.fromhex(STREAM_NOT_FOUND_SELECTOR[2:])
            + bytes.fromhex(stream_id[2:]))


def postop_log(user_op_hash=UOH, reason=b"", log_index=0):
    return {
        "topics": [POST_OP_REVERT_TOPIC, user_op_hash,
                   "0x" + "00" * 12 + SENDER[2:]],
        "data": _encode_reason(reason),
        "blockNumber": "0x64",
        "transactionHash": "0x" + "bb" * 32,
        "logIndex": hex(log_index),
        "address": "0x" + "bb" * 20,
    }


def uoe_log(user_op_hash=UOH, paymaster=PAYMASTER, log_index=0):
    data = b"".join([
        (7).to_bytes(32, "big"),
        (0).to_bytes(32, "big"),  # success=false: the op reverted
        (10 ** 15).to_bytes(32, "big"),
        (21000).to_bytes(32, "big"),
    ])
    return {
        "topics": [UOE_TOPIC, user_op_hash,
                   "0x" + "00" * 12 + SENDER[2:],
                   "0x" + "00" * 12 + paymaster[2:]],
        "data": "0x" + data.hex(),
        "blockNumber": "0x64",
        "transactionHash": "0x" + "aa" * 32,
        "logIndex": hex(log_index),
    }


class RoutedChain(FakeChain):
    """FakeChain that routes eth_getLogs by filter, like a real RPC:
    the postOp filter answers from postop_logs, the UOE filter from
    uoe_pool, every other filter from logs."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.postop_logs = []
        self.uoe_pool = []

    def __call__(self, method, params):
        if method == "eth_getLogs":
            # Intercepted here (not delegated): record the call like
            # FakeChain does, or call-count assertions see nothing.
            self.calls.append((method, params))
            filt = params[0]
            if filt.get("topics") == [POST_OP_REVERT_TOPIC]:
                return list(self.postop_logs)
            if filt.get("topics") == [UOE_TOPIC]:
                return list(self.uoe_pool)
            return list(self.logs)
        return super().__call__(method, params)


def det(postop_logs=None, uoe_pool=None, logs=None, **kwargs):
    chain = RoutedChain()
    chain.postop_logs = list(postop_logs or [])
    chain.uoe_pool = list(uoe_pool or [])
    chain.logs = list(logs or [])
    return make_detector(chain, **kwargs)


def postop_filter_calls(chain):
    return [c for c in chain.calls
            if c[0] == "eth_getLogs"
            and c[1][0].get("topics") == [POST_OP_REVERT_TOPIC]]


class TestPostOpDecoder(unittest.TestCase):
    def test_topic_matches_cast_and_artifact(self):
        self.assertEqual(POST_OP_REVERT_TOPIC, POST_OP_REVERT_EXPECTED_TOPIC)
        self.assertEqual(POST_OP_REVERT_TOPIC,
                         "0xf62676f440ff169a3a9afdbf812e89e7f95975ee8e5c31214ffdef631c5f4792")

    def test_selectors_match_cast(self):
        self.assertEqual(STREAM_DEBIT_FAILED_SELECTOR, "0x8f91dca7")
        self.assertEqual(STREAM_NOT_FOUND_SELECTOR, "0xce6bb620")

    def test_debit_failed_decodes(self):
        d = _decode_post_op_revert(
            postop_log(reason=debit_failed_reason()))
        self.assertEqual(d["error"], "StreamDebitFailed")
        self.assertEqual(d["errorSelector"], STREAM_DEBIT_FAILED_SELECTOR)
        self.assertEqual(d["streamId"], STREAM_ID)
        self.assertEqual(d["amount"], 7 * 10 ** 15)
        self.assertEqual(d["userOpHash"], UOH)
        self.assertEqual(d["sender"], SENDER)
        self.assertEqual(d["nonce"], 0)

    def test_not_found_decodes(self):
        d = _decode_post_op_revert(postop_log(reason=not_found_reason()))
        self.assertEqual(d["error"], "StreamNotFound")
        self.assertEqual(d["streamId"], STREAM_ID)
        self.assertIsNone(d["amount"])

    def test_unknown_selector_is_other(self):
        from detector.gaspass_detector import MalformedResponse  # noqa
        reason = bytes.fromhex("deadbeef") + b"\x00" * 64
        d = _decode_post_op_revert(postop_log(reason=reason))
        self.assertEqual(d["error"], "other")
        self.assertEqual(d["errorSelector"], "0xdeadbeef")
        self.assertIsNone(d["streamId"])

    def test_truncated_debit_failed_is_other_not_forced(self):
        """A 4-byte StreamDebitFailed selector with NO args must not be
        force-decoded into a drain signal."""
        reason = bytes.fromhex(STREAM_DEBIT_FAILED_SELECTOR[2:])
        d = _decode_post_op_revert(postop_log(reason=reason))
        self.assertEqual(d["error"], "other")
        self.assertIsNone(d["streamId"])
        self.assertIsNone(d["amount"])

    def test_short_reason_is_other(self):
        d = _decode_post_op_revert(postop_log(reason=b"\x01\x02"))
        self.assertEqual(d["error"], "other")
        self.assertIsNone(d["errorSelector"])

    def test_bad_offset_is_malformed(self):
        from detector.gaspass_detector import MalformedResponse
        log = postop_log(reason=debit_failed_reason())
        raw = bytearray(bytes.fromhex(log["data"][2:]))
        raw[32:64] = (32).to_bytes(32, "big")  # offset 32, want 64
        log["data"] = "0x" + bytes(raw).hex()
        with self.assertRaises(MalformedResponse):
            _decode_post_op_revert(log)

    def test_wrong_topic_count_is_malformed(self):
        from detector.gaspass_detector import MalformedResponse
        log = postop_log(reason=debit_failed_reason())
        log["topics"] = log["topics"][:2]
        with self.assertRaises(MalformedResponse):
            _decode_post_op_revert(log)


class TestPostOpWatchOff(unittest.TestCase):
    def test_default_off_issues_no_postop_call(self):
        chain = RoutedChain()
        chain.postop_logs = [postop_log(reason=debit_failed_reason())]
        chain.uoe_pool = [uoe_log()]
        make_detector(chain).run()
        self.assertEqual(postop_filter_calls(chain), [])

    def test_default_off_reports_not_enabled(self):
        report = det([postop_log(reason=debit_failed_reason())],
                     uoe_pool=[uoe_log()]).run()
        pr = report["postOpReverts"]
        self.assertFalse(pr["enabled"])
        self.assertFalse(pr["scanned"])
        self.assertFalse(report["attention"])


class TestPostOpWatchOn(unittest.TestCase):
    def test_debit_failed_is_drain_signal(self):
        report = det([postop_log(reason=debit_failed_reason())],
                     uoe_pool=[uoe_log()],
                     post_op_revert_watch=True).run()
        pr = report["postOpReverts"]
        self.assertTrue(pr["enabled"])
        self.assertTrue(pr["scanned"])
        self.assertEqual(pr["count"], 1)
        self.assertEqual(len(pr["streamDebitFailed"]), 1)
        self.assertEqual(pr["streamDebitFailed"][0]["streamId"], STREAM_ID)
        self.assertEqual(pr["streamDebitFailed"][0]["amount"], 7 * 10 ** 15)
        self.assertEqual(len(pr["streamNotFound"]), 0)
        self.assertTrue(report["attention"])
        self.assertTrue(any("StreamDebitFailed" in r and "drain" in r
                            for r in report["reasons"]))

    def test_not_found_is_drain_signal(self):
        report = det([postop_log(reason=not_found_reason())],
                     uoe_pool=[uoe_log()],
                     post_op_revert_watch=True).run()
        pr = report["postOpReverts"]
        self.assertEqual(len(pr["streamNotFound"]), 1)
        self.assertEqual(pr["streamNotFound"][0]["streamId"], STREAM_ID)
        self.assertTrue(any("StreamNotFound" in r for r in report["reasons"]))

    def test_drain_signals_never_change_verdict_or_storm(self):
        report = det([postop_log(reason=debit_failed_reason())],
                     uoe_pool=[uoe_log()],
                     post_op_revert_watch=True).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["storm"]["count"], 0)

    def test_other_paymaster_revert_is_not_our_signal(self):
        report = det([postop_log(reason=debit_failed_reason())],
                     uoe_pool=[uoe_log(paymaster=OTHER_PAYMASTER)],
                     post_op_revert_watch=True).run()
        pr = report["postOpReverts"]
        self.assertEqual(pr["count"], 0)
        self.assertEqual(len(pr["streamDebitFailed"]), 0)
        self.assertEqual(len(pr["otherPaymaster"]), 1)
        self.assertFalse(any("drain" in r for r in report["reasons"]))

    def test_unattributed_revert_is_not_our_signal(self):
        """No matching UOE in the window: the revert is real but its
        paymaster is unknown — recorded unattributed, never silently
        counted as ours."""
        report = det([postop_log(reason=debit_failed_reason())],
                     uoe_pool=[],
                     post_op_revert_watch=True).run()
        pr = report["postOpReverts"]
        self.assertEqual(pr["count"], 0)
        self.assertEqual(len(pr["unattributed"]), 1)
        self.assertTrue(report["attention"])
        self.assertTrue(any("could not be attributed" in r
                            for r in report["reasons"]))

    def test_other_error_attributed_is_recorded_not_drain(self):
        reason = bytes.fromhex("deadbeef") + b"\x00" * 64
        report = det([postop_log(reason=reason)],
                     uoe_pool=[uoe_log()],
                     post_op_revert_watch=True).run()
        pr = report["postOpReverts"]
        self.assertEqual(pr["count"], 1)
        self.assertEqual(len(pr["other"]), 1)
        self.assertEqual(pr["other"][0]["errorSelector"], "0xdeadbeef")

    def test_postop_filter_pins_entrypoint_and_topic(self):
        chain = RoutedChain()
        chain.postop_logs = [postop_log(reason=debit_failed_reason())]
        chain.uoe_pool = [uoe_log()]
        make_detector(chain, post_op_revert_watch=True).run()
        calls = postop_filter_calls(chain)
        self.assertEqual(len(calls), 1)
        filt = calls[0][1][0]
        self.assertEqual(filt["address"], "0x" + "bb" * 20)
        self.assertEqual(filt["topics"], [POST_OP_REVERT_TOPIC])

    def test_malformed_postop_log_demotes_healthy(self):
        bad = postop_log(reason=debit_failed_reason())
        raw = bytearray(bytes.fromhex(bad["data"][2:]))
        raw[32:64] = (32).to_bytes(32, "big")
        bad["data"] = "0x" + bytes(raw).hex()
        report = det([bad], uoe_pool=[uoe_log()],
                     post_op_revert_watch=True).run()
        pr = report["postOpReverts"]
        self.assertEqual(len(pr["malformedLogs"]), 1)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertTrue(any("D4 fail-closed (postOp-revert window)" in r
                            for r in report["reasons"]))


if __name__ == "__main__":
    unittest.main()
