#!/usr/bin/env python3
"""D4 malformed-log + mutation tests (Phase 8.5.28, Sergeant 4).

Owner decision D4 — fail-closed malformed-log semantics, prototyped in
~/workspace/8528-malformed/ (isolated copy; the 8526 baseline is NOT
modified). The five rules:

  (a) Malformed or incomplete event data -> UNKNOWN (exit 3), with an
      explicit diagnostic naming what was malformed.
  (b) Unknown event signature -> UNKNOWN/ignored with an explicit
      diagnostic, NEVER SAFE (never HEALTHY, never exit 0 on the
      strength of an unknown log).
  (c) Missing required indexed fields -> UNKNOWN.
  (d) Decoder exceptions must not silently become successful decoding —
      any exception in the decode path becomes UNKNOWN (exit 3), never
      a decoded value, never SAFE.
  (e) Exit code 3 is preserved for UNKNOWN (no new exit code; main()
      is untouched).

Precedence (documented, not new): a malformed log demotes HEALTHY to
UNKNOWN. An already-unsafe funding verdict (BRICKED/HALTED) or
STALE_OR_CHANGED stands — it derives from the independently
cross-checked eth_call reads, not from the logs, and demoting it would
mask a known-bad state (see test_halted_with_all_logs_malformed_stays_
halted, 8.5.26 S4). The funding `status` field is likewise untouched;
only the overall `verdict` is demoted.

Every test below asserts UNKNOWN (exit 3) and a non-empty explicit
diagnostic for its malformed input — never SAFE/HEALTHY. The control
cases assert well-formed input still decodes and still reports HEALTHY.

Run:  python3 tests/test_d4_malformed_logs.py -v   (from the worktree root)
  or: python3 -m unittest discover -s tests -v
"""

import json
import os
import sys
import unittest

WORKTREE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, WORKTREE)
sys.path.insert(0, os.path.join(WORKTREE, "detector"))
sys.path.insert(0, os.path.join(WORKTREE, "detector", "tests"))
sys.path.insert(0, os.path.join(WORKTREE, "detector", "tests_adversarial"))

from test_detector import (  # noqa: E402
    DELTA,
    ETHER,
    HALT,
    FakeChain,
    fallback_log,
    make_detector,
    spend_settled_log,
)
from test_adversarial import run_cli  # noqa: E402
from detector.gaspass_detector import (  # noqa: E402
    EVENT_TOPICS,
    GasPassDetector,
    MalformedResponse,
    _is_topic_word,
    _require_hex,
)
from keccak import keccak_256  # noqa: E402

KNOWN_VERDICTS = {"HEALTHY", "BRICKED_SURPLUS", "HALTED_SHORTFALL",
                  "UNKNOWN", "STALE_OR_CHANGED"}


def _run_with_logs(logs, **kwargs):
    chain = FakeChain()
    chain.logs = logs
    return make_detector(chain, **kwargs).run()


def _assert_unknown_with_diagnostic(testcase, report, n_malformed=1,
                                    diagnostic_substr=None):
    """D4 core assertion: UNKNOWN verdict, attention, malformed entries
    recorded, every reason/diagnostic non-empty and naming the fault."""
    testcase.assertEqual(report["verdict"], "UNKNOWN")
    testcase.assertTrue(report["attention"])
    malformed = report["eventScan"]["malformedLogs"]
    testcase.assertEqual(len(malformed), n_malformed)
    for entry in malformed:
        testcase.assertTrue(entry["reason"],
                            "malformed diagnostic must be non-empty")
        if diagnostic_substr is not None:
            testcase.assertIn(diagnostic_substr, entry["reason"])
    # The run-level D4 reason must be present and name the demotion.
    testcase.assertTrue(
        any("D4 fail-closed" in r for r in report["reasons"]),
        f"D4 reason missing: {report['reasons']}")
    # Funding classification from the verified reads is still recorded.
    testcase.assertEqual(report["status"], "HEALTHY")


