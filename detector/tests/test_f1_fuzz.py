#!/usr/bin/env python3
"""F1 fuzz + regression tests (Phase 8.5.26, Sergeant 1).

F1 (8.5.25): malformed payloads raised uncaught TypeError/AttributeError
and crashed the detector (exit 1) instead of returning UNKNOWN. The two
crash paths observed by the coordinator running the 78-test adversarial
suite were:
  * null RPC payload  -> TypeError: argument of type 'NoneType' is not iterable
  * int log entry     -> TypeError: 'int' object is not subscriptable

Fix (gaspass_detector.py, 8.5.26 S1):
  * RpcClient.call requires the JSON envelope to be a dict.
  * scan_events validates every log entry / topics list / topic before
    subscripting, and catches TypeError/AttributeError/ValueError per entry.
  * GasPassDetector.run has a catch-all -> UNKNOWN (exit 3), never SAFE.
  * _defender_window treats ANY failure as "window unknown" (120 s floor).

These tests prove the fix. Invariants asserted throughout:
  1. detector.run() NEVER raises on malformed input — it returns a report.
  2. A malformed LOG ENTRY is recorded in eventScan.malformedLogs, flags
     attention, and never kills the scan (the funding verdict stands —
     EXCEPT that D4 (8.5.28) demotes HEALTHY to UNKNOWN: see below).
  3. A malformed RPC RESPONSE (or a transport raising an unexpected
     exception type) fails the run closed to UNKNOWN, exit code 3.
  4. No malformed input ever produces a HEALTHY verdict *because of* the
     malformation — HEALTHY only ever comes from well-formed healthy reads
     (a run whose logs are all malformed still reports HEALTHY funding
     state, with attention=True; that is the pre-existing 8.5.25 design:
     malformed logs are attention, not a funding verdict).

D4 SUPERSESSION (8.5.28, owner decision D4 — fail-closed malformed-log
semantics): invariant 2/4 as written above are SUPERSEDED. A malformed
log entry now demotes an otherwise-HEALTHY run to UNKNOWN (exit 3):
no malformed input ever produces a HEALTHY verdict, PERIOD. The
funding verdict still stands when it is already non-HEALTHY
(BRICKED/HALTED/STALE — see test_halted_with_all_logs_malformed_stays_
halted): the demotion applies only in the SAFE direction. The tests in
this file that asserted HEALTHY-with-malformed-logs
(test_mixed_good_and_bad_logs, test_oversized_log_list,
test_cli_int_log_entry_over_http) are updated to UNKNOWN / exit 3.

Run:  python3 tests/test_f1_fuzz.py -v        (from the worktree root)
  or: python3 -m unittest discover -s tests -v
"""

import json
import os
import random
import subprocess
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))

from test_detector import (  # noqa: E402
    FakeChain, make_detector, fallback_log, spend_settled_log, PAYMASTER,
)
from detector.gaspass_detector import (  # noqa: E402
    EVENT_TOPICS, MalformedResponse, RpcClient, RpcError,
)

KNOWN_VERDICTS = {"HEALTHY", "BRICKED_SURPLUS", "HALTED_SHORTFALL",
                  "UNKNOWN", "STALE_OR_CHANGED"}


class Wrap:
    """Transport wrapper: delegate to a FakeChain except for overridden
    methods, which return a fixed value, call a function, or raise."""

    def __init__(self, base, overrides):
        self.base = base
        self.overrides = overrides
        self.block_timestamp = base.block_timestamp

    def __call__(self, method, params):
        if method in self.overrides:
            override = self.overrides[method]
            if isinstance(override, BaseException):
                raise override
            if callable(override):
                return override(method, params)
            return override
        return self.base(method, params)


def good_log():
    return fallback_log("StreamPausedFallbackToBase")


