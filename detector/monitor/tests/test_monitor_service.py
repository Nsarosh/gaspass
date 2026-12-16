#!/usr/bin/env python3
"""Unit + CLI tests for the GasPass live-monitoring service (8.5.65 S1).

Two layers, mirroring the detector's own test layout:
  * Unit tests — a FakeChain transport (reused from the detector's
    committed test helpers) answers the detector's RPC calls, so every
    service behaviour is deterministic: clean traffic, storm trip at
    10 signals, storm recovery/clear, #6 drain signals never folding
    into the storm count, malformed logs never counting, spend-rate
    would-trip attention, RPC failure fail-closed, exit-code
    precedence, read-only method set, and default-OFF flags.
  * CLI tests — the real service subprocess over a real local HTTP
    server (same pattern as the detector's TestStormCli): exit codes,
    alert-log contents, state-file transitions, and the daemon loop.

Run:  python3 -m unittest discover -s tests -v   (from s1/)
  or: python3 tests/test_monitor_service.py -v
"""

import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

S1 = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Repo root relative to this file (detector/monitor/tests/ -> repo root),
# so the tests exercise THIS checkout's detector, not another tree.
REPO = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, S1)
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.join(REPO, "detector"))
sys.path.insert(0, os.path.join(REPO, "detector", "tests"))

import gaspass_monitor as mon  # noqa: E402
from detector import gaspass_detector as det_mod  # noqa: E402
from test_c4_postop_reverts import (  # noqa: E402
    RoutedChain, debit_failed_reason, postop_log, uoe_log,
)
from test_c4_spend_rate import DefenderChain  # noqa: E402
from test_detector import (  # noqa: E402
    ETHER, FakeChain, PAYMASTER, fallback_log, spend_settled_log,
)
from test_f2_storm import episode_logs  # noqa: E402

MONITOR_PY = os.path.join(S1, "gaspass_monitor.py")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _detector_shim(chain):
    """A fake detector module whose GasPassDetector answers from `chain`.

    The real GasPassDetector takes a `transport` kwarg; the service
    never passes one (it talks real HTTP). The shim injects the fake
    transport and drops the rpc_url, so the Monitor logic is tested
    without any socket."""
    def _factory(**kwargs):
        # rpc_url is required positionally by the real constructor but
        # unused when a transport is injected; keep it.
        return det_mod.GasPassDetector(transport=chain, **kwargs)
    return types.SimpleNamespace(GasPassDetector=_factory)


class _RecordingChain:
    """Wraps a chain and records every RPC method name issued."""

    def __init__(self, inner):
        self.inner = inner
        self.methods = []

    def __call__(self, method, params):
        self.methods.append(method)
        return self.inner(method, params)


def _cfg(tmpdir, **overrides):
    cfg = {
        "rpc_url": "http://127.0.0.1:9",  # unused: shim transport answers
        "paymaster": PAYMASTER,
        "chain_id": 31337,
        "poll_seconds": 60,
        "storm_alert": False,
        "storm_max_events": 10,
        "cancel_watch": False,
        "postop_revert_watch": False,
        "uoe_monitor": False,
        "pinned_stream_id": None,
        "alert_log": os.path.join(tmpdir, "alerts.jsonl"),
        "state_file": os.path.join(tmpdir, "state.json"),
        "webhook_url": None,
        "detector_dir": os.path.join(REPO, "detector"),
        "from_block": None,
        "to_block": None,
        "max_block_age_seconds": 300,
        "state_dir": tmpdir,
    }
    cfg.update(overrides)
    return cfg


def _alerts(tmpdir):
    path = os.path.join(tmpdir, "alerts.jsonl")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]


def _state(tmpdir):
    path = os.path.join(tmpdir, "state.json")
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def _types(alerts):
    return [a["type"] for a in alerts]


class _Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.out = io.StringIO()

    def monitor(self, chain, **overrides):
        return mon.Monitor(_cfg(self.tmp.name, **overrides),
                           _detector_shim(chain))

    def run_monitor(self, chain, **overrides):
        m = self.monitor(chain, **overrides)
        return m.run_once(out=self.out)


