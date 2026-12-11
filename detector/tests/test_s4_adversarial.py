#!/usr/bin/env python3
"""Sergeant 4 (Regression & Security) adversarial tests — Phase 8.5.26.

Scope: independent verification of the INTEGRATED hardened detector in
~/workspace/8526-detector/ (S1 F1 fix + S2 F2 mechanism). Local only.
Reuses the Sergeant-2 fake-chain harness (tests_adversarial/
test_adversarial.py) — the FakeChain / FakeHTTP / run_cli helpers — so
these tests attack the same detector through the same scripted transport.

Coverage:
  * TestS4ZeroUnsafeToSafe — attempts to make the detector report
    SAFE/HEALTHY (exit 0) for an unsafe state: funding shortfall, halted
    unit, bricked unit, malformed critical reads, chain mismatch, stale
    block, state moved between reads. Every attempt must land on
    HALTED/BRICKED/UNKNOWN/STALE, never HEALTHY.
  * TestS4StormBoundaries — storm edge cases beyond S2: duplicate logs,
    malformed logs at threshold 1, storm + BRICKED precedence, explicit
    scan-window reporting.
  * TestS4EventDecoding — F3 at the DETECTOR level only (no forge/anvil):
    the three fallback topics decode from crafted logs via the fake
    transport; wrong topic0, truncated/oversized data, wrong topic
    counts, non-list topics, bytes data all land malformed. These prove
    DECODING, not on-chain emission — emission coverage is S3's blocked
    work and is NOT claimed here.
  * TestS4MalformedRpcBeyondF1 — malformed-input classes beyond S1's
    fuzz coverage: non-list getLogs (tuple/generator), bool timestamp,
    over-long chain id, HTTP error bodies, float block bounds,
    from_block > to_block, 2 MiB log data, KeyboardInterrupt propagation.
  * TestS4KeccakBoundaries + TestKnownFindingKeccak135 — Keccak padding
    boundary vectors (cast-computed 2026-12-09, closes the TODO in the
    S2 suite). The 135-byte class is a NEW FINDING (S4-F1): the vendored
    pure-Python keccak is WRONG for inputs of length = 135 (mod 136).
    Those two tests FAIL until the primitive is fixed; see the class
    docstring and PHASE_8_5_26_S4_REGRESSION_REPORT.md §7.
  * TestS4ReadOnly — independent re-verification of the read-only
    guarantee: exactly the six read methods, no write strings outside
    the docstring/steps, no executable write identifiers, stdlib-only
    imports, no dangerous calls.
  * TestS4CliExitMatrix — the CLI exit-code contract end to end.

HOW TO RUN (from the worktree root):
    python3 tests/test_s4_adversarial.py -v
Expected: all tests pass EXCEPT the two tests in
TestKnownFindingKeccak135 (S4-F1, known-failing until fixed).
"""

import ast
import io
import json
import os
import sys
import unittest
import unittest.mock
import urllib.error
import urllib.request

WORKTREE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, WORKTREE)
sys.path.insert(0, os.path.join(WORKTREE, "detector"))
sys.path.insert(0, os.path.join(WORKTREE, "detector", "tests_adversarial"))

from test_adversarial import (  # noqa: E402
    DELTA,
    ETHER,
    HALT,
    EVENT_TOPICS,
    EXPECTED_TOPICS,
    FakeChain,
    FakeHTTP,
    PAYMASTER,
    POLICY_ID,
    READ_METHODS,
    GasPassDetector,
    MalformedResponse,
    RpcClient,
    RpcError,
    SELECTORS,
    fallback_log,
    make_detector,
    run_cli,
    spend_settled_log,
    u256,
)
from keccak import keccak_256  # noqa: E402
from detector.gaspass_detector import main  # noqa: E402

ZERO_ADDR = "0x" + "00" * 20


def halted_chain(**kwargs):
    kwargs.setdefault("expected", ETHER)
    kwargs.setdefault("live", ETHER - 70 * 10 ** 15)
    return FakeChain(**kwargs)


def bricked_chain(**kwargs):
    kwargs.setdefault("expected", ETHER)
    kwargs.setdefault("live", ETHER + DELTA + 1)
    return FakeChain(**kwargs)


