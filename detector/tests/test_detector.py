#!/usr/bin/env python3
"""Tests for the GasPass detector (Phase 8.5.25, Sergeant 1).

Two layers:
  * Unit tests — a FakeChain transport answers JSON-RPC calls from canned
    state, so every failure mode is deterministic: classification
    boundaries (+-1 wei), dual-path recovery agreement, stale/inconsistent
    state, wrong address, malformed responses, RPC errors, chain mismatch,
    event decoding, and the keccak vectors (cross-checked against cast).
  * Integration tests — a real anvil node + the real MockPaymaster
    (deployed by scripts/DeployDetectorMocks.s.sol) + the real detector
    CLI subprocess. Skipped automatically when anvil/forge/cast are
    unavailable. Local only; anvil's well-known default test key is used
    for the mock state changes (no real funds, no network).

Run:  python3 tests/test_detector.py -v        (from the worktree root)
  or: python3 -m unittest discover -s tests -v
"""

import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))

from detector.gaspass_detector import (  # noqa: E402
    EVENT_TOPICS,
    GasPassDetector,
    SELECTORS,
    _decode_address,
    _decode_bool,
    _decode_int,
    _decode_uint,
)
from keccak import keccak_256  # noqa: E402

ETHER = 10 ** 18
DELTA = 10 ** 15            # 0.001 ether
HALT = 60 * 10 ** 15        # 0.06 ether
EPSILON = 10 ** 15          # 0.001 ether
MARGIN = 5 * 10 ** 14       # 0.0005 ether

PAYMASTER = "0x" + "aa" * 20
ENTRYPOINT = "0x" + "bb" * 20
DEFENDER = "0x" + "cc" * 20
STREAM_CTRL = "0x" + "11" * 20
REGISTRY = "0x" + "22" * 20
POLICY_ID = "0x" + "0b" * 31 + "0b"  # 32 bytes, last byte 0x0b


def u256(n: int) -> str:
    return "0x" + n.to_bytes(32, "big").hex()


def i256(n: int) -> str:
    return "0x" + (n & (2 ** 256 - 1)).to_bytes(32, "big").hex()


def addr(a: str) -> str:
    return "0x" + "00" * 12 + a[2:]


def b32(v: str) -> str:
    return v.lower()


def boolean(b: bool) -> str:
    return "0x" + ("01" if b else "00").rjust(64, "0")