# ---------------------------------------------------------------------------
# Malformed log entries — recorded, never a crash
# ---------------------------------------------------------------------------
class TestMalformedLogEntries(unittest.TestCase):
    def _run_with_logs(self, logs):
        chain = FakeChain()
        chain.logs = logs
        return make_detector(chain).run()

    def _assert_malformed_recorded(self, report, n=1):
        self.assertIn(report["verdict"], KNOWN_VERDICTS)
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), n)
        self.assertTrue(report["attention"])

    def test_int_log_entry_regression(self):
        # 8.5.25 observed crash: TypeError: 'int' object is not subscriptable
        report = self._run_with_logs([42])
        self._assert_malformed_recorded(report)

    def test_null_log_entry_regression(self):
        report = self._run_with_logs([None])
        self._assert_malformed_recorded(report)

    def test_string_log_entry(self):
        report = self._run_with_logs(["0xdeadbeef"])
        self._assert_malformed_recorded(report)

    def test_list_log_entry(self):
        report = self._run_with_logs([[EVENT_TOPICS["StreamPausedFallbackToBase"]]])
        self._assert_malformed_recorded(report)

    def test_bool_log_entry(self):
        report = self._run_with_logs([True])
        self._assert_malformed_recorded(report)

    def test_float_log_entry(self):
        report = self._run_with_logs([3.14])
        self._assert_malformed_recorded(report)

    def test_topics_none(self):
        log = good_log()
        log["topics"] = None
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_topics_empty_list(self):
        log = good_log()
        log["topics"] = []
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_topics_is_string(self):
        # A string is subscriptable, so topics[0] is a char — must still
        # end up malformed, not decoded or crashed.
        log = good_log()
        log["topics"] = EVENT_TOPICS["StreamPausedFallbackToBase"]
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_topics_int_element(self):
        # 8.5.25 observed crash class: AttributeError on .lower()
        log = good_log()
        log["topics"] = [123, "0x" + "01" * 32]
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_topics_none_element(self):
        log = good_log()
        log["topics"] = [None, "0x" + "01" * 32]
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_topics_too_many(self):
        log = good_log()
        log["topics"] = [EVENT_TOPICS["StreamPausedFallbackToBase"]] + ["0x" + "01" * 32] * 5
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_data_int(self):
        log = good_log()
        log["data"] = 12345
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_data_none(self):
        log = good_log()
        log["data"] = None
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_data_non_hex(self):
        log = good_log()
        log["data"] = "0xzz" * 16
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_data_no_0x_prefix(self):
        log = good_log()
        log["data"] = "ab" * 32
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_data_empty(self):
        log = good_log()
        log["data"] = "0x"
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_data_oversized(self):
        # 1 MiB of hex data: must be recorded malformed, not crash/OOM-adjacent.
        log = good_log()
        log["data"] = "0x" + "ab" * (512 * 1024)
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_log_missing_topics(self):
        log = good_log()
        del log["topics"]
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_log_missing_data(self):
        log = good_log()
        del log["data"]
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_log_empty_dict(self):
        self._assert_malformed_recorded(self._run_with_logs([{}]))

    def test_spend_settled_int_user_topic(self):
        # topics[2][-40:] on an int -> TypeError before the fix.
        log = spend_settled_log(stream_portion=0)
        log["topics"][2] = 999
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_spend_settled_short_data(self):
        log = spend_settled_log(stream_portion=0)
        log["data"] = "0x" + "00" * 64  # 2 words, need 5
        self._assert_malformed_recorded(self._run_with_logs([log]))

    def test_mixed_good_and_bad_logs(self):
        # One bad entry must not hide the good ones, and vice versa.
        # D4 (8.5.28): the good entries still decode and count, the bad
        # ones are still recorded — but the run is now UNKNOWN, not
        # HEALTHY: a malformed log means the event window cannot be
        # trusted, so HEALTHY is demoted (see D4_MALFORMED_LOG_SPEC.md).
        chain = FakeChain()
        chain.logs = [good_log(), 42, spend_settled_log(stream_portion=0),
                      {"topics": None}, good_log()]
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("D4 fail-closed", report["reasons"][-1])
        self.assertEqual(report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 2)
        self.assertEqual(report["eventScan"]["counts"]["SpendSettled"], 1)
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 2)
        self.assertTrue(report["attention"])

    def test_oversized_log_list(self):
        # 5,000 entries, every third one malformed: completes, counts exact.
        logs = []
        for i in range(5000):
            if i % 3 == 0:
                logs.append(i)  # int entry
            elif i % 3 == 1:
                logs.append(good_log())
            else:
                bad = good_log()
                bad["data"] = "0x1234"
                logs.append(bad)
        report = self._run_with_logs(logs)
        # D4 (8.5.28): counts are still exact, but the verdict is now
        # UNKNOWN (was HEALTHY): 3,333 malformed entries demote it.
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 5000 - 1667)
        self.assertEqual(
            report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 1667)