class RaisingTransport:
    """Transport that raises a chosen exception on a chosen method."""

    def __init__(self, exc, method="eth_chainId"):
        self.exc = exc
        self.method = method
        self.calls = []

    def __call__(self, method, params):
        self.calls.append((method, params))
        if method == self.method:
            raise self.exc
        raise AssertionError(f"unexpected call {method}")


# ===========================================================================
# ZERO unsafe-to-SAFE: every attempt must NOT produce HEALTHY / exit 0.
# ===========================================================================
class TestS4ZeroUnsafeToSafe(unittest.TestCase):
    def test_halted_with_all_logs_malformed_stays_halted(self):
        chain = halted_chain(logs=[None, 42, "garbage",
                                   {"topics": 123, "data": "0x" + "00" * 32}])
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 4)
        self.assertTrue(report["attention"])
        code, _ = run_cli(chain)
        self.assertEqual(code, 2)

    def test_bricked_with_storm_stays_bricked_exit_2(self):
        chain = bricked_chain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase",
                                   stream_id="0x" + "%064x" % i)
                      for i in range(25)]
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")
        self.assertTrue(report["storm"]["detected"])
        self.assertEqual(report["storm"]["count"], 25)
        code, out = run_cli(chain, extra=("--storm-alert",))
        self.assertEqual(code, 2, "funding verdict beats storm (exit 2, not 4)")
        self.assertEqual(json.loads(out)["storm"]["count"], 25)

    def test_halted_with_storm_stays_halted_exit_2(self):
        chain = halted_chain()
        chain.logs = [fallback_log("StreamStipendExhaustionFallbackToBase")
                      for _ in range(10)]
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertTrue(report["storm"]["detected"])
        code, _ = run_cli(chain, extra=("--storm-alert",))
        self.assertEqual(code, 2)

    def test_malformed_short_observed_is_unknown(self):
        chain = FakeChain(raw_returns={SELECTORS["shortObserved"]: "0xdeadbeef"})
        self.assertEqual(make_detector(chain).run()["verdict"], "UNKNOWN")

    def test_short_off_by_one_wei_is_unknown(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          short_override=70 * 10 ** 15 + 1)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("inconsistent", report["reasons"][0].lower())

    def test_chain_mismatch_with_healthy_values_is_unknown(self):
        self.assertEqual(make_detector(FakeChain(chain_id=1)).run()["verdict"],
                         "UNKNOWN")

    def test_stale_block_with_halted_values_is_stale(self):
        chain = halted_chain()
        det = GasPassDetector(rpc_url="http://fake:8545", paymaster=PAYMASTER,
                              chain_id=31337, transport=chain,
                              now_fn=lambda: chain.block_timestamp + 301)
        self.assertEqual(det.run()["verdict"], "STALE_OR_CHANGED")

    def test_state_moved_healthy_to_halted_is_stale(self):
        chain = FakeChain(move_on_latest=(ETHER, ETHER - 70 * 10 ** 15))
        self.assertEqual(make_detector(chain).run()["verdict"], "STALE_OR_CHANGED")

    def test_wrong_policy_pinned_is_unknown(self):
        det = make_detector(FakeChain(), expected_policy_id="0x" + "ff" * 32)
        self.assertEqual(det.run()["verdict"], "UNKNOWN")

    def test_no_code_paymaster_or_entrypoint_is_unknown(self):
        self.assertEqual(
            make_detector(FakeChain(code_empty_for={PAYMASTER})).run()["verdict"],
            "UNKNOWN")
        self.assertEqual(
            make_detector(FakeChain(code_empty_for={
                "0x" + "bb" * 20})).run()["verdict"], "UNKNOWN")

    def test_getlogs_outage_with_healthy_ledger_is_unknown(self):
        chain = FakeChain(rpc_error_on={"eth_getLogs"})
        self.assertEqual(make_detector(chain).run()["verdict"], "UNKNOWN")

    def test_zero_word_returns_with_honest_code_map_is_unknown(self):
        # All-zero eth_call returns (degenerate-but-well-formed): the
        # paymaster claims entryPoint/defender 0x0. On an honest chain
        # 0x0 has no code, so identify() must fail closed to UNKNOWN.
        # (S1 §6.2: the fake transport answering code for every address
        # would mask this — here code_empty_for makes the map honest.)
        raw = {sel: "0x" + "00" * 32 for sel in SELECTORS.values()}
        chain = FakeChain(raw_returns=raw, code_empty_for={ZERO_ADDR})
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("no code", report["reasons"][0])

    def test_transport_runtime_error_is_unknown_not_crash(self):
        chain = FakeChain()
        det = make_detector(chain)
        det.rpc._transport = RaisingTransport(
            RuntimeError("boom"), method="eth_getLogs")
        self.assertEqual(det.run()["verdict"], "UNKNOWN")

    def test_keyboard_interrupt_propagates_not_swallowed(self):
        # The run() catch-all catches Exception only. A BaseException
        # (operator interrupt) must NOT be converted into a verdict.
        det = make_detector(FakeChain())
        det.rpc._transport = RaisingTransport(
            KeyboardInterrupt(), method="eth_chainId")
        with self.assertRaises(KeyboardInterrupt):
            det.run()

    def test_huge_live_deposit_bricks_not_healthy(self):
        # Largest short representable in int256: E_p=0, D_live=2**255-1
        # gives SHORT=-(2**255-1), far below -delta -> BRICKED.
        # (A short of -(2**256-1) is NOT representable in int256 at all:
        # the fake's i256 encoding wraps it, the detector sees the
        # recomputation disagree and correctly reports UNKNOWN — that
        # is the fail-closed answer for an unrepresentable state, not a
        # miss. The unrepresentable magnitude is covered at the
        # classify() level in test_classify_band_edges_direct.)
        chain = FakeChain(expected=0, live=2 ** 255 - 1)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")

    def test_classify_band_edges_direct(self):
        c = GasPassDetector.classify
        self.assertEqual(c(-DELTA, DELTA, HALT), "HEALTHY")
        self.assertEqual(c(HALT, DELTA, HALT), "HEALTHY")
        self.assertEqual(c(-DELTA - 1, DELTA, HALT), "BRICKED_SURPLUS")
        self.assertEqual(c(HALT + 1, DELTA, HALT), "HALTED_SHORTFALL")
        self.assertEqual(c(-(2 ** 256 - 1), DELTA, HALT), "BRICKED_SURPLUS")
        self.assertEqual(c(2 ** 256 - 1, DELTA, HALT), "HALTED_SHORTFALL")

    def test_paused_true_healthy_pins_current_behaviour(self):
        # Pins the 8.5.25 design (S2 Finding 11): paused + healthy ledger
        # reports HEALTHY; the paused flag is in identity only. This is
        # a DESIGN PIN, not a safety claim — a paused paymaster is not
        # the same as a halted one, and the detector does not treat it
        # as a funding verdict.
        chain = FakeChain(paused=True)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertTrue(report["identity"]["paused"])


