#!/usr/bin/env python3
"""F2 fallback-storm alert tests (Phase 8.5.26, Sergeant 2).

F2 (8.5.25, empirically confirmed): a fallback storm exited 0 — exit-code
alerting missed it entirely. The 8.5.26 mechanism (gaspass_detector.py):
  * counts fallback SIGNALS in the scan window — one named fallback event
    (StreamPaused / StreamStipendExhaustion / StreamDebitUnverified
    FallbackToBase) OR one base-only SpendSettled (streamPortion == 0);
  * behind the --storm-alert flag (OFF by default: 8.5.25 behaviour);
  * threshold --storm-max-events (default 10 signals, min 1, tunable
    without code changes); storm iff signals >= threshold;
  * when enabled and reached: exit 4 + a machine-readable alert object
    (report["storm"]["alert"]; in --json mode inside the report on stdout,
    in human mode as a single-line JSON object on stderr);
  * precedence: BRICKED/HALTED (2) beats STORM (4) — a storm never masks
    a funding verdict; the storm is still recorded in the report.

Measured frequencies (fake transport AND real anvil — see
PHASE_8_5_26_S2_F2_REPORT.md §1): honest traffic = 0 signals, one
fallback episode = 2 signals (1 named + 1 zero-stream SpendSettled),
5 episodes = 10 signals, 25 episodes = 50 signals. Default 10 therefore
fires at ~5 episodes per window and stays silent for 1-4 episodes.

These tests prove the mechanism. Invariants asserted throughout:
  1. With alerting OFF (the default), behaviour is exactly 8.5.25:
     storm-level counts still exit 0 / report HEALTHY; only the additive
     storm observability object appears in the report.
  2. The storm NEVER changes the funding verdict (HEALTHY stays HEALTHY,
     HALTED stays HALTED); it only adds attention + exit 4.
  3. Threshold boundaries are exact: threshold-1 silent, threshold fires,
     threshold+1 fires.
  4. Recovery: a later run below threshold reports detected=False.
  5. Malformed logs never count toward a storm.
  6. A bad threshold is a usage error (exit 1), never a silent default.

Run:  python3 tests/test_f2_storm.py -v        (from the worktree root)
  or: python3 -m unittest discover -s tests -v
"""

import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import unittest
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))

from test_detector import (  # noqa: E402
    FakeChain, make_detector, fallback_log, spend_settled_log, PAYMASTER,
    ETHER, DELTA, HALT,
)
from detector.gaspass_detector import (  # noqa: E402
    DEFAULT_STORM_MAX_EVENTS, EXIT_STORM, GasPassDetector, RpcError,
    MalformedResponse,
)

FALLBACK_NAMES = (
    "StreamPausedFallbackToBase",
    "StreamStipendExhaustionFallbackToBase",
    "StreamDebitUnverifiedFallbackToBase",
)


def episode_logs(n, start=0):
    """n fallback episodes: each 1 named event (rotating type) + 1
    base-only SpendSettled — the measured shape of a real episode."""
    logs = []
    for i in range(n):
        logs.append(fallback_log(FALLBACK_NAMES[(start + i) % 3],
                                 stream_id="0x" + f"{(start + i) % 256:02x}" * 32))
        logs.append(spend_settled_log(stream_portion=0))
    return logs


def named_only_logs(n, start=0):
    return [fallback_log(FALLBACK_NAMES[(start + i) % 3],
                         stream_id="0x" + f"{(start + i) % 256:02x}" * 32)
            for i in range(n)]


def zero_stream_only_logs(n):
    return [spend_settled_log(stream_portion=0) for _ in range(n)]


def storm_of(report):
    return report["storm"]