# ---------------------------------------------------------------------------
# Fake chain
# ---------------------------------------------------------------------------
class FakeChain:
    """Answers the detector's RPC calls from in-memory state."""

    def __init__(self, expected=ETHER, live=ETHER, short_override=None,
                 paused=False, defender_window=120, chain_id=31337,
                 block_number=100, block_timestamp=None, move_on_latest=None,
                 rpc_error_on=None, malformed_on=None, code_empty_for=()):
        self.expected = expected
        self.live = live
        self.short_override = short_override
        self.paused = paused
        self.defender_window = defender_window
        self.chain_id = chain_id
        self.block_number = block_number
        self.block_timestamp = block_timestamp or int(time.time())
        self.move_on_latest = move_on_latest  # (expected, live) applied on "latest" reads
        self.rpc_error_on = rpc_error_on or set()
        self.malformed_on = malformed_on or set()
        self.code_empty_for = set(code_empty_for)
        self.logs = []
        self.calls = []

    def _short(self):
        if self.short_override is not None:
            return self.short_override
        return self.expected - self.live

    def __call__(self, method, params):
        self.calls.append((method, params))
        if method in self.rpc_error_on:
            from detector.gaspass_detector import RpcError
            raise RpcError(f"fake RPC error on {method}")
        if method == "eth_chainId":
            return hex(self.chain_id)
        if method == "eth_blockNumber":
            return hex(self.block_number)
        if method == "eth_getBlockByNumber":
            return {"timestamp": hex(self.block_timestamp), "number": hex(self.block_number)}
        if method == "eth_getCode":
            address = params[0].lower()
            if address in self.code_empty_for:
                return "0x"
            return "0x60006000"
        if method == "eth_getLogs":
            return list(self.logs)
        if method == "eth_call":
            to = params[0]["to"].lower()
            data = params[0]["data"]
            tag = params[1]
            sel = data[:10]
            if sel in self.malformed_on:
                return "0xdeadbeef"  # 4 bytes, not 32
            # State moves when the detector re-reads at "latest".
            expected, live = self.expected, self.live
            if tag == "latest" and self.move_on_latest is not None:
                expected, live = self.move_on_latest
            short = self.short_override if self.short_override is not None else expected - live
            if to == DEFENDER and sel == SELECTORS["spendRateWindow"]:
                if self.defender_window is None:
                    from detector.gaspass_detector import RpcError
                    raise RpcError("fake defender revert")
                return u256(self.defender_window)
            if to != PAYMASTER:
                from detector.gaspass_detector import RpcError
                raise RpcError(f"fake: no contract at {to}")
            mapping = {
                SELECTORS["expectedDeposit"]: i256(expected),
                SELECTORS["getDeposit"]: u256(live),
                SELECTORS["shortObserved"]: i256(short),
                SELECTORS["FUNDING_DELTA"]: u256(DELTA),
                SELECTORS["FUNDING_HALT_BOUND"]: u256(HALT),
                SELECTORS["boundPolicyId"]: b32(POLICY_ID),
                SELECTORS["paused"]: boolean(self.paused),
                SELECTORS["entryPoint"]: addr(ENTRYPOINT),
                SELECTORS["defender"]: addr(DEFENDER),
                SELECTORS["streamController"]: addr(STREAM_CTRL),
                SELECTORS["registry"]: addr(REGISTRY),
            }
            if sel not in mapping:
                from detector.gaspass_detector import RpcError
                raise RpcError(f"fake: unknown selector {sel}")
            return mapping[sel]
        raise AssertionError(f"fake chain: unexpected method {method}")


def make_detector(chain, **kwargs):
    return GasPassDetector(
        rpc_url="http://fake:8545",
        paymaster=PAYMASTER,
        chain_id=31337,
        transport=chain,
        now_fn=lambda: chain.block_timestamp + 5,  # block is 5s old: fresh
        **kwargs,
    )


def spend_settled_log(stream_portion, base_portion=10 ** 15, policy_id=None):
    data = b"".join([
        (1).to_bytes(32, "big"),            # mode
        (2 * 10 ** 15).to_bytes(32, "big"),  # actualGasCost
        stream_portion.to_bytes(32, "big"),
        base_portion.to_bytes(32, "big"),
        (0).to_bytes(32, "big"),            # postOpGasReserveCost
    ])
    return {
        "topics": [
            EVENT_TOPICS["SpendSettled"],
            policy_id or POLICY_ID,
            "0x" + "00" * 12 + "dd" * 20,
            "0x" + "aa" * 32,
        ],
        "data": "0x" + data.hex(),
        "blockNumber": "0x64",
        "transactionHash": "0x" + "ff" * 32,
    }


def fallback_log(name, stream_id="0x" + "01" * 32, amount=10 ** 15):
    return {
        "topics": [EVENT_TOPICS[name], stream_id],
        "data": "0x" + amount.to_bytes(32, "big").hex(),
        "blockNumber": "0x64",
        "transactionHash": "0x" + "ee" * 32,
    }