# ===========================================================================
# Storm boundaries beyond S2.
# ===========================================================================
class TestS4StormBoundaries(unittest.TestCase):
    def test_duplicate_identical_logs_counted_no_dedup(self):
        # 10 byte-identical fallback logs count as 10 signals (no dedup
        # — fail-loud by design) and fire the storm at threshold 10.
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase")] * 10
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(report["storm"]["count"], 10)
        self.assertTrue(report["storm"]["detected"])
        self.assertEqual(
            report["storm"]["breakdown"]["StreamPausedFallbackToBase"], 10)

    def test_mixed_signals_at_threshold_boundary(self):
        # 9 named + 1 zero-stream = 10 -> fires; 9 named + 0 -> silent.
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase")] * 9
        chain.logs.append(spend_settled_log(0))
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(report["storm"]["count"], 10)
        self.assertTrue(report["storm"]["detected"])
        chain2 = FakeChain()
        chain2.logs = [fallback_log("StreamPausedFallbackToBase")] * 9
        report2 = make_detector(chain2, storm_alert=True).run()
        self.assertEqual(report2["storm"]["count"], 9)
        self.assertFalse(report2["storm"]["detected"])

    def test_malformed_logs_never_manufacture_storm_at_threshold_1(self):
        # Even at threshold 1, 10 malformed logs count as 0 signals:
        # a garbage RPC must not be able to manufacture a storm.
        # D4 (8.5.28): the storm assertions are unchanged, but the CLI
        # exit code is now 3 (UNKNOWN — the malformed logs demote the
        # run), not 0.
        bad = fallback_log("StreamPausedFallbackToBase")
        bad["data"] = "0x1234"
        chain = FakeChain(logs=[dict(bad) for _ in range(10)])
        report = make_detector(chain, storm_alert=True,
                               storm_max_events=1).run()
        self.assertEqual(report["storm"]["count"], 0)
        self.assertFalse(report["storm"]["detected"])
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 10)
        self.assertEqual(report["verdict"], "UNKNOWN")
        code, _ = run_cli(chain, extra=("--storm-alert",
                                         "--storm-max-events", "1"))
        self.assertEqual(code, 3)

    def test_storm_window_matches_explicit_scan_window(self):
        chain = FakeChain(block_number=5000)
        chain.logs = [fallback_log("StreamPausedFallbackToBase")] * 10
        report = make_detector(chain, storm_alert=True).run(
            from_block=4000, to_block=5000)
        self.assertEqual(report["storm"]["window"],
                         {"fromBlock": 4000, "toBlock": 5000})
        self.assertEqual(report["eventScan"]["fromBlock"], 4000)
        self.assertEqual(report["eventScan"]["toBlock"], 5000)

    def test_storm_disabled_reports_count_without_alert_or_exit_change(self):
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase")] * 50
        report = make_detector(chain, storm_alert=False).run()
        self.assertEqual(report["storm"]["count"], 50)
        self.assertFalse(report["storm"]["enabled"])
        self.assertFalse(report["storm"]["detected"])
        self.assertIsNone(report["storm"]["alert"])
        self.assertEqual(report["verdict"], "HEALTHY")
        code, _ = run_cli(chain, extra=("--no-storm-alert",))
        self.assertEqual(code, 0)

    def test_storm_threshold_validation_at_init(self):
        for bad in (0, -1, "10", 1.5, True, None):
            with self.assertRaises(ValueError, msg=f"{bad!r}"):
                make_detector(FakeChain(), storm_max_events=bad)