# ---------------------------------------------------------------------------
# Unit: threshold boundaries, defaults, recovery, counting rules
# ---------------------------------------------------------------------------
class TestStormBoundaries(unittest.TestCase):
    def test_default_threshold_is_10(self):
        self.assertEqual(DEFAULT_STORM_MAX_EVENTS, 10)

    def test_below_threshold_silent(self):
        # 4 episodes = 8 signals = threshold - 2: no storm.
        chain = FakeChain()
        chain.logs = episode_logs(4)
        report = make_detector(chain, storm_alert=True).run()
        st = storm_of(report)
        self.assertEqual(st["count"], 8)
        self.assertFalse(st["detected"])
        self.assertIsNone(st["alert"])
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertTrue(report["attention"])  # fallbacks still flag attention

    def test_threshold_minus_one_silent(self):
        # 9 signals: exactly threshold - 1.
        chain = FakeChain()
        chain.logs = episode_logs(4) + [fallback_log("StreamPausedFallbackToBase")]
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(storm_of(report)["count"], 9)
        self.assertFalse(storm_of(report)["detected"])

    def test_exactly_at_threshold_fires(self):
        # 5 episodes = 10 signals = threshold exactly.
        chain = FakeChain()
        chain.logs = episode_logs(5)
        report = make_detector(chain, storm_alert=True).run()
        st = storm_of(report)
        self.assertEqual(st["count"], 10)
        self.assertTrue(st["detected"])
        self.assertEqual(st["alert"]["type"], "FALLBACK_STORM")
        self.assertEqual(st["alert"]["count"], 10)
        self.assertEqual(st["alert"]["threshold"], 10)
        self.assertEqual(report["verdict"], "HEALTHY")  # verdict unchanged

    def test_threshold_plus_one_fires(self):
        chain = FakeChain()
        chain.logs = episode_logs(5) + [fallback_log("StreamDebitUnverifiedFallbackToBase")]
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(storm_of(report)["count"], 11)
        self.assertTrue(storm_of(report)["detected"])

    def test_burst_25_episodes_fires(self):
        # The measured burst: 50 signals.
        chain = FakeChain()
        chain.logs = episode_logs(25)
        report = make_detector(chain, storm_alert=True).run()
        st = storm_of(report)
        self.assertEqual(st["count"], 50)
        self.assertTrue(st["detected"])
        self.assertEqual(st["breakdown"]["StreamPausedFallbackToBase"], 9)
        self.assertEqual(st["breakdown"]["StreamStipendExhaustionFallbackToBase"], 8)
        self.assertEqual(st["breakdown"]["StreamDebitUnverifiedFallbackToBase"], 8)
        self.assertEqual(st["breakdown"]["spendSettledZeroStream"], 25)


class TestStormConfig(unittest.TestCase):
    def test_alerting_off_is_8_5_25_behaviour(self):
        # Explicit opt-out (storm_alert=False): a 50-signal storm still
        # reports HEALTHY and enabled=False / detected=False. (Since
        # Candidate B the DEFAULT is alerting ON — F2 fix; see
        # test_detector_candidate_b.py.)
        chain = FakeChain()
        chain.logs = episode_logs(25)
        report = make_detector(chain, storm_alert=False).run()
        st = storm_of(report)
        self.assertFalse(st["enabled"])
        self.assertEqual(st["count"], 50)  # observability, not alerting
        self.assertFalse(st["detected"])
        self.assertIsNone(st["alert"])
        self.assertEqual(report["verdict"], "HEALTHY")

    def test_custom_threshold(self):
        chain = FakeChain()
        chain.logs = episode_logs(1)  # 2 signals
        report = make_detector(chain, storm_alert=True, storm_max_events=3).run()
        self.assertFalse(storm_of(report)["detected"])
        report = make_detector(chain, storm_alert=True, storm_max_events=2).run()
        self.assertTrue(storm_of(report)["detected"])
        self.assertEqual(storm_of(report)["threshold"], 2)

    def test_threshold_one_fires_on_single_signal(self):
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase")]
        report = make_detector(chain, storm_alert=True, storm_max_events=1).run()
        self.assertTrue(storm_of(report)["detected"])

    def test_threshold_zero_rejected(self):
        with self.assertRaises(ValueError):
            make_detector(FakeChain(), storm_alert=True, storm_max_events=0)

    def test_negative_threshold_rejected(self):
        with self.assertRaises(ValueError):
            make_detector(FakeChain(), storm_alert=True, storm_max_events=-5)

    def test_non_int_threshold_rejected(self):
        for bad in ("10", 10.0, True, None):
            with self.assertRaises(ValueError, msg=f"{bad!r}"):
                make_detector(FakeChain(), storm_alert=True, storm_max_events=bad)

    def test_zero_stream_only_counts(self):
        # 10 base-only SpendSettled, no named events: still a storm.
        chain = FakeChain()
        chain.logs = zero_stream_only_logs(10)
        report = make_detector(chain, storm_alert=True).run()
        st = storm_of(report)
        self.assertEqual(st["count"], 10)
        self.assertTrue(st["detected"])
        self.assertEqual(st["breakdown"]["spendSettledZeroStream"], 10)

    def test_named_only_counts(self):
        # 10 named events, no SpendSettled: still a storm.
        chain = FakeChain()
        chain.logs = named_only_logs(10)
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(storm_of(report)["count"], 10)
        self.assertTrue(storm_of(report)["detected"])

    def test_healthy_spend_settled_never_counts(self):
        # 30 healthy SpendSettled (streamPortion > 0): 0 signals.
        chain = FakeChain()
        chain.logs = [spend_settled_log(stream_portion=10 ** 15) for _ in range(30)]
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(storm_of(report)["count"], 0)
        self.assertFalse(storm_of(report)["detected"])
        self.assertFalse(report["attention"])