# ---------------------------------------------------------------------------
# Unit: clean traffic, storm trip, recovery, precedence
# ---------------------------------------------------------------------------
class TestCleanAndStorm(_Base):
    def test_clean_traffic_exit_0_no_alerts(self):
        chain = FakeChain()
        res = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res["exit_code"], 0)
        self.assertEqual(res["report"]["verdict"], "HEALTHY")
        self.assertEqual(res["report"]["storm"]["count"], 0)
        self.assertEqual(_alerts(self.tmp.name), [])
        self.assertEqual(_state(self.tmp.name)["last_exit"], 0)
        self.assertFalse(_state(self.tmp.name)["storm_active"])

    def test_storm_off_exits_0_even_at_50_signals(self):
        # Backward compatibility (8.5.25 behaviour): storm observed, no alert.
        chain = FakeChain()
        chain.logs = episode_logs(25)
        res = self.run_monitor(chain)  # storm_alert defaults False
        self.assertEqual(res["exit_code"], 0)
        self.assertEqual(res["report"]["storm"]["count"], 50)
        self.assertFalse(res["report"]["storm"]["detected"])
        self.assertEqual(_alerts(self.tmp.name), [])

    def test_storm_at_threshold_10_exits_4_with_alert(self):
        chain = FakeChain()
        chain.logs = episode_logs(5)  # 5 episodes = 10 signals
        res = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res["exit_code"], 4)
        self.assertTrue(res["report"]["storm"]["detected"])
        alerts = _alerts(self.tmp.name)
        self.assertIn("FALLBACK_STORM", _types(alerts))
        self.assertIn("STORM_STARTED", _types(alerts))
        storm_alert = [a for a in alerts if a["type"] == "FALLBACK_STORM"][0]
        self.assertEqual(storm_alert["count"], 10)
        self.assertEqual(storm_alert["threshold"], 10)
        self.assertEqual(storm_alert["severity"], "warning")
        state = _state(self.tmp.name)
        self.assertTrue(state["storm_active"])
        self.assertIn("storm_since_utc", state)

    def test_nine_signals_silent(self):
        chain = FakeChain()
        chain.logs = episode_logs(4) + [fallback_log("StreamPausedFallbackToBase")]
        res = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res["exit_code"], 0)
        self.assertEqual(res["report"]["storm"]["count"], 9)
        self.assertFalse(res["report"]["storm"]["detected"])
        self.assertEqual(_alerts(self.tmp.name), [])

    def test_storm_clears_on_next_clean_run(self):
        chain = FakeChain()
        chain.logs = episode_logs(5)
        res1 = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res1["exit_code"], 4)
        self.assertTrue(_state(self.tmp.name)["storm_active"])
        chain.logs = []
        res2 = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res2["exit_code"], 0)
        alerts = _alerts(self.tmp.name)
        self.assertIn("STORM_CLEARED", _types(alerts))
        self.assertFalse(_state(self.tmp.name)["storm_active"])
        self.assertNotIn("storm_since_utc", _state(self.tmp.name))

    def test_storm_not_cleared_by_unknown_run(self):
        # Bug-hunt 2026-12-16 10:30: STORM_CLEARED only on a HEALTHY
        # clean run; an UNKNOWN run keeps storm_active in state.
        chain = FakeChain()
        chain.logs = episode_logs(5)
        res1 = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res1["exit_code"], 4)
        self.assertTrue(_state(self.tmp.name)["storm_active"])
        bad = FakeChain(rpc_error_on={"eth_chainId"})
        res2 = self.run_monitor(bad, storm_alert=True)
        self.assertEqual(res2["report"]["verdict"], "UNKNOWN")
        self.assertNotIn("STORM_CLEARED", _types(_alerts(self.tmp.name)))
        self.assertTrue(_state(self.tmp.name)["storm_active"])
        self.assertIn("storm_since_utc", _state(self.tmp.name))
        # A later HEALTHY clean run does clear it.
        chain.logs = []
        res3 = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res3["exit_code"], 0)
        self.assertIn("STORM_CLEARED", _types(_alerts(self.tmp.name)))
        self.assertFalse(_state(self.tmp.name)["storm_active"])

    def test_halted_beats_storm_exit_2(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15)
        chain.logs = episode_logs(25)
        res = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res["exit_code"], 2)
        self.assertEqual(res["report"]["verdict"], "HALTED_SHORTFALL")
        self.assertTrue(res["report"]["storm"]["detected"])
        alerts = _alerts(self.tmp.name)
        self.assertIn("FUNDING_HALTED_SHORTFALL", _types(alerts))
        # The storm is still recorded (STORM_STARTED fires) even though
        # the exit code is the funding verdict's.
        self.assertIn("STORM_STARTED", _types(alerts))