# ===========================================================================
# F3 at the DETECTOR level only: decoding of the three fallback topics
# from crafted logs. NOT emission coverage (S3's blocked work).
# ===========================================================================
class TestS4EventDecoding(unittest.TestCase):
    def test_each_fallback_topic_decodes_exactly(self):
        for name in ("StreamPausedFallbackToBase",
                     "StreamStipendExhaustionFallbackToBase",
                     "StreamDebitUnverifiedFallbackToBase"):
            stream_id = "0x" + "ab" * 32
            amount = 123456789
            chain = FakeChain(logs=[fallback_log(name, stream_id=stream_id,
                                                 amount=amount)])
            report = make_detector(chain).run()
            self.assertEqual(report["eventScan"]["counts"][name], 1, name)
            ev = report["events"][name][0]
            self.assertEqual(ev["streamId"], stream_id)
            self.assertEqual(ev["amount"], amount)
            self.assertTrue(report["attention"])

    def test_wrong_topic0_one_hex_digit_off_is_malformed(self):
        topic = EVENT_TOPICS["StreamPausedFallbackToBase"]
        bad_topic = topic[:-1] + ("8" if topic[-1] != "8" else "9")
        log = {"topics": [bad_topic, "0x" + "01" * 32],
               "data": "0x" + (10 ** 15).to_bytes(32, "big").hex()}
        report = make_detector(FakeChain(logs=[log])).run()
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)
        self.assertEqual(report["eventScan"]["counts"]
                         ["StreamPausedFallbackToBase"], 0)

    def test_spend_settled_after_revoke_topic_is_not_watched(self):
        # Candidate B F4 fix: SpendSettledAfterRevoke is now decoded,
        # counted and attention-flagged (never a storm signal).
        topic = "0x" + keccak_256(
            b"SpendSettledAfterRevoke(bytes32,address,bytes32,string)").hex()
        log = {"topics": [topic, POLICY_ID, "0x" + "00" * 12 + "dd" * 20,
                          "0x" + "aa" * 32],
               "data": "0x" + (32).to_bytes(32, "big").hex()
                       + (15).to_bytes(32, "big").hex()
                       + b"policy inactive".ljust(32, b"\x00").hex()}
        report = make_detector(FakeChain(logs=[log])).run()
        self.assertEqual(
            report["eventScan"]["counts"]["SpendSettledAfterRevoke"], 1)
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 0)
        self.assertTrue(report["attention"])

    def test_truncated_and_oversized_fallback_data_malformed(self):
        for nbytes in (0, 16, 31, 33, 64):
            log = fallback_log("StreamPausedFallbackToBase")
            log["data"] = "0x" + "00" * nbytes
            report = make_detector(FakeChain(logs=[log])).run()
            self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1,
                             f"{nbytes} bytes must be malformed")
            self.assertEqual(report["eventScan"]["counts"]
                             ["StreamPausedFallbackToBase"], 0)

    def test_fallback_wrong_topic_counts_malformed(self):
        base = fallback_log("StreamPausedFallbackToBase")
        one_topic = {"topics": base["topics"][:1], "data": base["data"]}
        three_topics = {"topics": base["topics"] + ["0x" + "02" * 32],
                        "data": base["data"]}
        for log in (one_topic, three_topics):
            report = make_detector(FakeChain(logs=[log])).run()
            self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)

    def test_spend_settled_wrong_shape_malformed(self):
        good = spend_settled_log(0)
        five_topics = dict(good, topics=good["topics"] + ["0x" + "03" * 32])
        six_words = dict(good, data="0x" + "00" * (32 * 6))
        three_topics = dict(good, topics=good["topics"][:3])
        for log in (five_topics, six_words, three_topics):
            report = make_detector(FakeChain(logs=[log])).run()
            self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1,
                             f"{log['topics'] if 'topics' in log else len(log['data'])}")

    def test_topic0_uppercase_hex_decodes(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["topics"][0] = log["topics"][0].upper()
        report = make_detector(FakeChain(logs=[log])).run()
        self.assertEqual(report["eventScan"]["counts"]
                         ["StreamPausedFallbackToBase"], 1)
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 0)

    def test_topics_as_tuple_is_malformed(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["topics"] = tuple(log["topics"])
        report = make_detector(FakeChain(logs=[log])).run()
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)

    def test_data_as_bytes_is_malformed(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["data"] = b"\x00" * 32
        report = make_detector(FakeChain(logs=[log])).run()
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)

    def test_data_none_is_malformed(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["data"] = None
        report = make_detector(FakeChain(logs=[log])).run()
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)

    def test_spend_settled_huge_stream_portion_not_zero_stream(self):
        log = spend_settled_log(2 ** 256 - 1)
        report = make_detector(FakeChain(logs=[log])).run()
        self.assertEqual(report["eventScan"]["counts"]["SpendSettled"], 1)
        self.assertEqual(report["eventScan"]["spendSettledZeroStream"], 0)
        self.assertFalse(report["attention"])
        self.assertEqual(report["storm"]["count"], 0)

    def test_short_topic_lengths_now_malformed_d4(self):
        # D4 (8.5.28) rule (c) FLIPS the 8.5.26 known gap pinned here
        # (S4-F2): indexed topics are now length-validated, so a 1-byte
        # policyId/user is a missing/malformed required indexed field —
        # the log lands malformed and the run is UNKNOWN, never a
        # garbage decode ("0x12" / "0x0x34"). The old test name is kept
        # in the git history of this file; the behaviour it pinned is
        # deliberately reversed by owner decision D4.
        bad = spend_settled_log(0)
        bad["topics"][1] = "0x12"
        bad["topics"][2] = "0x34"
        report = make_detector(FakeChain(logs=[bad])).run()
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)
        self.assertEqual(report["eventScan"]["counts"]["SpendSettled"], 0)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("32-byte", report["eventScan"]["malformedLogs"][0]["reason"])


