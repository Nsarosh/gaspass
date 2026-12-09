#!/usr/bin/env python3
"""Anvil tests: the detector against the REAL GasPassPaymaster.

Phase 8.5.25, Sergeant 2. STATUS — NOT RUN (see ADVERSARIAL_RESULTS.md §0).

Closes S1's caveat #8 ("no test against the REAL paymaster") for the
read surface the detector uses. Deploys the genuine GasPassPaymaster on a
local anvil node with an adversarial mock EntryPoint
(tests_adversarial/mocks/MockEntryPoint.sol) via
tests_adversarial/DeployRealPaymaster.s.sol, then drives the detector CLI
(the real subprocess, real HTTP) through every classification the mock
can produce.

COVERAGE (ledger starts at zero, so SHORT_obs = -balanceOf):
  * balance 0            -> HEALTHY, exit 0
  * balance == delta     -> HEALTHY (inclusive edge), exit 0
  * balance == delta + 1 -> BRICKED_SURPLUS, exit 2, NO top-up amount
  * balance == 1 ether  -> BRICKED_SURPLUS (deep surplus), exit 2
  * mode GAS_BURN        -> shortObserved() reverts (30k gas cap) while
    getDeposit() succeeds -> UNKNOWN, exit 3 (never a classification)
  * mode GASLEFT (A != B) -> shortObserved and getDeposit disagree ->
    UNKNOWN (INCONSISTENT), exit 3. Proves the recomputation check
    catches a gas-context-dependent balanceOf on the REAL contract.
  * read-only: native + EP balances unchanged across every detector run
    (the detector moves no funds).

NOT COVERED (documented gaps, not hidden):
  * HALTED on the real contract: needs fundedTotal > 0, which needs the
    registry funding gate (fundPolicy) — deliberately not exercised here.
    HALTED + recovery is covered exhaustively on the fake transport
    (test_adversarial.py) and on MockPaymaster by S1's suite.
  * Fallback events on the real contract: emitting a real fallback needs
    a full postOp flow; event decoding is covered on the fake transport
    and on MockPaymaster by S1's suite.

REQUIREMENTS: anvil, forge, cast on PATH (foundry). Run from the worktree
root:
    python3 tests_adversarial/test_real_paymaster.py -v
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
import urllib.request

WORKTREE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ETHER = 10 ** 18
DELTA = 10 ** 15
ANVIL_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class TestRealPaymaster(unittest.TestCase):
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
            cls._deploy()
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
    def _deploy(cls):
        for sub in ("broadcast", "cache"):
            stale = os.path.join(WORKTREE, sub, "DeployRealPaymaster.s.sol")
            if os.path.isdir(stale):
                shutil.rmtree(stale)
        env = dict(os.environ,
                   PATH=os.path.expanduser("~/.foundry/bin") + ":" + os.environ["PATH"])
        proc = subprocess.run(
            ["forge", "script", "detector/tests_adversarial/DeployRealPaymaster.s.sol",
             "--rpc-url", cls.rpc, "--broadcast",
             "--private-key", ANVIL_KEY],
            cwd=WORKTREE, env=env, capture_output=True, text=True, timeout=300,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"deploy failed:\n{proc.stdout}\n{proc.stderr}")
        current = None
        for line in proc.stdout.splitlines():
            line = line.strip()
            if line.startswith("[REAL]"):
                current = line[len("[REAL] "):].rstrip(":")
            elif current and line.startswith("0x") and len(line) == 42:
                cls.addresses[current] = line.lower()
                current = None
        for key in ("paymaster", "entryPoint", "defender", "registry"):
            assert key in cls.addresses, f"missing {key} in deploy output"

    def _cast(self, *args):
        env = dict(os.environ,
                   PATH=os.path.expanduser("~/.foundry/bin") + ":" + os.environ["PATH"])
        proc = subprocess.run(["cast", *args], env=env,
                              capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            raise RuntimeError(f"cast {' '.join(args)} failed:\n{proc.stdout}\n{proc.stderr}")
        return proc.stdout.strip()

    def _set_balance(self, wei):
        self._cast("send", self.addresses["entryPoint"], "setBalance(uint256)",
                   str(wei), "--rpc-url", self.rpc, "--private-key", ANVIL_KEY)

    def _set_mode(self, mode):
        self._cast("send", self.addresses["entryPoint"], "setMode(uint256)",
                   str(mode), "--rpc-url", self.rpc, "--private-key", ANVIL_KEY)

    def _set_split(self, a, b):
        self._cast("send", self.addresses["entryPoint"],
                   "setSplitBalances(uint256,uint256)", str(a), str(b),
                   "--rpc-url", self.rpc, "--private-key", ANVIL_KEY)

    def _run_detector(self):
        proc = subprocess.run(
            [sys.executable, os.path.join(WORKTREE, "detector", "gaspass_detector.py"),
             "--rpc-url", self.rpc, "--paymaster", self.addresses["paymaster"],
             "--chain-id", "31337", "--json"],
            capture_output=True, text=True, timeout=60,
        )
        return proc.returncode, json.loads(proc.stdout), proc.stderr

    def _native_balance(self, addr):
        return int(self._cast("balance", addr, "--rpc-url", self.rpc), 16)

    def test_healthy_zero(self):
        self._set_mode(0)
        self._set_balance(0)
        code, report, _ = self._run_detector()
        self.assertEqual(code, 0, report)
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["snapshotLatest"]["shortObserved"], 0)

    def test_healthy_at_delta_edge(self):
        self._set_mode(0)
        self._set_balance(DELTA)
        code, report, _ = self._run_detector()
        self.assertEqual(code, 0, report)
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["snapshotLatest"]["shortObserved"], -DELTA)

    def test_bricked_delta_plus_one(self):
        self._set_mode(0)
        self._set_balance(DELTA + 1)
        code, report, _ = self._run_detector()
        self.assertEqual(code, 2, report)
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")
        self.assertNotIn("topUp", json.dumps(report))
        self._set_balance(0)

    def test_bricked_deep_surplus(self):
        self._set_mode(0)
        self._set_balance(ETHER)
        code, report, _ = self._run_detector()
        self.assertEqual(code, 2, report)
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")
        self.assertEqual(report["snapshotLatest"]["shortObserved"], -ETHER)
        self._set_balance(0)

    def test_gas_burn_entrypoint_is_unknown(self):
        # balanceOf burns >30k gas: the real shortObserved() (gas-capped)
        # reverts while getDeposit() (uncapped) succeeds. Must be UNKNOWN.
        self._set_mode(1)
        self._set_balance(0)
        code, report, _ = self._run_detector()
        self.assertEqual(code, 3, report)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self._set_mode(0)

    def test_gasleft_split_balance_is_inconsistent(self):
        # Gas-capped read sees A, direct read sees B (A != B): the
        # recomputation check must fire -> UNKNOWN (INCONSISTENT).
        self._set_mode(2)
        self._set_split(0, ETHER)  # A=0 (capped), B=1 ether (direct)
        code, report, _ = self._run_detector()
        self.assertEqual(code, 3, report)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("inconsistent", report["reasons"][0].lower())
        self._set_mode(0)
        self._set_balance(0)

    def test_detector_moves_no_funds(self):
        self._set_mode(0)
        self._set_balance(DELTA + 1)
        pm_before = self._native_balance(self.addresses["paymaster"])
        ep_before = self._native_balance(self.addresses["entryPoint"])
        self._run_detector()
        self._run_detector()
        self.assertEqual(self._native_balance(self.addresses["paymaster"]), pm_before)
        self.assertEqual(self._native_balance(self.addresses["entryPoint"]), ep_before)
        self._set_balance(0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