# ---------------------------------------------------------------------------
# Unit: #6 drain signals never fold into the storm count (8.5.62)
# ---------------------------------------------------------------------------
class TestDrainNoFolding(_Base):
    def _chain_with(self, n_episodes, n_drains):
        chain = RoutedChain()
        chain.logs = episode_logs(n_episodes)
        chain.postop_logs = [postop_log(reason=debit_failed_reason(), log_index=i)
                             for i in range(n_drains)]
        # One matching UOE per drain, same userOpHash namespace: the
        # helper builds UOEs with distinct hashes per index.
        from test_c4_postop_reverts import UOH  # noqa
        chain.uoe_pool = []
        for i in range(n_drains):
            uoh = "0x" + f"{i + 1:02x}" * 32
            chain.postop_logs[i] = postop_log(user_op_hash=uoh,
                                              reason=debit_failed_reason(),
                                              log_index=i)
            chain.uoe_pool.append(uoe_log(user_op_hash=uoh, log_index=i))
        return chain

    def test_drains_alone_never_trip_a_storm(self):
        chain = self._chain_with(0, 5)
        res = self.run_monitor(chain, storm_alert=True, postop_revert_watch=True)
        self.assertEqual(res["exit_code"], 0)
        self.assertEqual(res["report"]["storm"]["count"], 0)
        self.assertFalse(res["report"]["storm"]["detected"])
        self.assertEqual(len(res["report"]["postOpReverts"]["streamDebitFailed"]), 5)
        alerts = _alerts(self.tmp.name)
        self.assertIn("POSTOP_DRAIN_SIGNALS", _types(alerts))
        self.assertNotIn("FALLBACK_STORM", _types(alerts))

    def test_drains_do_not_inflate_storm_count(self):
        # 5 fallback episodes (10 signals) + 5 drain signals: the storm
        # count must stay 10, NOT 15 (the 8.5.62 no-folding rule).
        chain = self._chain_with(5, 5)
        res = self.run_monitor(chain, storm_alert=True, postop_revert_watch=True)
        self.assertEqual(res["exit_code"], 4)
        self.assertEqual(res["report"]["storm"]["count"], 10)
        self.assertEqual(res["report"]["storm"]["breakdown"]["spendSettledZeroStream"], 5)
        drain = [a for a in _alerts(self.tmp.name)
                 if a["type"] == "POSTOP_DRAIN_SIGNALS"][0]
        self.assertEqual(drain["streamDebitFailed"], 5)
        self.assertEqual(drain["stormCount"], 10)

    def test_postop_watch_off_issues_no_postop_logs_call(self):
        chain = RoutedChain()
        chain.logs = episode_logs(1)
        self.run_monitor(chain, storm_alert=True, postop_revert_watch=False)
        postop_calls = [c for c in chain.calls
                        if c[0] == "eth_getLogs"
                        and c[1][0].get("topics") == [det_mod.POST_OP_REVERT_TOPIC]]
        self.assertEqual(postop_calls, [])