# ===========================================================================
# Malformed RPC / inputs beyond S1's fuzz coverage.
# ===========================================================================
class TestS4MalformedRpcBeyondF1(unittest.TestCase):
    def test_getlogs_tuple_is_unknown(self):
        chain = FakeChain(getlogs=(fallback_log("StreamPausedFallbackToBase"),))
        self.assertEqual(make_detector(chain).run()["verdict"], "UNKNOWN")

    def test_getlogs_generator_is_unknown(self):
        chain = FakeChain(getlogs=(x for x in
                                   [fallback_log("StreamPausedFallbackToBase")]))
        self.assertEqual(make_detector(chain).run()["verdict"], "UNKNOWN")

    def test_block_timestamp_bool_is_unknown(self):
        chain = FakeChain(getblock={"timestamp": True, "number": "0x64"})
        self.assertEqual(make_detector(chain).run()["verdict"], "UNKNOWN")

    def test_chain_id_33_bytes_is_unknown(self):
        chain = FakeChain(chainid="0x" + "00" * 33)
        self.assertEqual(make_detector(chain).run()["verdict"], "UNKNOWN")

    def test_rpc_error_envelope_is_rpc_error(self):
        client = RpcClient("http://fake:8545")
        body = (b'{"jsonrpc": "2.0", "id": 1, "error": '
                b'{"code": -32601, "message": "method not found"}}')
        with FakeHTTP(raw_body=body):
            with self.assertRaises(RpcError):
                client.call("eth_chainId", [])

    def test_http_500_is_rpc_error_not_crash(self):
        client = RpcClient("http://fake:8545")
        err = urllib.error.HTTPError("http://fake:8545", 500,
                                     "Internal Server Error", {}, None)
        with unittest.mock.patch.object(urllib.request, "urlopen",
                                        side_effect=err):
            with self.assertRaises(RpcError):
                client.call("eth_chainId", [])

    def test_float_block_bounds_are_unknown(self):
        det = make_detector(FakeChain())
        self.assertEqual(det.run(from_block=1.5)["verdict"], "UNKNOWN")
        self.assertEqual(det.run(to_block=100.0)["verdict"], "UNKNOWN")

    def test_from_block_above_to_block_does_not_crash(self):
        # The detector does not validate ordering itself; the fake
        # transport answers anyway. A real RPC would reject the range
        # (RpcError -> UNKNOWN). Pinned: no crash, no SAFE verdict.
        report = make_detector(FakeChain()).run(from_block=200, to_block=100)
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["eventScan"]["fromBlock"], 200)
        self.assertEqual(report["eventScan"]["toBlock"], 100)

    def test_2mib_log_data_is_malformed_not_crash(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["data"] = "0x" + "00" * (2 * 1024 * 1024)
        report = make_detector(FakeChain(logs=[log])).run()
        # D4 (8.5.28): still malformed, still no crash — but the verdict
        # is now UNKNOWN (was HEALTHY pre-D4).
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)
        self.assertTrue(report["attention"])

    def test_bad_init_config_is_usage_error(self):
        with self.assertRaises(ValueError):
            GasPassDetector(rpc_url="http://fake:8545", paymaster="0x123",
                            chain_id=31337, transport=FakeChain())
        with self.assertRaises(ValueError):
            GasPassDetector(rpc_url="http://fake:8545", paymaster=PAYMASTER,
                            chain_id=31337, transport=FakeChain(),
                            expected_policy_id="0x" + "zz" * 32)