# ---------------------------------------------------------------------------
# Malformed RPC responses — whole run fails closed to UNKNOWN (exit 3)
# ---------------------------------------------------------------------------
class TestMalformedRpcResponses(unittest.TestCase):
    def _run_with_overrides(self, overrides, **kwargs):
        chain = FakeChain()
        det = make_detector(Wrap(chain, overrides), **kwargs)
        return det.run()

    def _assert_unknown(self, report):
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertTrue(report["reasons"])

    def test_chain_id_int(self):
        self._assert_unknown(self._run_with_overrides({"eth_chainId": 31337}))

    def test_chain_id_list(self):
        self._assert_unknown(self._run_with_overrides({"eth_chainId": ["0x7a69"]}))

    def test_chain_id_none(self):
        self._assert_unknown(self._run_with_overrides({"eth_chainId": None}))

    def test_chain_id_non_hex_string(self):
        self._assert_unknown(self._run_with_overrides({"eth_chainId": "31337"}))

    def test_block_number_int(self):
        self._assert_unknown(self._run_with_overrides({"eth_blockNumber": 100}))

    def test_block_number_too_long(self):
        # > 32 bytes: _parse_block_number must reject, not wrap/truncate.
        self._assert_unknown(
            self._run_with_overrides({"eth_blockNumber": "0x" + "ff" * 33}))

    def test_block_dict_missing_timestamp(self):
        self._assert_unknown(self._run_with_overrides(
            {"eth_getBlockByNumber": {"number": "0x64"}}))

    def test_block_is_list(self):
        self._assert_unknown(self._run_with_overrides(
            {"eth_getBlockByNumber": [{"timestamp": "0x64"}]}))

    def test_block_is_none(self):
        self._assert_unknown(self._run_with_overrides({"eth_getBlockByNumber": None}))

    def test_block_timestamp_nested_dict(self):
        self._assert_unknown(self._run_with_overrides(
            {"eth_getBlockByNumber": {"timestamp": {"nested": 1}, "number": "0x64"}}))

    def test_block_timestamp_int(self):
        self._assert_unknown(self._run_with_overrides(
            {"eth_getBlockByNumber": {"timestamp": 12345, "number": "0x64"}}))

    def test_get_code_int(self):
        self._assert_unknown(self._run_with_overrides({"eth_getCode": 12345}))

    def test_get_code_none(self):
        self._assert_unknown(self._run_with_overrides({"eth_getCode": None}))

    def test_eth_call_none(self):
        self._assert_unknown(self._run_with_overrides({"eth_call": None}))

    def test_eth_call_int(self):
        self._assert_unknown(self._run_with_overrides({"eth_call": 0}))

    def test_eth_call_non_hex(self):
        self._assert_unknown(self._run_with_overrides({"eth_call": "not-hex"}))

    def test_eth_call_odd_hex_garbage(self):
        self._assert_unknown(self._run_with_overrides({"eth_call": "0xzz"}))

    def test_eth_call_oversized(self):
        # 1 MiB return value: length check rejects, no crash.
        self._assert_unknown(
            self._run_with_overrides({"eth_call": "0x" + "ab" * (512 * 1024)}))

    def test_get_logs_none(self):
        self._assert_unknown(self._run_with_overrides({"eth_getLogs": None}))

    def test_get_logs_dict(self):
        self._assert_unknown(self._run_with_overrides({"eth_getLogs": {"a": 1}}))

    def test_get_logs_string(self):
        self._assert_unknown(self._run_with_overrides({"eth_getLogs": "0x1234"}))

    def test_get_logs_int(self):
        self._assert_unknown(self._run_with_overrides({"eth_getLogs": 7}))

    def test_transport_raises_type_error(self):
        # The catch-all: an unexpected exception type from the transport
        # must land on UNKNOWN, never escape run().
        self._assert_unknown(self._run_with_overrides(
            {"eth_getLogs": TypeError("boom from transport")}))

    def test_transport_raises_runtime_error(self):
        self._assert_unknown(self._run_with_overrides(
            {"eth_blockNumber": RuntimeError("boom from transport")}))

    def test_transport_raises_key_error(self):
        self._assert_unknown(self._run_with_overrides(
            {"eth_chainId": KeyError("boom from transport")}))

    def test_transport_raises_value_error(self):
        self._assert_unknown(self._run_with_overrides(
            {"eth_call": ValueError("boom from transport")}))

    def test_from_block_wrong_type(self):
        chain = FakeChain()
        report = make_detector(chain).run(from_block="100")
        self._assert_unknown(report)

    def test_from_block_bool(self):
        chain = FakeChain()
        report = make_detector(chain).run(from_block=True)
        self._assert_unknown(report)

    def test_to_block_wrong_type(self):
        chain = FakeChain()
        report = make_detector(chain).run(to_block=[100])
        self._assert_unknown(report)

    def test_defender_window_unexpected_exception_is_unknown_window(self):
        # spendRateWindow() raising a NON-RpcError must not crash the run:
        # window is unknown -> 120 s floor, halted verdict + verified plan
        # still stand (the window is advisory, never a classification input).
        # Only the defender call raises; every other call is healthy.
        base = FakeChain(expected=10 ** 18, live=10 ** 18 - 70 * 10 ** 15)

        def _selective(method, params):
            if method == "eth_call" and params[0]["to"].lower() == "0x" + "cc" * 20:
                raise AttributeError("defender blew up")
            return base(method, params)

        wrapped = Wrap(base, {"eth_call": _selective})
        wrapped.block_timestamp = base.block_timestamp
        report = make_detector(wrapped).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertEqual(report["recovery"]["waitSeconds"], 120)
        self.assertFalse(report["recovery"]["windowKnown"])

    def test_run_never_returns_safe_on_exception(self):
        # Whatever the transport throws, run() returns a report whose
        # verdict is UNKNOWN — it never leaks an exception, and never
        # reports HEALTHY for a run that did not complete its reads.
        for exc in (TypeError("t"), AttributeError("a"), KeyError("k"),
                    ValueError("v"), RuntimeError("r"), ZeroDivisionError("z")):
            report = self._run_with_overrides({"eth_chainId": exc})
            self.assertEqual(report["verdict"], "UNKNOWN", f"exc={exc!r}")
            self.assertNotEqual(report["verdict"], "HEALTHY")


