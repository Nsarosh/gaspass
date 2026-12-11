"""S3F2 keying verification (Phase 8.5.32, Sergeant 3).

Forge fact (8.5.31 S2, ~/workspace/8528-d2/logs_8531/battery_s2probes.log):
S2P4 revoke + zero-accrued stream settles base-only, settled charge
628,225,000,000,000 wei, ZERO fallback events (FALLBACK_REVOKED /
CANCELLED / PAUSED all 0) — `spendFromStream` is never called, so the
revoke emits nothing. The ONLY on-chain observable of that episode is
the base-only SpendSettled (streamPortion == 0).

BEFORE (measured by logs_8532/probe_s3f2_before.py on the unmodified
8530 tree): the episode already scored 1 storm signal, attention=True,
spendSettledZeroStream=1 and a generic reason — it was never fully
invisible. What was missing was the EPISODE: no named record (no
userOpHash, block, settledCost), and no way to distinguish a lone
zero-accrued settle from a normal fallback episode (1 named event + 1
base-only SpendSettled = 2 signals).

AFTER (this change): every base-only SpendSettled is a named record in
eventScan.baseOnlySettlements, and lone ones (zero named fallback
events in the window — the S2P4 signature) are counted separately in
eventScan.loneBaseOnlySettlements with a dedicated reason. Storm count,
verdict and exit-code behaviour are unchanged.

Documented limitation: from the SpendSettled alone the detector cannot
tell a zero-accrued REVOKE from a zero-accrued CANCEL — both emit
nothing and settle base-only. The record names the shape
("zero-accrued revoke/cancel"), not the trigger. Watching the
SpendSettledAfterRevoke event itself (F4) would need a fifth scan
topic and is out of scope here.
"""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests_adversarial"))

from test_detector import (  # noqa: E402
    POLICY_ID,
    FakeChain,
    make_detector,
    spend_settled_log,
    fallback_log,
)
from detector.gaspass_detector import EVENT_TOPICS  # noqa: E402

GWEI = 10 ** 9


def s2p4_shaped_log(user_op_hash="0x" + "aa" * 32, log_index=0):
    """A SpendSettled in the exact S2P4 shape: mode 0, pre-postOp
    actualGasCost 270,155 gwei, streamPortion 0, basePortion 920,155
    gwei, postOpGasReserveCost 650,000 gwei => settledCost 920,155 gwei,
    all base. (The S2P4 forge charge 628,225 gwei is the realised UOE
    cost; the settled cost here follows the S4-OBS-1 V2 shape.)"""
    data = b"".join([
        (0).to_bytes(32, "big"),
        (270_155 * GWEI).to_bytes(32, "big"),
        (0).to_bytes(32, "big"),
        (920_155 * GWEI).to_bytes(32, "big"),
        (650_000 * GWEI).to_bytes(32, "big"),
    ])
    return {
        "topics": [EVENT_TOPICS["SpendSettled"],
                   POLICY_ID,  # bound policy (Candidate B F6 filtering)
                   "0x" + "00" * 12 + "dd" * 20,
                   user_op_hash],
        "data": "0x" + data.hex(),
        "blockNumber": "0x64",
        "transactionHash": "0x" + "ff" * 32,
        "logIndex": hex(log_index),
    }


def det(logs):
    """test_detector.FakeChain takes no logs kwarg — assign after build."""
    chain = FakeChain()
    chain.logs = list(logs)
    return make_detector(chain)


class TestS3F2Keying(unittest.TestCase):
    def test_s2p4_revoke_zero_accrued_is_observable(self):
        """The S2P4 episode: 1 base-only SpendSettled, 0 fallback events
        => named episode record + lone count 1 + dedicated reason."""
        report = det([s2p4_shaped_log()]).run()
        es = report["eventScan"]
        self.assertTrue(report["attention"])
        self.assertEqual(es["counts"]["SpendSettled"], 1)
        self.assertEqual(es["spendSettledZeroStream"], 1)
        self.assertEqual(report["storm"]["count"], 1)
        self.assertEqual(len(es["baseOnlySettlements"]), 1)
        ep = es["baseOnlySettlements"][0]
        self.assertEqual(ep["userOpHash"], "0x" + "aa" * 32)
        self.assertEqual(ep["streamPortion"], 0)
        self.assertEqual(ep["basePortion"], 920_155 * GWEI)
        self.assertEqual(ep["settledCost"], 920_155 * GWEI)
        self.assertEqual(ep["postOpGasReserveCost"], 650_000 * GWEI)
        self.assertEqual(es["loneBaseOnlySettlements"], 1)
        self.assertTrue(any("LONE base-only" in r for r in report["reasons"]),
                        f"no LONE reason in {report['reasons']}")

    def test_cancel_zero_accrued_same_signature(self):
        """Zero-accrued cancel is indistinguishable from revoke from the
        SpendSettled alone — same record, same lone count. The reason
        names the shape (revoke/cancel), not a single trigger."""
        report = det([s2p4_shaped_log("0x" + "bb" * 32)]).run()
        self.assertEqual(report["eventScan"]["loneBaseOnlySettlements"], 1)
        self.assertTrue(any("zero-accrued revoke/cancel" in r
                            for r in report["reasons"]))

    def test_normal_fallback_episode_is_not_lone(self):
        """Normal episode: 1 named fallback + 1 base-only SpendSettled
        => 2 storm signals, episode recorded, lone count 0, no LONE
        reason (the named event already identifies the trigger)."""
        report = det([
            fallback_log("StreamPausedFallbackToBase"),
            s2p4_shaped_log(),
        ]).run()
        es = report["eventScan"]
        self.assertEqual(report["storm"]["count"], 2)
        self.assertEqual(len(es["baseOnlySettlements"]), 1)
        self.assertEqual(es["loneBaseOnlySettlements"], 0)
        self.assertFalse(any("LONE base-only" in r for r in report["reasons"]))

    def test_stream_settle_not_keyed(self):
        """A SpendSettled WITH a stream portion is a normal stream
        settle: no episode record, no lone count, no attention."""
        report = det([spend_settled_log(10 ** 15)]).run()
        es = report["eventScan"]
        self.assertEqual(es["spendSettledZeroStream"], 0)
        self.assertEqual(es["baseOnlySettlements"], [])
        self.assertEqual(es["loneBaseOnlySettlements"], 0)
        self.assertEqual(report["storm"]["count"], 0)
        self.assertFalse(report["attention"])

    def test_two_lone_settles_counted(self):
        report = det([
            s2p4_shaped_log("0x" + "aa" * 32, log_index=0),
            # Distinct logIndex: pagination dedups on (blockNumber,
            # logIndex), so two logs sharing both are one re-delivery.
            s2p4_shaped_log("0x" + "cc" * 32, log_index=1),
        ]).run()
        es = report["eventScan"]
        self.assertEqual(len(es["baseOnlySettlements"]), 2)
        self.assertEqual(es["loneBaseOnlySettlements"], 2)
        self.assertEqual(report["storm"]["count"], 2)
        self.assertEqual(
            {e["userOpHash"] for e in es["baseOnlySettlements"]},
            {"0x" + "aa" * 32, "0x" + "cc" * 32})


if __name__ == "__main__":
    unittest.main()