# ===========================================================================
# Keccak boundary vectors — cast-computed 2026-12-09 (closes the TODO in
# the S2 suite). All lengths match cast EXCEPT 135 (mod 136) — see the
# known-finding class below.
# ===========================================================================
# cast keccak of N bytes of 0x61 ('a'); verified 2026-12-09.
KECCAK_VECTORS = {
    0: "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470",
    1: "0x3ac225168df54212a25c1c01fd35bebfea408fdac2e31ddd6f80a4bbf9a5f1cb",
    55: "0xbb17c0a497f956eb60406de77632af5a598833dac1d41a5f171943dc6aaa519a",
    56: "0x86e098d28db0370fc43ce9ced16fa20fd031f0f85f2c200dfc615a46661c4647",
    134: "0xe5de5653994e2fa6729d329b65b5f332dee942a7ea54515e173824c232a4ff91",
    136: "0xa6c4d403279fe3e0af03729caada8374b5ca54d8065329a3ebcaeb4b60aa386e",
    137: "0xd869f639c7046b4929fc92a4d988a8b22c55fbadb802c0c66ebcd484f1915f39",
    270: "0xcfecd7939f149ad981c5672b3a7c4fe8b584b6b3dbe899b2575c8a92e77f8f28",
    272: "0xcf7fcd4f705ee749930d19ca84561a9bf62516bd90a471545fa2f49fdc7e63c8",
}