# ---------------------------------------------------------------------------
# Raw HTTP envelope — RpcClient.call + full CLI exit codes
# ---------------------------------------------------------------------------
def _serve(responder):
    """Local HTTP JSON-RPC server. responder(method, params) returns either
    a dict (sent as a JSON-RPC envelope) or a raw string (sent as-is)."""

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(length)
            try:
                req = json.loads(raw.decode())
                body = responder(req.get("method"), req.get("params", []))
            except Exception as exc:  # noqa: BLE001 - test server
                body = {"jsonrpc": "2.0", "id": 1,
                        "error": {"code": -32603, "message": str(exc)}}
            payload = body if isinstance(body, str) else json.dumps(body)
            data = payload.encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def _envelope(result):
    return {"jsonrpc": "2.0", "id": 1, "result": result}


class TestRawHttpEnvelope(unittest.TestCase):
    def _client_for_raw(self, raw_body):
        server = _serve(lambda method, params: raw_body)
        self.addCleanup(lambda: (server.shutdown(), server.server_close()))
        return RpcClient(f"http://127.0.0.1:{server.server_address[1]}")

    def test_null_payload_regression(self):
        # 8.5.25 observed crash: TypeError: argument of type 'NoneType'
        # is not iterable (from `"error" in payload` on a JSON null).
        with self.assertRaises(MalformedResponse) as ctx:
            self._client_for_raw("null").call("eth_chainId", [])
        self.assertIn("not a JSON object", str(ctx.exception))

    def test_list_payload(self):
        with self.assertRaises(MalformedResponse):
            self._client_for_raw("[1, 2, 3]").call("eth_chainId", [])

    def test_list_payload_containing_result(self):
        # ["result"] passes the old `"result" in payload` check, then
        # crashes on payload["result"]. Must be MalformedResponse.
        with self.assertRaises(MalformedResponse):
            self._client_for_raw('["result"]').call("eth_chainId", [])

    def test_int_payload(self):
        with self.assertRaises(MalformedResponse):
            self._client_for_raw("42").call("eth_chainId", [])

    def test_string_payload(self):
        with self.assertRaises(MalformedResponse):
            self._client_for_raw('"hello"').call("eth_chainId", [])

    def test_bool_payload(self):
        with self.assertRaises(MalformedResponse):
            self._client_for_raw("true").call("eth_chainId", [])

    def test_well_formed_envelope_still_works(self):
        server = _serve(lambda m, p: _envelope("0x7a69"))
        self.addCleanup(lambda: (server.shutdown(), server.server_close()))
        client = RpcClient(f"http://127.0.0.1:{server.server_address[1]}")
        self.assertEqual(client.call("eth_chainId", []), "0x7a69")

    def _run_cli(self, responder):
        server = _serve(responder)
        self.addCleanup(lambda: (server.shutdown(), server.server_close()))
        proc = subprocess.run(
            [sys.executable, os.path.join(ROOT, "detector", "gaspass_detector.py"),
             "--rpc-url", f"http://127.0.0.1:{server.server_address[1]}",
             "--paymaster", PAYMASTER, "--chain-id", "31337", "--json"],
            capture_output=True, text=True, timeout=60,
        )
        return proc.returncode, json.loads(proc.stdout)

    def test_cli_null_payload_exit_3(self):
        # Malformed envelope over real HTTP -> UNKNOWN, exit code 3.
        code, report = self._run_cli(lambda m, p: "null")
        self.assertEqual(code, 3, report)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("not a JSON object", report["reasons"][0])

    def test_cli_healthy_http_chain_exit_0(self):
        chain = FakeChain()

        def responder(method, params):
            try:
                return _envelope(chain(method, params))
            except (RpcError, MalformedResponse) as exc:
                return {"jsonrpc": "2.0", "id": 1,
                        "error": {"code": -32603, "message": str(exc)}}

        code, report = self._run_cli(responder)
        self.assertEqual(code, 0, report)
        self.assertEqual(report["verdict"], "HEALTHY")

    def test_cli_int_log_entry_over_http(self):
        # The log-entry crash path, exercised end-to-end over real HTTP:
        # D4 (8.5.28): exit 3 (UNKNOWN), malformed log recorded,
        # attention set. (Pre-D4 this was exit 0 / HEALTHY — the
        # funding verdict stood despite the malformed log.)
        chain = FakeChain()
        chain.logs = [42, good_log()]

        def responder(method, params):
            try:
                return _envelope(chain(method, params))
            except (RpcError, MalformedResponse) as exc:
                return {"jsonrpc": "2.0", "id": 1,
                        "error": {"code": -32603, "message": str(exc)}}

        code, report = self._run_cli(responder)
        self.assertEqual(code, 3, report)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)
        self.assertTrue(report["attention"])