# ---------------------------------------------------------------------------
# Keccak vectors
# ---------------------------------------------------------------------------
class TestKeccak(unittest.TestCase):
    def test_empty_string_vector(self):
        self.assertEqual(
            keccak_256(b"").hex(),
            "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470",
        )

    def test_hello_vector(self):
        # Well-known keccak256("hello") — NOT sha3-256 (different padding).
        # Cross-checked against `cast keccak 0x68656c6c6f` (cast 1.10.1).
        self.assertEqual(
            keccak_256(b"hello").hex(),
            "1c8aff950685c2ed4bc3174f3472287b56d9517b9c948127319a09a7a36deac8",
        )

    def test_event_topics_match_cast(self):
        # cast 1.10.1 outputs recorded in gaspass_detector.EXPECTED_TOPICS.
        from detector.gaspass_detector import EXPECTED_TOPICS, EVENT_SIGNATURES
        for name, sig in EVENT_SIGNATURES.items():
            self.assertEqual("0x" + keccak_256(sig.encode()).hex(), EXPECTED_TOPICS[name])


# ---------------------------------------------------------------------------
# Strict decoding
# ---------------------------------------------------------------------------
class TestDecoding(unittest.TestCase):
    def test_uint_wrong_length_rejected(self):
        with self.assertRaises(Exception):
            _decode_uint(bytes.fromhex("deadbeef"), "test")

    def test_bool_rejects_garbage(self):
        with self.assertRaises(Exception):
            _decode_bool(bytes.fromhex("00" * 31 + "02"), "test")

    def test_address_rejects_nonzero_padding(self):
        with self.assertRaises(Exception):
            _decode_address(bytes.fromhex("01" + "00" * 11 + "aa" * 20), "test")

    def test_int_roundtrip_negative(self):
        self.assertEqual(_decode_int(bytes.fromhex(i256(-12345)[2:]), "test"), -12345)


# ---------------------------------------------------------------------------
# Classification + recovery (unit, fake transport)
# ---------------------------------------------------------------------------
class TestClassification(unittest.TestCase):
    def test_healthy_zero_gap(self):
        report = make_detector(FakeChain()).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["status"], "HEALTHY")

    def test_healthy_at_both_edges(self):
        # SHORT == -delta and SHORT == H_halt are healthy (inclusive).
        for expected, live in ((ETHER, ETHER + DELTA), (ETHER, ETHER - HALT)):
            report = make_detector(FakeChain(expected=expected, live=live)).run()
            self.assertEqual(report["verdict"], "HEALTHY", f"E={expected} D={live}")

    def test_bricked_minus_one_wei(self):
        report = make_detector(FakeChain(expected=ETHER, live=ETHER + DELTA + 1)).run()
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")
        self.assertIn("PERMANENT", report["recovery"]["reason"])

    def test_halted_plus_one_wei(self):
        report = make_detector(FakeChain(expected=ETHER, live=ETHER - HALT - 1)).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")

    def test_halted_recovery_amounts_exact(self):
        # S0 = 0.07 ether. Low: T = 0.07 - 0.06 + 0.001 = 0.011 ether,
        # landing 0.059, headroom 0.060. Mid: landing 0.0295,
        # T = 0.07 - 0.0295 = 0.0405 ether, headroom 0.0305.
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        plans = report["recovery"]["plans"]
        self.assertTrue(plans["low"]["verified"])
        self.assertEqual(plans["low"]["topUp"], 11 * 10 ** 15)
        self.assertEqual(plans["low"]["landing"], 59 * 10 ** 15)
        self.assertEqual(plans["low"]["stackingHeadroom"], 60 * 10 ** 15)
        self.assertTrue(plans["mid"]["verified"])
        self.assertEqual(plans["mid"]["topUp"], 405 * 10 ** 14)
        self.assertEqual(plans["mid"]["landing"], 295 * 10 ** 14)
        self.assertEqual(plans["mid"]["stackingHeadroom"], 305 * 10 ** 14)
        self.assertEqual(report["recovery"]["waitSeconds"], 120)
        self.assertTrue(report["recovery"]["windowKnown"])

    def test_wait_uses_defender_window_when_larger(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15, defender_window=600)
        report = make_detector(chain).run()
        self.assertEqual(report["recovery"]["waitSeconds"], 600)

    def test_wait_falls_back_to_120_when_window_unknown(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15, defender_window=None)
        report = make_detector(chain).run()
        self.assertEqual(report["recovery"]["waitSeconds"], 120)
        self.assertFalse(report["recovery"]["windowKnown"])