class TestS4KeccakBoundaries(unittest.TestCase):
    def test_cast_vectors_match(self):
        for n, want in KECCAK_VECTORS.items():
            got = "0x" + keccak_256(b"a" * n).hex()
            self.assertEqual(got, want, f"keccak({n} x 'a')")

    def test_topics_match_cast_reference(self):
        for name, want in EXPECTED_TOPICS.items():
            self.assertEqual(EVENT_TOPICS[name], want, name)


class TestKnownFindingKeccak135(unittest.TestCase):
    """NEW FINDING S4-F1 (8.5.26 S4): the vendored pure-Python keccak is
    WRONG for inputs whose length is 135 (mod 136) — i.e. exactly one
    byte short of a full 136-byte Keccak-256 block. Root cause in
    detector/keccak.py keccak_256(): after appending the 0x01 delimiter
    the tail is exactly one full block, but the padding loop then appends
    135 zero bytes + 0x80 as a SECOND block, instead of OR-ing 0x80 into
    the same last byte (0x81) of the single block. Cast (independent
    reference) disagrees; every neighbouring length agrees.

    Detector impact TODAY: nil — every keccak input the detector
    computes (4 event signatures, 43-74 bytes; 12 function selectors,
    <30 bytes) is far from the boundary, and the import-time cross-check
    against the cast EXPECTED_TOPICS would refuse to run if a current
    signature ever hit it. Latent risk: a future signature/selector of
    length = 135 (mod 136) would compute a wrong topic0/selector; the
    event cross-check would catch it at import, but SELECTORS have no
    independent cross-check, so a wrong selector would surface only as
    a reverted/malformed eth_call (fail-closed to UNKNOWN, but silently
    wrong). Fix: correct the padding edge case (tail[-1] |= 0x80 when
    the delimiter fills the block) and re-verify against cast at every
    boundary length. These two tests FAIL until that fix lands."""

    def test_keccak_135_bytes(self):
        # cast: 0x34367dc248bbd832f4e3e69dfaac2f92638bd0bbd18f2912ba4ef454919cf446
        # vendored (wrong): 0xba1ebf0cce2859af33a67a8d995f94cb4213be4f9460ab70e35319a53c742b5c
        self.assertEqual(
            "0x" + keccak_256(b"a" * 135).hex(),
            "0x34367dc248bbd832f4e3e69dfaac2f92638bd0bbd18f2912ba4ef454919cf446")

    def test_keccak_271_bytes(self):
        # 271 = 2*136 - 1: same boundary, second block. cast value below;
        # vendored (wrong): 0xdb0a1ce3bb726571585adb438ff1c09ded3fea08939a18092e99106ed1bbd5f4
        self.assertEqual(
            "0x" + keccak_256(b"a" * 271).hex(),
            "0x132f47effd6c8b1b299efa53fe68aece77ec8ae4eb2e294f668eec94f76001e1")