# ---------------------------------------------------------------------------
# Seeded fuzz — random garbage must never crash run() or RpcClient
# ---------------------------------------------------------------------------
JUNK_SCALARS = [None, True, False, 0, 1, -1, 42, 3.14, "", "0x", "0xzz",
                "hello", [], {}, [1, 2], {"a": 1}, "0x" + "ff" * 64,
                "0x" + "00" * 32, 10 ** 30, -10 ** 30, "0x" + "ab" * 600]


def _is_valid_word(value):
    """True iff value is a well-formed 32-byte 0x word (decodable by the
    strict ABI decoder). Used to separate 'junk the decoder must reject'
    from 'degenerate but well-formed' in the fuzz assertions."""
    if not isinstance(value, str) or not value.startswith("0x"):
        return False
    try:
        return len(bytes.fromhex(value[2:])) == 32
    except ValueError:
        return False


def _random_log(rng):
    kind = rng.randrange(6)
    if kind == 0:
        return rng.choice(JUNK_SCALARS)
    if kind == 1:
        return {"topics": rng.choice(JUNK_SCALARS),
                "data": rng.choice(JUNK_SCALARS)}
    if kind == 2:
        topics = [rng.choice(JUNK_SCALARS) for _ in range(rng.randrange(0, 5))]
        return {"topics": topics,
                "data": rng.choice(JUNK_SCALARS),
                "blockNumber": rng.choice(JUNK_SCALARS),
                "transactionHash": rng.choice(JUNK_SCALARS)}
    if kind == 3:
        return {"topics": [rng.choice(list(EVENT_TOPICS.values()))] +
                [rng.choice(JUNK_SCALARS) for _ in range(rng.randrange(0, 3))],
                "data": rng.choice(JUNK_SCALARS)}
    if kind == 4:
        return {"topics": [rng.choice(list(EVENT_TOPICS.values())),
                           "0x" + "01" * 32],
                "data": "0x" + bytes(rng.randrange(256)
                                     for _ in range(rng.randrange(0, 200))).hex()}
    return {"topics": [rng.choice(list(EVENT_TOPICS.values())),
                       "0x" + "01" * 32,
                       "0x" + "00" * 12 + "dd" * 20,
                       "0x" + "aa" * 32],
            "data": "0x" + bytes(rng.randrange(256)
                                 for _ in range(rng.randrange(0, 200))).hex()}