# ---------------------------------------------------------------------------
# Unit: malformed logs, spend-rate watch, RPC failure, read-only set
# ---------------------------------------------------------------------------
class TestFailClosedAndWatches(_Base):
    def test_malformed_log_demotes_healthy_to_unknown_exit_3(self):
        chain = FakeChain()
        chain.logs = [{
            "topics": ["0x" + "ff" * 32],  # unknown signature
            "data": "0x",
            "blockNumber": "0x64",
            "transactionHash": "0x" + "cc" * 32,
            "logIndex": "0x0",
            "address": PAYMASTER,
        }]
        res = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res["exit_code"], 3)
        self.assertEqual(res["report"]["verdict"], "UNKNOWN")
        self.assertEqual(res["report"]["storm"]["count"], 0)
        self.assertIn("MONITOR_UNKNOWN", _types(_alerts(self.tmp.name)))

    def test_malformed_logs_never_count_as_storm_signals(self):
        chain = FakeChain()
        malformed = [{
            "topics": ["0x" + "ff" * 32],
            "data": "0x",
            "blockNumber": "0x64",
            "transactionHash": "0x" + "cc" * 32,
            "logIndex": hex(i),
            "address": PAYMASTER,
        } for i in range(10)]
        chain.logs = episode_logs(5) + malformed
        res = self.run_monitor(chain, storm_alert=True)
        # Detector precedence is 2 > 4 > 3 > 0: the 10 valid signals DO
        # trip the storm (exit 4) even though the malformed logs demote
        # the verdict to UNKNOWN. What must NOT happen is the malformed
        # entries inflating the count (10, not 20) or manufacturing a
        # storm on their own (covered by the single-malformed test).
        self.assertEqual(res["report"]["storm"]["count"], 10)
        self.assertEqual(res["report"]["verdict"], "UNKNOWN")
        self.assertEqual(res["exit_code"], 4)

    def test_spend_rate_would_trip_is_attention_only(self):
        chain = DefenderChain(threshold=10 ** 12, window=120, rate=2 * 10 ** 12)
        res = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res["exit_code"], 0)
        self.assertTrue(res["report"]["spendRateWatch"]["wouldTrip"])
        alerts = _alerts(self.tmp.name)
        self.assertIn("SPEND_RATE_WOULD_TRIP", _types(alerts))

    def test_detector_construction_failure_is_monitor_error(self):
        # If the detector itself cannot even be constructed, run() never
        # runs — the service must still fail closed with MONITOR_ERROR.
        def _boom(**kwargs):
            raise RuntimeError("detector cannot start")
        broken = types.SimpleNamespace(GasPassDetector=_boom)
        m = mon.Monitor(_cfg(self.tmp.name, storm_alert=True), broken)
        res = m.run_once(out=self.out)
        self.assertEqual(res["exit_code"], 3)
        self.assertIsNone(res["report"])
        self.assertIsNotNone(res["error"])
        self.assertIn("MONITOR_ERROR", _types(_alerts(self.tmp.name)))
        self.assertEqual(_state(self.tmp.name)["consecutive_errors"], 1)

    def test_rpc_error_fails_closed_monitor_error_exit_3(self):
        # The detector catches the RpcError itself and returns an
        # UNKNOWN report (fail-closed); the service therefore emits
        # MONITOR_UNKNOWN, exit 3 — never healthy, never a crash.
        chain = FakeChain(rpc_error_on={"eth_chainId"})
        res = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res["exit_code"], 3)
        self.assertIsNotNone(res["report"])
        self.assertEqual(res["report"]["verdict"], "UNKNOWN")
        self.assertIsNone(res["error"])
        self.assertIn("MONITOR_UNKNOWN", _types(_alerts(self.tmp.name)))
        self.assertEqual(_state(self.tmp.name)["last_verdict"], "UNKNOWN")
        self.assertEqual(_state(self.tmp.name)["consecutive_errors"], 1)

    def test_consecutive_errors_accumulate(self):
        chain = FakeChain(rpc_error_on={"eth_chainId"})
        self.run_monitor(chain)
        self.run_monitor(chain)
        self.assertEqual(_state(self.tmp.name)["consecutive_errors"], 2)
        # A good run resets the counter.
        self.run_monitor(FakeChain())
        self.assertEqual(_state(self.tmp.name)["consecutive_errors"], 0)

    def test_only_read_only_rpc_methods_issued(self):
        chain = FakeChain()
        chain.logs = episode_logs(5)
        rec = _RecordingChain(chain)
        m = mon.Monitor(_cfg(self.tmp.name, storm_alert=True,
                             cancel_watch=True, postop_revert_watch=True,
                             uoe_monitor=True),
                        _detector_shim(rec))
        m.run_once(out=self.out)
        issued = set(rec.methods)
        self.assertTrue(issued <= mon.READ_ONLY_METHODS,
                        f"non-read-only methods issued: {issued - mon.READ_ONLY_METHODS}")
        self.assertNotIn("eth_sendTransaction", issued)
        self.assertNotIn("eth_sendRawTransaction", issued)