# ===========================================================================
# Rule (a): malformed or incomplete event data -> UNKNOWN, exit 3.
# ===========================================================================
class TestD4RuleAMalformedData(unittest.TestCase):
    def test_fallback_truncated_data_each_length(self):
        for nbytes in (0, 1, 2, 16, 31, 33, 64):
            log = fallback_log("StreamPausedFallbackToBase")
            log["data"] = "0x" + "00" * nbytes
            _assert_unknown_with_diagnostic(
                self, _run_with_logs([log]),
                diagnostic_substr=f"data is {nbytes} bytes, expected 32")

    def test_fallback_data_one_byte_short_and_long(self):
        # Off-by-one in both directions: 31 and 33 bytes.
        for nbytes in (31, 33):
            log = fallback_log("StreamStipendExhaustionFallbackToBase")
            log["data"] = "0x" + "ab" * nbytes
            _assert_unknown_with_diagnostic(self, _run_with_logs([log]))

    def test_spend_settled_short_and_long_data(self):
        # SpendSettled needs exactly 5 words (160 bytes).
        for nwords in (0, 1, 2, 4, 6, 10):
            log = spend_settled_log(0)
            log["data"] = "0x" + "00" * (32 * nwords)
            _assert_unknown_with_diagnostic(
                self, _run_with_logs([log]),
                diagnostic_substr=f"data is {32 * nwords} bytes, "
                                  f"expected {32 * 5}")

    def test_data_non_hex(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["data"] = "0xzz" * 16
        _assert_unknown_with_diagnostic(self, _run_with_logs([log]))

    def test_data_no_0x_prefix(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["data"] = "ab" * 32
        _assert_unknown_with_diagnostic(self, _run_with_logs([log]))

    def test_data_wrong_types(self):
        for bad_data in (12345, None, b"\x00" * 32, 3.14, True,
                         ["0x" + "00" * 32], {"hex": "0x00"}):
            log = fallback_log("StreamPausedFallbackToBase")
            log["data"] = bad_data
            _assert_unknown_with_diagnostic(
                self, _run_with_logs([log]), diagnostic_substr="log data")

    def test_data_empty_hex(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["data"] = "0x"
        _assert_unknown_with_diagnostic(self, _run_with_logs([log]))

    def test_data_oversized_1mib(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["data"] = "0x" + "ab" * (512 * 1024)
        _assert_unknown_with_diagnostic(self, _run_with_logs([log]))

    def test_cli_exit_3_for_truncated_data(self):
        chain = FakeChain()
        bad = fallback_log("StreamPausedFallbackToBase")
        bad["data"] = "0x1234"
        chain.logs = [bad]
        code, out = run_cli(chain)
        self.assertEqual(code, 3, out)
        self.assertEqual(json.loads(out)["verdict"], "UNKNOWN")


# ===========================================================================
# Rule (b): unknown event signature -> UNKNOWN/ignored, never SAFE.
# ===========================================================================
class TestD4RuleBUnknownSignature(unittest.TestCase):
    def test_unknown_topic0_random(self):
        log = {"topics": ["0x" + "99" * 32, "0x" + "01" * 32],
               "data": "0x" + "00" * 32}
        _assert_unknown_with_diagnostic(
            self, _run_with_logs([log]),
            diagnostic_substr="unknown event signature")

    def test_unknown_topic0_one_hex_digit_off(self):
        topic = EVENT_TOPICS["StreamPausedFallbackToBase"]
        bad_topic = topic[:-1] + ("8" if topic[-1] != "8" else "9")
        log = {"topics": [bad_topic, "0x" + "01" * 32],
               "data": "0x" + (10 ** 15).to_bytes(32, "big").hex()}
        report = _run_with_logs([log])
        _assert_unknown_with_diagnostic(
            self, report, diagnostic_substr="unknown event signature")
        self.assertEqual(
            report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 0)

    def test_spend_settled_after_revoke_topic_is_unknown_not_watched(self):
        # Candidate B F4 fix: SpendSettledAfterRevoke now HAS a decoder
        # and is watched (attention-only). This fixture's policyId is
        # foreign to the bound policy, so it is counted in the scan
        # counts but raises no attention (F6) and is not malformed.
        topic = "0x" + keccak_256(
            b"SpendSettledAfterRevoke(bytes32,address,bytes32,string)").hex()
        log = {"topics": [topic, "0x" + "01" * 32,
                          "0x" + "00" * 12 + "dd" * 20,
                          "0x" + "aa" * 32],
               "data": "0x" + (32).to_bytes(32, "big").hex()
                       + (15).to_bytes(32, "big").hex()
                       + b"policy inactive".ljust(32, b"\x00").hex()}
        report = _run_with_logs([log])
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(
            report["eventScan"]["counts"]["SpendSettledAfterRevoke"], 1)
        self.assertEqual(report["eventScan"]["malformedLogs"], [])

    def test_unknown_signature_never_counts_as_signal(self):
        # Ten unknown-signature logs: 0 storm signals, no storm, but
        # the run is UNKNOWN — a garbage RPC cannot manufacture a
        # storm AND cannot report HEALTHY.
        logs = [{"topics": ["0x" + "99" * 32, "0x" + "01" * 32],
                 "data": "0x" + "00" * 32} for _ in range(10)]
        report = _run_with_logs(logs, storm_alert=True, storm_max_events=1)
        _assert_unknown_with_diagnostic(self, report, n_malformed=10)
        self.assertEqual(report["storm"]["count"], 0)
        self.assertFalse(report["storm"]["detected"])

    def test_unknown_signature_reason_is_never_empty(self):
        # Regression pin for the pre-D4 StopIteration empty reason:
        # an unknown topic0 used to record reason "".
        log = {"topics": ["0x" + "99" * 32, "0x" + "01" * 32],
               "data": "0x" + "00" * 32}
        report = _run_with_logs([log])
        reason = report["eventScan"]["malformedLogs"][0]["reason"]
        self.assertTrue(len(reason) > 20)
        self.assertIn("unknown event signature", reason)

    def test_cli_exit_3_for_unknown_signature(self):
        chain = FakeChain()
        chain.logs = [{"topics": ["0x" + "99" * 32, "0x" + "01" * 32],
                       "data": "0x" + "00" * 32}]
        code, out = run_cli(chain)
        self.assertEqual(code, 3, out)
        self.assertEqual(json.loads(out)["verdict"], "UNKNOWN")


# ===========================================================================
# Rule (c): missing required indexed fields -> UNKNOWN.
# ===========================================================================
class TestD4RuleCMissingIndexedFields(unittest.TestCase):
    def test_fallback_missing_stream_id(self):
        base = fallback_log("StreamPausedFallbackToBase")
        log = {"topics": base["topics"][:1], "data": base["data"]}
        _assert_unknown_with_diagnostic(
            self, _run_with_logs([log]),
            diagnostic_substr="missing required indexed field topics[1] (streamId)")

    def test_spend_settled_missing_each_indexed_field(self):
        good = spend_settled_log(0)
        cases = {
            # 3 topics: userOpHash (topics[3]) missing.
            "missing userOpHash": good["topics"][:3],
            # 2 topics: user (topics[2]) + userOpHash missing.
            "missing user+userOpHash": good["topics"][:2],
            # 1 topic: policyId + user + userOpHash missing.
            "missing all three": good["topics"][:1],
        }
        for label, topics in cases.items():
            log = dict(good, topics=topics)
            report = _run_with_logs([log])
            _assert_unknown_with_diagnostic(
                self, report, diagnostic_substr="missing required indexed field")
            self.assertEqual(report["eventScan"]["counts"]["SpendSettled"], 0,
                             label)

    def test_extra_topics_are_malformed(self):
        base = fallback_log("StreamPausedFallbackToBase")
        three = {"topics": base["topics"] + ["0x" + "02" * 32],
                 "data": base["data"]}
        _assert_unknown_with_diagnostic(self, _run_with_logs([three]))
        good = spend_settled_log(0)
        five = dict(good, topics=good["topics"] + ["0x" + "03" * 32])
        _assert_unknown_with_diagnostic(self, _run_with_logs([five]))

    def test_short_indexed_topics_are_malformed(self):
        # D4 closes the S4-F2 gap: short topics are malformed indexed
        # fields, never garbage decodes.
        for mutate in (
            lambda t: t.__setitem__(1, "0x12"),
            lambda t: t.__setitem__(2, "0x34"),
            lambda t: t.__setitem__(3, "0x56"),
            lambda t: t.__setitem__(1, "0x" + "01" * 31),  # 31 bytes
            lambda t: t.__setitem__(1, "0x" + "01" * 33),  # 33 bytes
        ):
            bad = spend_settled_log(0)
            mutate(bad["topics"])
            _assert_unknown_with_diagnostic(
                self, _run_with_logs([bad]),
                diagnostic_substr="not a well-formed 32-byte 0x word")

    def test_short_stream_id_is_malformed(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["topics"][1] = "0x01"
        _assert_unknown_with_diagnostic(
            self, _run_with_logs([log]),
            diagnostic_substr="not a well-formed 32-byte 0x word")

    def test_non_hex_topic_is_malformed(self):
        log = fallback_log("StreamPausedFallbackToBase")
        log["topics"][1] = "0x" + "zz" * 32
        _assert_unknown_with_diagnostic(
            self, _run_with_logs([log]),
            diagnostic_substr="not a well-formed 32-byte 0x word")

    def test_user_topic_nonzero_padding_is_malformed(self):
        # topics[2] is an address word: 12 zero bytes + 20 address
        # bytes. Non-zero padding is a malformed indexed field.
        bad = spend_settled_log(0)
        bad["topics"][2] = "0x" + "01" + "00" * 11 + "dd" * 20
        _assert_unknown_with_diagnostic(
            self, _run_with_logs([bad]),
            diagnostic_substr="non-zero padding")

    def test_missing_topics_key(self):
        log = fallback_log("StreamPausedFallbackToBase")
        del log["topics"]
        _assert_unknown_with_diagnostic(self, _run_with_logs([log]))

    def test_missing_data_key(self):
        log = fallback_log("StreamPausedFallbackToBase")
        del log["data"]
        _assert_unknown_with_diagnostic(self, _run_with_logs([log]))

    def test_log_empty_dict(self):
        _assert_unknown_with_diagnostic(self, _run_with_logs([{}]))


# ===========================================================================
# Rule (d): decoder exceptions never become successful decoding.
# ===========================================================================
class TestD4RuleDDecoderExceptions(unittest.TestCase):
    def test_non_object_log_entries(self):
        for entry in (42, None, "0xdeadbeef", [EVENT_TOPICS["StreamPausedFallbackToBase"]],
                      True, 3.14, b"\x00" * 32):
            _assert_unknown_with_diagnostic(self, _run_with_logs([entry]))

    def test_topics_shape_exceptions(self):
        for bad_topics in (None, [], "0x" + "00" * 32, 123,
                           [123, "0x" + "01" * 32],
                           [None, "0x" + "01" * 32],
                           tuple([EVENT_TOPICS["StreamPausedFallbackToBase"],
                                  "0x" + "01" * 32])):
            log = fallback_log("StreamPausedFallbackToBase")
            log["topics"] = bad_topics
            _assert_unknown_with_diagnostic(self, _run_with_logs([log]))

    def test_nested_malformed_rpc_envelopes(self):
        # Nested structures inside a log entry: dict/list values where
        # a word or a list is expected. Each must land malformed with
        # a diagnostic — never a decode, never a crash.
        variants = [
            {"topics": [{"nested": 1}], "data": "0x" + "00" * 32},
            {"topics": [[EVENT_TOPICS["StreamPausedFallbackToBase"]]],
             "data": "0x" + "00" * 32},
            {"topics": [EVENT_TOPICS["StreamPausedFallbackToBase"],
                        "0x" + "01" * 32],
             "data": {"nested": {"hex": "0x00"}}},
            {"topics": [EVENT_TOPICS["StreamPausedFallbackToBase"],
                        "0x" + "01" * 32],
             "data": ["0x" + "00" * 32]},
            {"topics": {"nested": [EVENT_TOPICS["StreamPausedFallbackToBase"]]},
             "data": "0x" + "00" * 32},
            # NOTE: blockNumber / transactionHash are optional metadata
            # recorded verbatim, never decode inputs — a nested value
            # there is NOT malformed (rule (c) covers required INDEXED
            # fields only). No variant asserts otherwise.
        ]
        for i, entry in enumerate(variants):
            report = _run_with_logs([entry])
            _assert_unknown_with_diagnostic(self, report)
            self.assertEqual(
                report["eventScan"]["counts"]["StreamPausedFallbackToBase"],
                0, f"variant {i} must not decode")

    def test_transport_raising_mid_scan_is_unknown(self):
        # A transport raising an unexpected exception type on
        # eth_getLogs fails the whole run closed (F1 catch-all), never
        # a partial decode and never SAFE.
        from test_f1_fuzz import Wrap  # noqa: E402
        chain = FakeChain()
        report = make_detector(
            Wrap(chain, {"eth_getLogs": TypeError("boom from transport")})
        ).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertTrue(report["reasons"])

    def test_one_bad_entry_never_hides_good_ones_nor_vice_versa(self):
        # Mixed window: good events still decode and count exactly;
        # the single bad entry still demotes the run to UNKNOWN.
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase"), 42,
                      spend_settled_log(stream_portion=0),
                      {"topics": None},
                      fallback_log("StreamStipendExhaustionFallbackToBase")]
        report = make_detector(chain).run()
        _assert_unknown_with_diagnostic(self, report, n_malformed=2)
        self.assertEqual(report["eventScan"]["counts"]["SpendSettled"], 1)
        self.assertEqual(
            report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 1)
        self.assertEqual(
            report["eventScan"]["counts"]
                ["StreamStipendExhaustionFallbackToBase"], 1)

    def test_no_malformed_input_ever_yields_healthy(self):
        # Sweep: every malformed variant in this file's classes must
        # land UNKNOWN, never HEALTHY, never a decoded garbage value.
        variants = [
            42, None, {}, {"topics": None},
            {"topics": ["0x" + "99" * 32], "data": "0x" + "00" * 32},
            dict(fallback_log("StreamPausedFallbackToBase"), data="0x1234"),
            dict(spend_settled_log(0), data="0x" + "00" * 64),
        ]
        for i, entry in enumerate(variants):
            report = _run_with_logs([entry])
            self.assertNotEqual(report["verdict"], "HEALTHY", f"variant {i}")
            self.assertEqual(report["verdict"], "UNKNOWN", f"variant {i}")


# ===========================================================================
# Rule (e): exit code 3 preserved for UNKNOWN; precedence documented.
# ===========================================================================
class TestD4RuleEExitCode3(unittest.TestCase):
    def test_cli_exit_3_for_each_malformed_class(self):
        cases = {
            "truncated data": dict(
                fallback_log("StreamPausedFallbackToBase"), data="0x1234"),
            "unknown signature": {
                "topics": ["0x" + "99" * 32, "0x" + "01" * 32],
                "data": "0x" + "00" * 32},
            "missing indexed field": {
                "topics": [EVENT_TOPICS["StreamPausedFallbackToBase"]],
                "data": "0x" + "00" * 32},
            "int entry": 42,
            "short topic": dict(
                spend_settled_log(0),
                topics=[EVENT_TOPICS["SpendSettled"], "0x12",
                        "0x" + "00" * 12 + "dd" * 20, "0x" + "aa" * 32]),
        }
        for label, entry in cases.items():
            chain = FakeChain()
            chain.logs = [entry]
            code, out = run_cli(chain)
            self.assertEqual(code, 3, f"{label}: {out}")
            self.assertEqual(json.loads(out)["verdict"], "UNKNOWN", label)

    def test_cli_exit_0_unchanged_for_wellformed_healthy(self):
        # Control: no malformed logs -> the exit-code contract is
        # untouched (0 HEALTHY, 2 BRICKED/HALTED, 3 UNKNOWN, 4 STORM).
        code, out = run_cli(FakeChain())
        self.assertEqual(code, 0, out)
        self.assertEqual(json.loads(out)["verdict"], "HEALTHY")

    def test_halted_with_malformed_logs_stays_halted_exit_2(self):
        # Precedence pin: an already-unsafe funding verdict is NOT
        # masked by malformed logs (8.5.26 S4). The malformed logs are
        # still recorded + attention; the halt still exits 2.
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15)
        chain.logs = [None, 42, "garbage",
                      {"topics": 123, "data": "0x" + "00" * 32}]
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 4)
        self.assertTrue(report["attention"])
        code, _ = run_cli(chain)
        self.assertEqual(code, 2)

    def test_bricked_with_malformed_logs_stays_bricked_exit_2(self):
        chain = FakeChain(expected=ETHER, live=ETHER + DELTA + 1)
        bad = fallback_log("StreamPausedFallbackToBase")
        bad["data"] = "0x1234"
        chain.logs = [bad]
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)
        code, _ = run_cli(chain)
        self.assertEqual(code, 2)

    def test_storm_plus_malformed_exit_precedence_documented(self):
        # OBSERVED precedence (pre-existing main(), NOT changed by D4):
        # storm-detected beats UNKNOWN — a run that is UNKNOWN because
        # of malformed logs AND has a detected storm exits 4, with the
        # UNKNOWN verdict still in the JSON report. Only BRICKED/HALTED
        # (exit 2) beat the storm. If the owner wants UNKNOWN to beat
        # STORM, main() needs a one-line precedence change — that is a
        # separate interface decision, flagged in
        # D4_MALFORMED_LOG_SPEC.md §6, NOT made here.
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase")] * 10
        bad = fallback_log("StreamPausedFallbackToBase")
        bad["data"] = "0x1234"
        chain.logs.append(bad)
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertTrue(report["storm"]["detected"])
        self.assertEqual(report["storm"]["count"], 10)
        code, out = run_cli(chain, extra=("--storm-alert",))
        self.assertEqual(code, 4, out)
        self.assertEqual(json.loads(out)["verdict"], "UNKNOWN")


# ===========================================================================
# Mutation tests: one mutation at a time on a well-formed log.
# ===========================================================================
class TestD4Mutations(unittest.TestCase):
    def _mutated(self, base, **overrides):
        log = dict(base)
        log.update(overrides)
        return log

    def test_mutate_topic0_one_char(self):
        # Flipping one hex char of a known topic0 makes it unknown.
        good = fallback_log("StreamPausedFallbackToBase")
        for pos in (2, 10, 65):
            ch = good["topics"][0][pos]
            flipped = "0" if ch != "0" else "1"
            bad = self._mutated(
                good, topics=[good["topics"][0][:pos] + flipped
                              + good["topics"][0][pos + 1:],
                              good["topics"][1]])
            _assert_unknown_with_diagnostic(
                self, _run_with_logs([bad]),
                diagnostic_substr="unknown event signature")

    def test_mutate_data_length_by_one_byte(self):
        good = fallback_log("StreamPausedFallbackToBase")
        for data in ("0x" + "00" * 31, "0x" + "00" * 33):
            _assert_unknown_with_diagnostic(
                self, _run_with_logs([self._mutated(good, data=data)]))

    def test_mutate_drop_each_topic(self):
        good = spend_settled_log(0)
        for drop in range(4):
            topics = [t for i, t in enumerate(good["topics"]) if i != drop]
            _assert_unknown_with_diagnostic(
                self, _run_with_logs([self._mutated(good, topics=topics)]),
                diagnostic_substr=("unknown event signature"
                                   if drop == 0
                                   else "missing required indexed field"))

    def test_mutate_each_topic_to_junk(self):
        good = spend_settled_log(0)
        for i in range(4):
            topics = list(good["topics"])
            topics[i] = "garbage"
            _assert_unknown_with_diagnostic(
                self, _run_with_logs([self._mutated(good, topics=topics)]))

    def test_mutate_data_to_junk_variants(self):
        good = fallback_log("StreamPausedFallbackToBase")
        for data in ("not-hex", "0xzz" * 32, "0x" + "gg" * 32, "", 0, None):
            _assert_unknown_with_diagnostic(
                self, _run_with_logs([self._mutated(good, data=data)]))

    def test_unmutated_control_still_decodes_healthy(self):
        # Control: the unmutated logs decode and the run stays HEALTHY.
        report = _run_with_logs([fallback_log("StreamPausedFallbackToBase"),
                                 spend_settled_log(10 ** 15)])
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 0)
        self.assertEqual(report["eventScan"]["counts"]["SpendSettled"], 1)
        self.assertEqual(
            report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 1)

    def test_uppercase_topic0_control_still_decodes(self):
        # Control: case-insensitive topic0 matching is preserved (D4
        # validates the 32-byte value, not the spelling).
        log = fallback_log("StreamPausedFallbackToBase")
        log["topics"][0] = log["topics"][0].upper()
        report = _run_with_logs([log])
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(
            report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 1)
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 0)

    def test_whitespace_padded_hex_is_malformed_not_decoded(self):
        # bytes.fromhex ignores ASCII whitespace between byte pairs,
        # so without a digit-only check a 31-byte topic padded with
        # two spaces (66 chars) passed as a 32-byte word, a
        # space-padded address passed config validation, and
        # space-bearing eth_call returns decoded. All must reject.
        self.assertFalse(_is_topic_word("0x" + "ab" * 31 + "  "))
        self.assertFalse(_is_topic_word("0x" + "ab " * 21 + "a"))
        self.assertTrue(_is_topic_word("0x" + "ab" * 32))
        with self.assertRaises(MalformedResponse):
            _require_hex("0x1234  ", "eth_call")
        with self.assertRaises(MalformedResponse):
            _require_hex("0x12 34", "eth_call")
        self.assertEqual(_require_hex("0x1234", "eth_call"), b"\x12\x34")
        with self.assertRaises(ValueError):
            GasPassDetector._check_address(
                "0x" + "ab" * 19 + "  ", "paymaster")
        with self.assertRaises(ValueError):
            GasPassDetector._check_bytes32(
                "0x" + "ab" * 31 + "  ", "pinned_stream_id")
        self.assertEqual(
            GasPassDetector._check_address("0x" + "AB" * 20, "paymaster"),
            "0x" + "ab" * 20)

    def test_empty_log_list_is_healthy(self):
        report = _run_with_logs([])
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertFalse(report["attention"])
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