class TestDualPath(unittest.TestCase):
    def test_paths_agree_across_sweep(self):
        d = make_detector(FakeChain())
        for s0 in (HALT + 1, HALT + DELTA, 61 * 10 ** 15, 70 * 10 ** 15,
                   10 ** 17, 10 ** 18, 10 ** 19, 10 ** 20):
            plans = d.recovery_plan(s0, HALT, DELTA)
            for mode in ("low", "mid"):
                self.assertTrue(plans[mode]["verified"], f"s0={s0} mode={mode}")
                # Cross-check against the documented formulas.
                if mode == "low":
                    self.assertEqual(plans[mode]["topUp"], s0 - HALT + EPSILON)
                    self.assertEqual(plans[mode]["landing"], HALT - EPSILON)
                else:
                    self.assertEqual(plans[mode]["landing"], (HALT - DELTA) // 2)

    def test_paths_refuse_not_halted(self):
        d = make_detector(FakeChain())
        plans = d.recovery_plan(HALT, HALT, DELTA)
        self.assertFalse(plans["low"]["verified"])
        self.assertIn("not-halted", plans["low"]["reason"])


# ---------------------------------------------------------------------------
# Freshness / staleness / inconsistency
# ---------------------------------------------------------------------------
class TestFreshness(unittest.TestCase):
    def test_stale_block_refused(self):
        chain = FakeChain()
        # Block timestamp is 1 hour old; detector's now is "now".
        detector = GasPassDetector(
            rpc_url="http://fake:8545", paymaster=PAYMASTER, chain_id=31337,
            transport=chain, now_fn=lambda: chain.block_timestamp + 3600,
        )
        report = detector.run()
        self.assertEqual(report["verdict"], "STALE_OR_CHANGED")
        self.assertIn("old", report["reasons"][0])

    def test_state_move_changing_classification_flagged(self):
        # Healthy at pinned block, halted at latest: classification moved.
        chain = FakeChain(move_on_latest=(ETHER, ETHER - 70 * 10 ** 15))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "STALE_OR_CHANGED")

    def test_state_move_same_classification_noted_not_blocking(self):
        # Healthy at both snapshots, values moved slightly: noted, verdict stands.
        chain = FakeChain(expected=ETHER, live=ETHER - 10 ** 14,
                          move_on_latest=(ETHER, ETHER - 2 * 10 ** 14))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertTrue(report["stateMovedBetweenReads"])

    def test_state_move_while_halted_blocks_recovery_amount(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          move_on_latest=(ETHER, ETHER - 71 * 10 ** 15))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "STALE_OR_CHANGED")
        self.assertFalse(report["recovery"]["verified"])
        self.assertNotIn("plans", report["recovery"])

    def test_inconsistent_short_observed_unknown(self):
        # shortObserved() disagrees with E_p - D_live by 1 wei.
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          short_override=70 * 10 ** 15 + 1)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("inconsistent", report["reasons"][0].lower())


# ---------------------------------------------------------------------------
# Wrong address / RPC failure / malformed
# ---------------------------------------------------------------------------
class TestFailureModes(unittest.TestCase):
    def test_no_code_at_paymaster(self):
        chain = FakeChain(code_empty_for={PAYMASTER})
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("no contract code", report["reasons"][0])

    def test_no_code_at_entrypoint(self):
        chain = FakeChain(code_empty_for={ENTRYPOINT})
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_wrong_policy_pinned(self):
        chain = FakeChain()
        detector = make_detector(chain, expected_policy_id="0x" + "ff" * 32)
        report = detector.run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("bound policy", report["reasons"][0])

    def test_chain_mismatch(self):
        chain = FakeChain(chain_id=1)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("chain id", report["reasons"][0])

    def test_rpc_error_fails_closed(self):
        chain = FakeChain(rpc_error_on={"eth_blockNumber"})
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_malformed_short_observed_fails_closed(self):
        chain = FakeChain(malformed_on={SELECTORS["shortObserved"]})
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")