# ---------------------------------------------------------------------------
# Unit: config defaults + precedence + validation
# ---------------------------------------------------------------------------
class TestConfig(_Base):
    def _ns(self, **kw):
        ns = types.SimpleNamespace(
            config=None, rpc_url=None, paymaster=None, chain_id=None,
            poll_seconds=None, storm_alert=None, storm_max_events=None,
            cancel_watch=None, postop_revert_watch=None, uoe_monitor=None,
            pinned_stream_id=None, alert_log=None, state_file=None,
            state_dir=None, webhook_url=None, detector_dir=None,
            from_block=None, to_block=None, max_block_age_seconds=None,
        )
        for k, v in kw.items():
            setattr(ns, k, v)
        return ns

    def test_defaults_are_all_off(self):
        # Candidate B: storm alerting defaults ON (F2 fix); the other
        # watches stay default OFF.
        cfg = mon.build_config(self._ns(paymaster=PAYMASTER))
        self.assertTrue(cfg["storm_alert"])
        self.assertFalse(cfg["cancel_watch"])
        self.assertFalse(cfg["postop_revert_watch"])
        self.assertFalse(cfg["uoe_monitor"])
        self.assertEqual(cfg["storm_max_events"], 10)
        self.assertEqual(cfg["chain_id"], 688689)
        self.assertEqual(cfg["rpc_url"], "http://127.0.0.1:8557")
        self.assertEqual(cfg["poll_seconds"], 60)
        self.assertIsNone(cfg["webhook_url"])

    def test_config_file_then_env_then_cli(self):
        cfg_path = os.path.join(self.tmp.name, "cfg.json")
        with open(cfg_path, "w") as fh:
            json.dump({"poll_seconds": 11, "storm_alert": True,
                       "storm_max_events": 7, "rpc_url": "http://file:1"}, fh)
        os.environ["GASPASS_MONITOR_POLL_SECONDS"] = "22"
        self.addCleanup(os.environ.pop, "GASPASS_MONITOR_POLL_SECONDS")
        cfg = mon.build_config(self._ns(config=cfg_path, paymaster=PAYMASTER,
                                        poll_seconds=33))
        self.assertEqual(cfg["poll_seconds"], 33)   # CLI wins over env
        self.assertTrue(cfg["storm_alert"])         # from file
        self.assertEqual(cfg["storm_max_events"], 7)
        self.assertEqual(cfg["rpc_url"], "http://file:1")


    def test_day1_config_validation(self):
        # DAY1-S2: malformed values fail at startup, not mid-poll.
        bad = [
            dict(paymaster="0x" + "zz" * 20),                 # non-hex address
            dict(paymaster=PAYMASTER, chain_id=0),
            dict(paymaster=PAYMASTER, chain_id=-1),
            dict(paymaster=PAYMASTER, chain_id=True),   # bool is not a chain id
            dict(paymaster=PAYMASTER, chain_id=False),
            dict(paymaster=PAYMASTER, rpc_url="file:///etc/passwd"),
            dict(paymaster=PAYMASTER, rpc_url="https://user:pass@rpc.example"),
            dict(paymaster=PAYMASTER, webhook_url="ftp://example.com/hook"),
            dict(paymaster=PAYMASTER, from_block=-5),
            dict(paymaster=PAYMASTER, max_block_age_seconds=0),
            dict(paymaster=PAYMASTER, pinned_stream_id="0x1234"),
        ]
        for kw in bad:
            with self.assertRaises(ValueError, msg=str(kw)):
                mon.build_config(self._ns(**kw))
        # Valid values still accepted.
        cfg = mon.build_config(self._ns(
            paymaster=PAYMASTER, rpc_url="https://rpc.example/v2/key",
            webhook_url="https://hooks.example/x",
            pinned_stream_id="0x" + "ab" * 32))
        self.assertEqual(cfg["chain_id"], 688689)

    def test_missing_paymaster_is_usage_error(self):
        with self.assertRaises(ValueError):
            mon.build_config(self._ns())

    def test_bad_threshold_is_usage_error(self):
        with self.assertRaises(ValueError):
            mon.build_config(self._ns(paymaster=PAYMASTER, storm_max_events=0))

    def test_inverted_block_range_is_usage_error(self):
        # Phase 8.5.66 (S2, B-06): from_block > to_block must fail at
        # validation — the detector's _split_range returns [] for an
        # inverted range, so the event window would never be scanned
        # yet the run could exit HEALTHY on an empty window.
        with self.assertRaises(ValueError):
            mon.build_config(self._ns(paymaster=PAYMASTER,
                                      from_block=500, to_block=100))

    def test_block_range_equal_or_one_sided_is_accepted(self):
        cfg = mon.build_config(self._ns(paymaster=PAYMASTER,
                                        from_block=100, to_block=100))
        self.assertEqual((cfg["from_block"], cfg["to_block"]), (100, 100))
        cfg = mon.build_config(self._ns(paymaster=PAYMASTER, from_block=500))
        self.assertEqual((cfg["from_block"], cfg["to_block"]), (500, None))
        cfg = mon.build_config(self._ns(paymaster=PAYMASTER, to_block=100))
        self.assertEqual((cfg["from_block"], cfg["to_block"]), (None, 100))

    def test_null_config_values_keep_defaults_not_crash(self):
        # Bug-hunt 2026-12-16 10:30: explicit JSON null crashed the
        # numeric validators with TypeError.
        cfg_path = os.path.join(self.tmp.name, "nulls.json")
        with open(cfg_path, "w") as fh:
            json.dump({"paymaster": PAYMASTER, "storm_max_events": None,
                       "poll_seconds": None, "rpc_url": None,
                       "chain_id": None, "max_log_span": None}, fh)
        cfg = mon.build_config(self._ns(config=cfg_path))
        self.assertEqual(cfg["storm_max_events"], 10)
        self.assertEqual(cfg["poll_seconds"], 60)
        self.assertEqual(cfg["rpc_url"], "http://127.0.0.1:8557")
        self.assertEqual(cfg["max_log_span"], 999)

    def test_explicit_max_log_span_zero_is_passed_through(self):
        # Bug-hunt 2026-12-16 10:30: `or 999` widened explicit 0.
        seen = {}

        class _Det:
            def run(self, from_block=None, to_block=None):
                return {"verdict": "HEALTHY", "storm": {"detected": False},
                        "latestBlock": 1, "reasons": []}

        def _factory(**kwargs):
            seen.update(kwargs)
            return _Det()

        m = mon.Monitor(_cfg(self.tmp.name, max_log_span=0),
                        types.SimpleNamespace(GasPassDetector=_factory))
        m.run_once(out=self.out)
        self.assertEqual(seen["max_log_span"], 0)

    def test_print_config_redacts_rpc_url_path(self):
        # Bug-hunt 2026-12-16 10:30: rpc_url paths carry API keys.
        import contextlib
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = mon.main(["--paymaster", PAYMASTER,
                           "--rpc-url", "https://rpc.example/v2/SECRETKEY",
                           "--webhook-url", "https://hooks.example/SECRET2",
                           "--print-config"])
        self.assertEqual(rc, 0)
        out = buf.getvalue()
        self.assertNotIn("SECRETKEY", out)
        self.assertNotIn("SECRET2", out)
        self.assertIn("rpc.example", out)
        self.assertEqual(mon._redact_url_host(
            "https://rpc.example:8545/v2/key"), "https://rpc.example:8545/…")

    def test_unknown_config_key_is_usage_error(self):
        cfg_path = os.path.join(self.tmp.name, "bad.json")
        with open(cfg_path, "w") as fh:
            json.dump({"nope": 1}, fh)
        with self.assertRaises(ValueError):
            mon.build_config(self._ns(config=cfg_path, paymaster=PAYMASTER))

    def test_service_source_contains_no_send_path(self):
        with open(MONITOR_PY, encoding="utf-8") as fh:
            src = fh.read()
        for needle in ("eth_sendTransaction", "eth_sendRawTransaction",
                       "evaluateAndTrip(", "depositTo(", "resetCircuitBreaker("):
            # The words may appear in the docstring as names; they must
            # never appear as a call or an RPC method string.
            self.assertNotIn(f'"{needle}', src)
            self.assertNotIn(f"'{needle}", src)