class TestStormRecoveryAndIsolation(unittest.TestCase):
    def test_recovery_storm_subsides_alert_clears(self):
        # Same detector, storm first, then the logs subside: the second
        # run reports detected=False and count 0. The detector is
        # stateless; recovery IS a later below-threshold run.
        chain = FakeChain()
        chain.logs = episode_logs(25)
        detector = make_detector(chain, storm_alert=True)
        self.assertTrue(storm_of(detector.run())["detected"])
        chain.logs = []
        report = detector.run()
        st = storm_of(report)
        self.assertFalse(st["detected"])
        self.assertEqual(st["count"], 0)
        self.assertIsNone(st["alert"])
        self.assertEqual(report["verdict"], "HEALTHY")

    def test_malformed_logs_never_count(self):
        # 10 malformed logs + 0 good ones: count 0, no storm. A
        # garbage RPC must not be able to manufacture a storm.
        chain = FakeChain()
        bad = fallback_log("StreamPausedFallbackToBase")
        bad["data"] = "0x1234"  # 2 bytes, not 32
        chain.logs = [dict(bad) for _ in range(10)]
        report = make_detector(chain, storm_alert=True).run()
        st = storm_of(report)
        self.assertEqual(st["count"], 0)
        self.assertFalse(st["detected"])
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 10)
        self.assertTrue(report["attention"])

    def test_malformed_logs_do_not_pad_a_real_count(self):
        # 9 real signals + 10 malformed = 9, still below threshold 10.
        chain = FakeChain()
        bad = fallback_log("StreamPausedFallbackToBase")
        bad["data"] = "0x1234"
        chain.logs = episode_logs(4) + [fallback_log("StreamPausedFallbackToBase")] \
            + [dict(bad) for _ in range(10)]
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(storm_of(report)["count"], 9)
        self.assertFalse(storm_of(report)["detected"])

    def test_storm_never_changes_funding_verdict(self):
        # HALTED + storm: verdict stays HALTED_SHORTFALL, storm recorded.
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15)
        chain.logs = episode_logs(25)
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertTrue(storm_of(report)["detected"])
        self.assertTrue(report["recovery"]["plans"]["low"]["verified"])

    def test_storm_object_present_on_unknown_run(self):
        # Scan never runs (chain mismatch): storm object present with
        # count None / detected False, never a crash, never a storm.
        chain = FakeChain(chain_id=1)
        report = make_detector(chain, storm_alert=True).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        st = storm_of(report)
        self.assertTrue(st["enabled"])
        self.assertIsNone(st["count"])
        self.assertIsNone(st["window"])
        self.assertFalse(st["detected"])
        self.assertIsNone(st["alert"])

    def test_alert_object_shape(self):
        chain = FakeChain()
        chain.logs = episode_logs(5)
        report = make_detector(chain, storm_alert=True).run()
        alert = storm_of(report)["alert"]
        self.assertEqual(set(alert.keys()), {
            "type", "severity", "count", "threshold", "window",
            "breakdown", "message", "recommendation",
        })
        self.assertEqual(alert["type"], "FALLBACK_STORM")
        self.assertEqual(alert["severity"], "warning")
        self.assertEqual(alert["window"], {"fromBlock": 0, "toBlock": 100})
        self.assertEqual(alert["breakdown"]["spendSettledZeroStream"], 5)