# ---------------------------------------------------------------------------
# Event scan
# ---------------------------------------------------------------------------
class TestEvents(unittest.TestCase):
    def test_fallback_events_flagged(self):
        chain = FakeChain()
        chain.logs = [
            fallback_log("StreamPausedFallbackToBase"),
            fallback_log("StreamStipendExhaustionFallbackToBase"),
            fallback_log("StreamDebitUnverifiedFallbackToBase"),
        ]
        report = make_detector(chain).run()
        self.assertTrue(report["attention"])
        self.assertEqual(report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 1)
        self.assertEqual(report["eventScan"]["counts"]["StreamStipendExhaustionFallbackToBase"], 1)
        self.assertEqual(report["eventScan"]["counts"]["StreamDebitUnverifiedFallbackToBase"], 1)

    def test_zero_stream_spend_settled_flagged(self):
        chain = FakeChain()
        chain.logs = [spend_settled_log(stream_portion=0),
                      spend_settled_log(stream_portion=10 ** 15)]
        report = make_detector(chain).run()
        self.assertTrue(report["attention"])
        self.assertEqual(report["eventScan"]["spendSettledZeroStream"], 1)
        self.assertEqual(report["eventScan"]["counts"]["SpendSettled"], 2)

    def test_malformed_log_not_dropped(self):
        chain = FakeChain()
        bad = fallback_log("StreamPausedFallbackToBase")
        bad["data"] = "0x1234"  # 2 bytes, not 32
        chain.logs = [bad]
        report = make_detector(chain).run()
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)
        self.assertTrue(report["attention"])

    def test_no_events_no_attention(self):
        report = make_detector(FakeChain()).run()
        self.assertFalse(report["attention"])
        self.assertEqual(report["eventScan"]["counts"]["SpendSettled"], 0)


# ---------------------------------------------------------------------------
# Integration: real anvil + real MockPaymaster + real CLI
# ---------------------------------------------------------------------------
def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


ANVIL_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"