# ---------------------------------------------------------------------------
# Unit: corrupt state file (Phase 8.5.66 S2, B-05)
# ---------------------------------------------------------------------------
class TestCorruptState(_Base):
    def _seed_corrupt(self, prior=None):
        # A prior storm + error count, then the file is corrupted —
        # the S1 probe scenario (M1).
        prior = prior or {"storm_active": True,
                          "storm_since_utc": "2026-12-10T00:00:00+00:00",
                          "consecutive_errors": 5, "last_exit": 4,
                          "storm_count": 10}
        path = os.path.join(self.tmp.name, "state.json")
        with open(path, "w") as fh:
            json.dump(prior, fh)
        corrupt = "{corrupt json!!!"
        with open(path, "w") as fh:
            fh.write(corrupt)
        return path, corrupt.encode()

    def _backups(self):
        import glob
        return glob.glob(os.path.join(self.tmp.name, "state.json.corrupt.*"))

    def test_read_state_missing_is_fresh_start(self):
        path = os.path.join(self.tmp.name, "no-such-state.json")
        self.assertEqual(mon.read_state(path), {})

    def test_read_state_corrupt_raises(self):
        path, _ = self._seed_corrupt()
        with self.assertRaises(mon.StateFileCorrupt):
            mon.read_state(path)

    def test_read_state_non_dict_raises(self):
        path = os.path.join(self.tmp.name, "state.json")
        with open(path, "w") as fh:
            fh.write("[1, 2, 3]")
        with self.assertRaises(mon.StateFileCorrupt):
            mon.read_state(path)

    def test_corrupt_state_healthy_run_alerts_and_clears(self):
        path, corrupt_bytes = self._seed_corrupt()
        res = self.run_monitor(FakeChain(), storm_alert=True)
        self.assertEqual(res["exit_code"], 0)
        alert_types = _types(_alerts(self.tmp.name))
        # The corruption is announced, never silent ...
        self.assertIn("MONITOR_STATE_CORRUPT", alert_types)
        # ... and the assumed-active storm is cleared by the clean run.
        self.assertIn("STORM_CLEARED", alert_types)
        # The corrupt bytes are preserved for forensics.
        backups = self._backups()
        self.assertEqual(len(backups), 1)
        with open(backups[0], "rb") as fh:
            self.assertEqual(fh.read(), corrupt_bytes)
        # The resulting state is a fresh, valid state — not a silent
        # reset of a live storm: storm_active is False because the
        # clean run cleared it, with the loss documented in the alert.
        state = _state(self.tmp.name)
        self.assertFalse(state["storm_active"])
        self.assertNotIn("storm_since_utc", state)

    def test_corrupt_state_storm_run_continues_without_spurious_start(self):
        self._seed_corrupt()
        chain = FakeChain()
        chain.logs = episode_logs(5)  # 10 signals >= threshold
        res = self.run_monitor(chain, storm_alert=True)
        self.assertEqual(res["exit_code"], 4)
        alert_types = _types(_alerts(self.tmp.name))
        self.assertIn("MONITOR_STATE_CORRUPT", alert_types)
        self.assertIn("FALLBACK_STORM", alert_types)
        # The storm was assumed already active, so no spurious
        # STORM_STARTED for a storm that predates the corruption.
        self.assertNotIn("STORM_STARTED", alert_types)
        state = _state(self.tmp.name)
        self.assertTrue(state["storm_active"])

    def test_corrupt_state_plus_detector_failure_still_fails_closed(self):
        self._seed_corrupt()

        def _boom(**kwargs):
            raise RuntimeError("detector cannot start")
        broken = types.SimpleNamespace(GasPassDetector=_boom)
        m = mon.Monitor(_cfg(self.tmp.name, storm_alert=True), broken)
        res = m.run_once(out=self.out)
        self.assertEqual(res["exit_code"], 3)
        alert_types = _types(_alerts(self.tmp.name))
        self.assertIn("MONITOR_STATE_CORRUPT", alert_types)
        self.assertIn("MONITOR_ERROR", alert_types)