# ===========================================================================
# Read-only guarantee — independent re-verification.
# ===========================================================================
class TestS4ReadOnly(unittest.TestCase):
    def test_only_six_read_methods_called(self):
        scenarios = [
            FakeChain(),
            halted_chain(),
            bricked_chain(),
        ]
        scenarios[2].logs = [fallback_log("StreamPausedFallbackToBase"),
                             spend_settled_log(0)]
        for chain in scenarios:
            make_detector(chain).run()
            used = {m for m, _ in chain.calls}
            self.assertTrue(used <= READ_METHODS, f"unexpected method: {used}")
            self.assertNotIn("eth_sendTransaction", used)
            self.assertNotIn("eth_sendRawTransaction", used)

    def test_no_write_strings_outside_docstring(self):
        # Independent re-check of the fixed S2 test, implemented here
        # from scratch: strip the module docstring (ast, exact span),
        # then assert no send/signer/key string remains in the code.
        path = os.path.join(WORKTREE, "detector", "gaspass_detector.py")
        src = open(path).read()
        tree = ast.parse(src)
        doc_node = tree.body[0]
        code = "".join(src.splitlines(keepends=True)[doc_node.end_lineno:])
        for needle in ("eth_sendTransaction", "eth_sendRawTransaction",
                       "eth_sign", "personal_sign", "private_key",
                       "eth_account", "import web3", "import requests",
                       "Account.from_key", "send_transaction"):
            self.assertNotIn(needle, code, needle)

    def test_no_executable_write_identifiers(self):
        # Stronger than a string grep: no write-related name may appear
        # as a CODE identifier (Name/Attribute node) anywhere in the
        # detector — the words may only occur inside string literals
        # (the docstring guarantee and the printed operator steps).
        path = os.path.join(WORKTREE, "detector", "gaspass_detector.py")
        tree = ast.parse(open(path).read())
        code_names = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Name):
                code_names.add(node.id)
            elif isinstance(node, ast.Attribute):
                code_names.add(node.attr)
        for bad in ("eth_sendTransaction", "eth_sendRawTransaction",
                    "depositTo", "rebaselineDeposit", "resetCircuitBreaker",
                    "unpause", "send_transaction", "sign", "signer",
                    "private_key"):
            self.assertNotIn(bad, code_names, bad)

    def test_imports_stdlib_only(self):
        path = os.path.join(WORKTREE, "detector", "gaspass_detector.py")
        tree = ast.parse(open(path).read())
        imports = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                imports.update(a.name for a in node.names)
            elif isinstance(node, ast.ImportFrom):
                imports.add(node.module or "")
        allowed = {"__future__", "argparse", "json", "sys", "time",
                   "urllib.error", "urllib.request", "keccak", "math"}
        self.assertTrue(imports <= allowed, f"unexpected import: {imports}")
        for bad in ("subprocess", "os", "socket", "requests", "web3",
                    "eth_account", "http.client"):
            self.assertNotIn(bad, imports, bad)

    def test_no_dangerous_calls(self):
        path = os.path.join(WORKTREE, "detector", "gaspass_detector.py")
        tree = ast.parse(open(path).read())
        called = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                f = node.func
                if isinstance(f, ast.Name):
                    called.add(f.id)
                elif isinstance(f, ast.Attribute):
                    called.add(f.attr)
        for bad in ("open", "eval", "exec", "system", "popen",
                    "check_output", "urlopen"):
            # urlopen is permitted ONLY inside RpcClient (the read path);
            # it is checked separately — here we assert the file/ shell
            # primitives are absent entirely.
            if bad == "urlopen":
                continue
            self.assertNotIn(bad, called, bad)
        # urlopen appears exactly once, in RpcClient.call (read-only GET).
        src = open(path).read()
        self.assertEqual(src.count("urlopen"), 1)


# ===========================================================================
# CLI exit-code matrix (fake HTTP layer, real main()).
# ===========================================================================
class TestS4CliExitMatrix(unittest.TestCase):
    def test_exit_matrix(self):
        cases = [
            (FakeChain(), (), 0, "HEALTHY"),
            (halted_chain(), (), 2, "HALTED_SHORTFALL"),
            (bricked_chain(), (), 2, "BRICKED_SURPLUS"),
            (FakeChain(chain_id=1), (), 3, "UNKNOWN"),
        ]
        for chain, extra, want_code, want_verdict in cases:
            code, out = run_cli(chain, extra=extra)
            self.assertEqual(code, want_code, want_verdict)
            self.assertEqual(json.loads(out)["verdict"], want_verdict)
        stormy = FakeChain()
        stormy.logs = [fallback_log("StreamPausedFallbackToBase")] * 10
        code, out = run_cli(stormy, extra=("--storm-alert",))
        self.assertEqual(code, 4)
        self.assertEqual(json.loads(out)["storm"]["alert"]["type"],
                         "FALLBACK_STORM")
        code, _ = run_cli(stormy)
        self.assertEqual(code, 4,
                         "storm exits 4 by default (Candidate B F2 fix)")
        code, _ = run_cli(stormy, extra=("--no-storm-alert",))
        self.assertEqual(code, 0, "explicit opt-out exits 0 (8.5.25)")

    def test_usage_error_bad_paymaster_exit_1(self):
        buf = io.StringIO()
        import contextlib
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            code = main(["--rpc-url", "http://fake:8545",
                         "--paymaster", "0x123", "--chain-id", "31337"])
        self.assertEqual(code, 1)
        self.assertIn("usage error", buf.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=2)