class TestAnvilIntegration(unittest.TestCase):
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
        cls.anvil = subprocess.Popen(
            ["anvil", "--port", str(cls.port), "--chain-id", "31337"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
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
        import urllib.request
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
        # A previous failed run leaves an unfinished broadcast (broadcast/
        # AND cache/ recovery files) that forge refuses to overwrite;
        # remove both so every run starts fresh.
        for sub in ("broadcast", "cache"):
            stale = os.path.join(ROOT, sub, "DeployDetectorMocks.s.sol")
            if os.path.isdir(stale):
                shutil.rmtree(stale)
        env = dict(os.environ, PATH=os.path.expanduser("~/.foundry/bin") + ":" + os.environ["PATH"])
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
        for key in ("paymaster", "entryPoint", "defender", "malformed"):
            assert key in cls.addresses, f"missing {key} in deploy output"

    def _cast(self, *args):
        env = dict(os.environ, PATH=os.path.expanduser("~/.foundry/bin") + ":" + os.environ["PATH"])
        proc = subprocess.run(["cast", *args], env=env, capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            raise RuntimeError(f"cast {' '.join(args)} failed:\n{proc.stdout}\n{proc.stderr}")
        return proc.stdout.strip()

    def _set_ledger(self, expected_wei, live_wei):
        self._cast("send", self.addresses["paymaster"], "setLedger(int256,uint256)",
                   str(expected_wei), str(live_wei),
                   "--rpc-url", self.rpc, "--private-key", ANVIL_KEY)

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

    def test_healthy(self):
        self._set_ledger(ETHER, ETHER)
        code, report = self._run_detector(self.addresses["paymaster"])
        self.assertEqual(code, 0, report)
        self.assertEqual(report["verdict"], "HEALTHY")

    def test_bricked(self):
        self._set_ledger(ETHER, ETHER + DELTA + 1)
        code, report = self._run_detector(self.addresses["paymaster"])
        self.assertEqual(code, 2, report)
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")
        self._set_ledger(ETHER, ETHER)

    def test_halted_with_verified_recovery(self):
        self._set_ledger(ETHER, ETHER - 70 * 10 ** 15)
        code, report = self._run_detector(self.addresses["paymaster"])
        self.assertEqual(code, 2, report)
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        plans = report["recovery"]["plans"]
        self.assertEqual(plans["low"]["topUp"], 11 * 10 ** 15)
        self.assertEqual(plans["low"]["landing"], 59 * 10 ** 15)
        self.assertEqual(plans["mid"]["topUp"], 405 * 10 ** 14)
        self.assertEqual(report["recovery"]["waitSeconds"], 120)
        self._set_ledger(ETHER, ETHER)

    def test_inconsistent_override(self):
        self._set_ledger(ETHER, ETHER - 70 * 10 ** 15)
        self._cast("send", self.addresses["paymaster"], "setShortObservedOverride(int256)",
                   str(70 * 10 ** 15 + 1), "--rpc-url", self.rpc, "--private-key", ANVIL_KEY)
        code, report = self._run_detector(self.addresses["paymaster"])
        self.assertEqual(code, 3, report)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self._cast("send", self.addresses["paymaster"], "clearShortObservedOverride()",
                   "--rpc-url", self.rpc, "--private-key", ANVIL_KEY)
        self._set_ledger(ETHER, ETHER)

    def test_events_observed(self):
        self._set_ledger(ETHER, ETHER)
        stream_id = "0x" + "01" * 32
        self._emit("emitPausedFallback(bytes32,uint256)", stream_id, str(10 ** 15))
        self._emit("emitExhaustionFallback(bytes32,uint256)", stream_id, str(2 * 10 ** 15))
        self._emit("emitUnverifiedFallback(bytes32,uint256)", stream_id, str(3 * 10 ** 15))
        policy = "0x" + "00" * 30 + "0b0b"  # mock boundPolicyId
        user = "0x" + "dd" * 20
        user_op = "0x" + "aa" * 32
        # streamPortion = 0, basePortion = 1 ether worth of wei
        self._emit(
            "emitSpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)",
            policy, user, user_op, "1", str(2 * 10 ** 15), "0", str(2 * 10 ** 15), "0",
        )
        code, report = self._run_detector(self.addresses["paymaster"])
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertTrue(report["attention"])
        counts = report["eventScan"]["counts"]
        self.assertEqual(counts["StreamPausedFallbackToBase"], 1)
        self.assertEqual(counts["StreamStipendExhaustionFallbackToBase"], 1)
        self.assertEqual(counts["StreamDebitUnverifiedFallbackToBase"], 1)
        self.assertEqual(report["eventScan"]["spendSettledZeroStream"], 1)

    def test_wrong_address_eoa(self):
        code, report = self._run_detector("0x" + "12" * 20)
        self.assertEqual(code, 3, report)
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_malformed_contract(self):
        code, report = self._run_detector(self.addresses["malformed"])
        self.assertEqual(code, 3, report)
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_dead_rpc(self):
        proc = subprocess.run(
            [sys.executable, os.path.join(ROOT, "detector", "gaspass_detector.py"),
             "--rpc-url", "http://127.0.0.1:1", "--paymaster", self.addresses["paymaster"],
             "--chain-id", "31337", "--json"],
            capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(proc.returncode, 3)
        self.assertEqual(json.loads(proc.stdout)["verdict"], "UNKNOWN")


if __name__ == "__main__":
    unittest.main(verbosity=2)