# ---------------------------------------------------------------------------
# CLI: real subprocess over a real local HTTP server
# ---------------------------------------------------------------------------
def _envelope(result):
    return {"jsonrpc": "2.0", "id": 1, "result": result}


def _serve(responder):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            length = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(length).decode())
            payload = responder(body.get("method"), body.get("params", []))
            raw = json.dumps(payload).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def _chain_responder(chain):
    def responder(method, params):
        try:
            return _envelope(chain(method, params))
        except Exception as exc:  # noqa: BLE001
            return {"jsonrpc": "2.0", "id": 1,
                    "error": {"code": -32603, "message": str(exc)}}
    return responder


class TestCli(_Base):
    def _run_cli(self, chain, extra=(), json_mode=False):
        server = _serve(_chain_responder(chain))
        self.addCleanup(lambda: (server.shutdown(), server.server_close()))
        cmd = [sys.executable, MONITOR_PY, "--once",
               "--rpc-url", f"http://127.0.0.1:{server.server_address[1]}",
               "--paymaster", PAYMASTER, "--chain-id", "31337",
               "--state-dir", self.tmp.name, *extra]
        if json_mode:
            cmd.append("--json")
        return subprocess.run(cmd, capture_output=True, text=True, timeout=60)

    def test_cli_clean_exit_0(self):
        proc = self._run_cli(FakeChain())
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("verdict=HEALTHY", proc.stdout)

    def test_cli_storm_exit_4_and_alert_log(self):
        chain = FakeChain()
        chain.logs = episode_logs(5)
        proc = self._run_cli(chain, extra=["--storm-alert"])
        self.assertEqual(proc.returncode, 4, proc.stdout + proc.stderr)
        alerts = _alerts(self.tmp.name)
        self.assertIn("FALLBACK_STORM", _types(alerts))
        self.assertIn("STORM_STARTED", _types(alerts))
        self.assertIn("[MONITOR] FALLBACK_STORM", proc.stdout)

    def test_cli_storm_off_exit_0(self):
        chain = FakeChain()
        chain.logs = episode_logs(5)
        proc = self._run_cli(chain, extra=["--no-storm-alert"])
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertEqual(_alerts(self.tmp.name), [])

    def test_cli_rpc_down_exit_3(self):
        # No server at all: connection refused -> the detector fails
        # closed to UNKNOWN (it catches the RpcError itself), so the
        # service emits MONITOR_UNKNOWN, exit 3 — never healthy.
        cmd = [sys.executable, MONITOR_PY, "--once",
               "--rpc-url", "http://127.0.0.1:9",
               "--paymaster", PAYMASTER, "--chain-id", "31337",
               "--state-dir", self.tmp.name]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        self.assertEqual(proc.returncode, 3, proc.stdout + proc.stderr)
        self.assertIn("MONITOR_UNKNOWN", _types(_alerts(self.tmp.name)))

    def test_cli_missing_paymaster_exit_1(self):
        cmd = [sys.executable, MONITOR_PY, "--once",
               "--rpc-url", "http://127.0.0.1:9",
               "--state-dir", self.tmp.name]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        self.assertEqual(proc.returncode, 1)
        self.assertIn("usage error", proc.stderr)

    def test_cli_json_mode_prints_report(self):
        chain = FakeChain()
        chain.logs = episode_logs(5)
        proc = self._run_cli(chain, extra=["--storm-alert"], json_mode=True)
        self.assertEqual(proc.returncode, 4, proc.stdout + proc.stderr)
        # The report JSON is the last block; human lines precede it (one
        # of them prints the window dict with Python str(), so find the
        # report by its opening '{\n', not by the first '{').
        report = json.loads(proc.stdout[proc.stdout.index("{\n"):])
        self.assertEqual(report["storm"]["count"], 10)

    def test_cli_report_out_writes_file(self):
        chain = FakeChain()
        report_path = os.path.join(self.tmp.name, "report.json")
        proc = self._run_cli(chain, extra=["--report-out", report_path])
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        with open(report_path) as fh:
            report = json.load(fh)
        self.assertEqual(report["verdict"], "HEALTHY")


class TestDaemon(_Base):
    def test_daemon_polls_and_stops(self):
        chain = FakeChain()
        server = _serve(_chain_responder(chain))
        self.addCleanup(lambda: (server.shutdown(), server.server_close()))
        proc = subprocess.Popen(
            [sys.executable, MONITOR_PY, "--daemon",
             "--rpc-url", f"http://127.0.0.1:{server.server_address[1]}",
             "--paymaster", PAYMASTER, "--chain-id", "31337",
             "--poll-seconds", "1",
             "--state-dir", self.tmp.name],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        try:
            time.sleep(3.5)
        finally:
            proc.terminate()
            try:
                out, _ = proc.communicate(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                out, _ = proc.communicate()
        self.assertIn("daemon started", out)
        self.assertIn("daemon stopped", out)
        self.assertEqual(proc.returncode, 0)
        # At least two runs happened in ~3.5 s at a 1 s interval.
        runs = out.count("run verdict=HEALTHY")
        self.assertGreaterEqual(runs, 2, out)
        self.assertEqual(_state(self.tmp.name)["last_exit"], 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