# ---------------------------------------------------------------------------
# CLI over a real local HTTP server: exit codes + alert channel
# ---------------------------------------------------------------------------
def _envelope(result):
    return {"jsonrpc": "2.0", "id": 1, "result": result}


def _serve(responder):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            length = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(length).decode())
            payload = responder(body.get("method"), body.get("params", []))
            if isinstance(payload, str):  # raw body (not used here)
                raw = payload.encode()
            else:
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
        except (RpcError, MalformedResponse) as exc:
            return {"jsonrpc": "2.0", "id": 1,
                    "error": {"code": -32603, "message": str(exc)}}
    return responder


class TestStormCli(unittest.TestCase):
    def _run_cli(self, chain, extra=(), json_mode=True):
        server = _serve(_chain_responder(chain))
        self.addCleanup(lambda: (server.shutdown(), server.server_close()))
        cmd = [sys.executable, os.path.join(ROOT, "detector", "gaspass_detector.py"),
               "--rpc-url", f"http://127.0.0.1:{server.server_address[1]}",
               "--paymaster", PAYMASTER, "--chain-id", "31337", *extra]
        if json_mode:
            cmd.append("--json")
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        return proc

    def test_cli_storm_exit_4_json(self):
        chain = FakeChain()
        chain.logs = episode_logs(25)
        proc = self._run_cli(chain, extra=["--storm-alert"])
        self.assertEqual(proc.returncode, EXIT_STORM, proc.stdout)
        report = json.loads(proc.stdout)
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertTrue(report["storm"]["detected"])
        self.assertEqual(report["storm"]["alert"]["type"], "FALLBACK_STORM")
        self.assertEqual(report["storm"]["count"], 50)

    def test_cli_storm_off_exit_0_backward_compatible(self):
        # Same 50-signal storm with explicit --no-storm-alert: exit 0 —
        # the 8.5.25 behaviour, now opt-out only (Candidate B F2 fix).
        chain = FakeChain()
        chain.logs = episode_logs(25)
        proc = self._run_cli(chain, extra=["--no-storm-alert"])
        self.assertEqual(proc.returncode, 0, proc.stdout)
        report = json.loads(proc.stdout)
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertFalse(report["storm"]["enabled"])
        self.assertFalse(report["storm"]["detected"])
        self.assertEqual(report["storm"]["count"], 50)

    def test_cli_threshold_boundary_via_flag(self):
        chain = FakeChain()
        chain.logs = episode_logs(25)  # 50 signals
        proc = self._run_cli(chain, extra=["--storm-alert", "--storm-max-events", "50"])
        self.assertEqual(proc.returncode, 4, proc.stdout)
        proc = self._run_cli(chain, extra=["--storm-alert", "--storm-max-events", "51"])
        self.assertEqual(proc.returncode, 0, proc.stdout)

    def test_cli_human_mode_stderr_json_alert(self):
        # Human mode: the machine-readable alert is a single-line JSON
        # object on stderr; stdout stays human-readable.
        chain = FakeChain()
        chain.logs = episode_logs(5)
        proc = self._run_cli(chain, extra=["--storm-alert"], json_mode=False)
        self.assertEqual(proc.returncode, 4, proc.stdout)
        self.assertIn("[DETECTOR] STORM ALERT", proc.stdout)
        self.assertIn("[DETECTOR] storm: count=10 threshold=10", proc.stdout)
        alert = json.loads(proc.stderr.strip().splitlines()[-1])
        self.assertEqual(alert["type"], "FALLBACK_STORM")
        self.assertEqual(alert["count"], 10)
        self.assertEqual(alert["threshold"], 10)

    def test_cli_human_mode_no_stderr_alert_when_silent(self):
        chain = FakeChain()
        chain.logs = episode_logs(1)
        proc = self._run_cli(chain, extra=["--storm-alert"], json_mode=False)
        self.assertEqual(proc.returncode, 0, proc.stdout)
        self.assertEqual(proc.stderr.strip(), "")

    def test_cli_halted_beats_storm_exit_2(self):
        # Precedence: HALTED (2) beats STORM (4); the storm is still in
        # the report for the operator.
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15)
        chain.logs = episode_logs(25)
        proc = self._run_cli(chain, extra=["--storm-alert"])
        self.assertEqual(proc.returncode, 2, proc.stdout)
        report = json.loads(proc.stdout)
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertTrue(report["storm"]["detected"])

    def test_cli_bricked_beats_storm_exit_2(self):
        # Precedence, BRICKED half (8.5.65 S3 hardening): the module
        # docstring claims "BRICKED/HALTED (2) beats STORM (4)", but only
        # the HALTED half was tested. BRICKED_SURPLUS + a 25-episode storm
        # (50 signals, 5x the default threshold) with --storm-alert must
        # still exit 2, with the storm recorded in the report — a storm
        # never masks a funding verdict.
        chain = FakeChain(expected=ETHER, live=ETHER + DELTA + 1)
        chain.logs = episode_logs(25)
        proc = self._run_cli(chain, extra=["--storm-alert"])
        self.assertEqual(proc.returncode, 2, proc.stdout)
        report = json.loads(proc.stdout)
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")
        self.assertTrue(report["storm"]["detected"])
        self.assertEqual(report["storm"]["count"], 50)

    def test_cli_invalid_threshold_exit_1(self):
        chain = FakeChain()
        proc = self._run_cli(chain, extra=["--storm-alert", "--storm-max-events", "0"])
        self.assertEqual(proc.returncode, 1)
        self.assertIn("usage error", proc.stderr)
        self.assertIn("storm_max_events", proc.stderr)

    def test_cli_below_threshold_exit_0_with_flag(self):
        chain = FakeChain()
        chain.logs = episode_logs(4)  # 8 signals < 10
        proc = self._run_cli(chain, extra=["--storm-alert"])
        self.assertEqual(proc.returncode, 0, proc.stdout)
        report = json.loads(proc.stdout)
        self.assertFalse(report["storm"]["detected"])