class TestFuzz(unittest.TestCase):
    def test_fuzz_random_log_entries(self):
        rng = random.Random(8526)
        for trial in range(300):
            chain = FakeChain()
            chain.logs = [_random_log(rng) for _ in range(rng.randrange(0, 20))]
            report = make_detector(chain).run()  # must never raise
            self.assertIn(report["verdict"], KNOWN_VERDICTS, f"trial={trial}")
            # Every log is either decoded into exactly one event bucket
            # or recorded malformed — nothing is silently dropped.
            decoded = sum(report["eventScan"]["counts"].values())
            malformed = len(report["eventScan"]["malformedLogs"])
            self.assertEqual(decoded + malformed, len(chain.logs),
                             f"trial={trial}")
            if malformed:
                self.assertTrue(report["attention"], f"trial={trial}")

    def test_fuzz_random_rpc_results(self):
        rng = random.Random(2626)
        for trial in range(200):
            junk = rng.choice(JUNK_SCALARS)
            chain = FakeChain()
            report = make_detector(Wrap(chain, {"eth_call": junk})).run()
            self.assertIn(report["verdict"], KNOWN_VERDICTS, f"trial={trial}")
            # A junk eth_call return that is NOT a well-formed 32-byte word
            # can never yield a HEALTHY verdict from a completed read:
            # the strict 32-byte decoder rejects it -> UNKNOWN.
            # (A well-formed all-zero word IS decodable — the FakeChain
            # answers code for every address, so it can read HEALTHY.
            # That is a harness artifact, not a detector hole: on a real
            # chain the zero entryPoint/defender would have no code and
            # identify() would fail closed. It is excluded here, not hidden.)
            if not _is_valid_word(junk):
                self.assertEqual(report["verdict"], "UNKNOWN", f"trial={trial}")

    def test_fuzz_random_envelope_payloads(self):
        junk_bodies = ["null", "true", "false", "0", "-1", "3.14", '""',
                       '"0x7a69"', "[]", "[null]", '["result"]', "{}",
                       '{"error": {"code": -1}}', '{"result": null}',
                       '{"result": 31337}', '{"result": ["0x7a69"]}',
                       '{"jsonrpc": "2.0"}', "not json at all", ""]
        # Only well-formed envelopes carrying a "result" may return one.
        well_formed = {'{"result": null}': None,
                       '{"result": 31337}': 31337,
                       '{"result": ["0x7a69"]}': ["0x7a69"]}
        for trial in range(len(junk_bodies)):
            body = junk_bodies[trial]
            server = _serve(lambda m, p, b=body: b)
            try:
                client = RpcClient(f"http://127.0.0.1:{server.server_address[1]}")
                try:
                    result = client.call("eth_chainId", [])
                except (MalformedResponse, RpcError):
                    continue  # fail-closed: the only acceptable outcome
                # A returned result is only acceptable from a well-formed
                # envelope carrying a real result.
                self.assertIn(body, well_formed,
                              f"trial={trial} body={body!r} result={result!r}")
                self.assertEqual(result, well_formed[body])
            finally:
                server.shutdown()
                server.server_close()

    def test_fuzz_random_nested_rpc_structures(self):
        rng = random.Random(86)

        def nested(depth):
            if depth == 0:
                return rng.choice(JUNK_SCALARS)
            kind = rng.randrange(3)
            if kind == 0:
                return [nested(depth - 1) for _ in range(rng.randrange(0, 3))]
            if kind == 1:
                return {rng.choice(["a", "timestamp", "result", "topics"]):
                        nested(depth - 1)
                        for _ in range(rng.randrange(0, 3))}
            return rng.choice(JUNK_SCALARS)

        for trial in range(200):
            junk = nested(3)
            chain = FakeChain()
            report = make_detector(
                Wrap(chain, {"eth_getBlockByNumber": junk})).run()
            # Must never raise; verdict is always one of the known set.
            # (No HEALTHY assertion here: a random nested structure can
            # accidentally contain a syntactically valid timestamp, e.g.
            # {"timestamp": "0x..."} with a future value, which passes the
            # freshness check on its face. The targeted non-HEALTHY cases
            # — list / None / missing timestamp / nested-dict timestamp /
            # int timestamp — are proven in TestMalformedRpcResponses.)
            self.assertIn(report["verdict"], KNOWN_VERDICTS, f"trial={trial}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