# ---------------------------------------------------------------------------
# Integration: real anvil + real MockPaymaster + real CLI
# ---------------------------------------------------------------------------
def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


ANVIL_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"


class TestStormAnvilIntegration(unittest.TestCase):
    port = None
    anvil = None
    addresses = {}

    @classmethod
    def setUpClass(cls):
        foundry_bin = os.path.expanduser("~/.foundry/bin")
        if os.path.isdir(foundry_bin):
            os.environ["PATH"] = foundry_bin + ":" + os.environ["PATH"]
        for tool in ("anvil", "forge", "cast"):
            if shutil.which(tool) is None:
                raise unittest.SkipTest(f"{tool} not available")
        cls.port = _free_port()
        cls.rpc = f"http://127.0.0.1:{cls.port}"
        env = dict(os.environ, PATH=os.path.expanduser("~/.foundry/bin")
                   + ":" + os.environ["PATH"])
        cls.anvil = subprocess.Popen(
            ["anvil", "--port", str(cls.port), "--chain-id", "31337"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env,
        )
        try:
            cls._wait_for_rpc()
            cls._deploy_mocks()
        except Exception:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        if cls.anvil is not None:
            cls.anvil.send_signal(signal.SIGTERM)
            try:
                cls.anvil.wait(timeout=10)
            except subprocess.TimeoutExpired:
                cls.anvil.kill()

    @classmethod
    def _wait_for_rpc(cls, timeout=30):
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                req = urllib.request.Request(
                    cls.rpc,
                    data=b'{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}',
                    headers={"Content-Type": "application/json"},
                )
                with urllib.request.urlopen(req, timeout=2) as resp:
                    if json.loads(resp.read())["result"] == "0x7a69":
                        return
            except Exception:
                time.sleep(0.3)
        raise RuntimeError("anvil did not come up")

    @classmethod
    def _deploy_mocks(cls):
        for sub in ("broadcast", "cache"):
            stale = os.path.join(ROOT, sub, "DeployDetectorMocks.s.sol")
            if os.path.isdir(stale):
                shutil.rmtree(stale)
        env = dict(os.environ, PATH=os.path.expanduser("~/.foundry/bin")
                   + ":" + os.environ["PATH"])
        proc = subprocess.run(
            ["forge", "script", "scripts/DeployDetectorMocks.s.sol",
             "--rpc-url", cls.rpc, "--broadcast",
             "--private-key", ANVIL_KEY],
            cwd=ROOT, env=env, capture_output=True, text=True, timeout=180,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"deploy failed:\n{proc.stdout}\n{proc.stderr}")
        current = None
        for line in proc.stdout.splitlines():
            line = line.strip()
            if line.startswith("[MOCK]"):
                current = line[len("[MOCK] "):].rstrip(":")
            elif current and line.startswith("0x") and len(line) == 42:
                cls.addresses[current] = line.lower()
                current = None
        assert "paymaster" in cls.addresses, "missing paymaster in deploy output"

    def _cast(self, *args):
        env = dict(os.environ, PATH=os.path.expanduser("~/.foundry/bin")
                   + ":" + os.environ["PATH"])
        proc = subprocess.run(["cast", *args], env=env, capture_output=True,
                              text=True, timeout=60)
        if proc.returncode != 0:
            raise RuntimeError(f"cast {' '.join(args)} failed:\n{proc.stdout}\n{proc.stderr}")
        return proc.stdout.strip()

    def _block(self):
        req = urllib.request.Request(
            self.rpc,
            data=b'{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}',
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            return int(json.loads(resp.read())["result"], 16)

    def _emit(self, fn, *args):
        self._cast("send", self.addresses["paymaster"], fn, *args,
                   "--rpc-url", self.rpc, "--private-key", ANVIL_KEY)

    def _run_detector(self, paymaster, extra=()):
        proc = subprocess.run(
            [sys.executable, os.path.join(ROOT, "detector", "gaspass_detector.py"),
             "--rpc-url", self.rpc, "--paymaster", paymaster,
             "--chain-id", "31337", "--json", *extra],
            capture_output=True, text=True, timeout=60,
        )
        return proc.returncode, json.loads(proc.stdout)

    def test_burst_exit_4_with_flag_and_exit_0_without(self):
        # Healthy ledger; emit a 5-episode burst (10 signals, the
        # threshold) in its own block range, then run the real CLI over
        # exactly that range. With --storm-alert: exit 4. Without it:
        # exit 0 — the 8.5.25 behaviour, reproduced on a real chain.
        self._cast("send", self.addresses["paymaster"],
                   "setLedger(int256,uint256)", str(ETHER), str(ETHER),
                   "--rpc-url", self.rpc, "--private-key", ANVIL_KEY)
        policy, user, uo = "0x" + "00" * 30 + "0b0b", "0x" + "dd" * 20, "0x" + "aa" * 32
        fns = ["emitPausedFallback(bytes32,uint256)",
               "emitExhaustionFallback(bytes32,uint256)",
               "emitUnverifiedFallback(bytes32,uint256)"]
        frm = self._block() + 1
        for i in range(5):
            self._emit(fns[i % 3], "0x" + f"{i:02x}" * 32, str(10 ** 15))
            self._emit(
                "emitSpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)",
                policy, user, uo, "1", str(2 * 10 ** 15), "0",
                str(2 * 10 ** 15), "0")
        to = self._block()
        window = ["--from-block", str(frm), "--to-block", str(to)]

        code, report = self._run_detector(
            self.addresses["paymaster"], extra=["--storm-alert", *window])
        self.assertEqual(code, 4, report)
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["storm"]["count"], 10)
        self.assertTrue(report["storm"]["detected"])
        self.assertEqual(report["storm"]["alert"]["type"], "FALLBACK_STORM")

        code, report = self._run_detector(
            self.addresses["paymaster"],
            extra=["--no-storm-alert", *window])
        self.assertEqual(code, 0, report)
        self.assertFalse(report["storm"]["detected"])

    def test_recovery_on_chain_window_after_burst_is_clear(self):
        # A window AFTER the burst contains no fallback events: the same
        # CLI with --storm-alert exits 0 and reports detected=False.
        # (The burst from the previous test sits in earlier blocks.)
        frm = self._block() + 1
        # One healthy SpendSettled so the window is non-empty.
        policy, user, uo = "0x" + "0b" * 32, "0x" + "dd" * 20, "0x" + "aa" * 32
        self._emit(
            "emitSpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)",
            policy, user, uo, "1", str(2 * 10 ** 15), str(10 ** 15),
            str(10 ** 15), "0")
        to = self._block()
        code, report = self._run_detector(
            self.addresses["paymaster"],
            extra=["--storm-alert", "--from-block", str(frm),
                   "--to-block", str(to)])
        self.assertEqual(code, 0, report)
        self.assertEqual(report["storm"]["count"], 0)
        self.assertFalse(report["storm"]["detected"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
