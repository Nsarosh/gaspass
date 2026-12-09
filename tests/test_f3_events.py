"""F3 fallback-event end-to-end tests (Phase 8.5.26, Sergeant 3).

Deploys the REAL E+A merged paymaster rig on a local anvil, triggers
each fallback path for real through the real postOp -> debitStream
path, and asserts (a) the event is emitted in the transaction receipt
and (b) the REAL detector sees and decodes it via eth_getLogs.

UNEXECUTED — authored 2026-12-09, never run. A runtime
execution-risk check blocked forge/anvil/detector execution in this
worktree (see PHASE_8_5_26_S3_F3_REPORT.md §7). Run only after the
user approves that execution. Do NOT claim F3 closed from this file
until it has actually run green.

What is REAL here (not mocked):
  * the merged GasPassPaymaster / registry / defender contracts,
  * the postOp -> debitStream emission path (the stub EntryPoint only
    satisfies the paymaster's `CallerNotEntryPoint` check and its
    deposit/balance reads — it never emits anything itself),
  * the fallback events (really emitted by debitStream on anvil),
  * the detector (real `scan_events` over real eth_getLogs, plus the
    real CLI subprocess).

What is a test double (labelled, does NOT count as event coverage):
  * the EntryPoint is F3StubEntryPoint (no handleOps, no signature
    checks) — the trigger path is postOp-direct, not a full UserOp
    bundle. Full-bundle coverage would need the etched real
    EntryPoint + a funded account contract (see the R210 forge tests,
    which cover the same classes in-process).
  * the stream controller is F3MockController, a test double with
    calibrated burn/liar modes. The modes are the trigger, not the
    event: the event is emitted by the real paymaster code.
  * the MockPaymaster emit*Fallback helpers in tests/detector/mocks
    are DELIBERATELY NOT used here: they would prove only decoding,
    not emission.

Run:
    python3 -m unittest tests.test_f3_events -v
from the worktree root, with anvil/forge/cast on PATH
(~/.foundry/bin). Skips automatically when any of them is missing.
Local anvil only; anvil's well-known default test key is used (no
real funds, no network).
"""

import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
import unittest
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

ANVIL_KEY0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
ANVIL_ADDR0 = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
PORT = 18721  # fixed, unlikely to collide with other local anvil runs
FEE_PER_GAS = 1_000_000_000  # 1 gwei, mirrors the R210 trigger values
ACTUAL_GAS_COST = 320_000 * 10**9  # 320_000 gwei, mirrors R210
# Settled cost = actualGasCost + postOpGasReserveCost
# (GasPassPaymaster.sol:2984-2985). The trigger's paymasterAndData pins
# postOpGasReserve = 650_000 gas at 1 gwei, so the reserve costs
# 650_000 gwei and the settled cost is 970_000 gwei. The fallback
# `amount` and the SpendSettled portions are settled-cost amounts.
POST_OP_GAS_RESERVE_COST = 650_000 * 10**9  # 650_000 gwei
SETTLED_COST = ACTUAL_GAS_COST + POST_OP_GAS_RESERVE_COST  # 970_000 gwei

# Topic0 values — INDEPENDENT of the detector's own table: verified
# 2026-12-09 with `cast keccak` over the canonical signatures.
TOPIC_PAUSED = "0x19d2fa9bc90616c6890bfca29c599457287dcdbb7aeddea3b371c97c354acfd9"
TOPIC_EXHAUSTION = "0xde788bd76e4b307bfebe20209183d0595878a81100a53b931c9e2bdb64b55f32"
TOPIC_UNVERIFIED = "0x84caea8bc841d1dad571b43820fc78905e6bc72185c32c766e628c41aad5519e"
TOPIC_SPEND_SETTLED = "0xda6661277ee8dabf7c0b77a3d5444906f8a17687226eb50da9c073ecb8ea6216"

FALLBACK_TOPICS = {
    "pause": TOPIC_PAUSED,
    "exhaust-spend": TOPIC_EXHAUSTION,
    "exhaust-accrued": TOPIC_EXHAUSTION,
    "unverified": TOPIC_UNVERIFIED,
}
FALLBACK_NAMES = {
    "pause": "StreamPausedFallbackToBase",
    "exhaust-spend": "StreamStipendExhaustionFallbackToBase",
    "exhaust-accrued": "StreamStipendExhaustionFallbackToBase",
    "unverified": "StreamDebitUnverifiedFallbackToBase",
}


def _rpc_payload(method, params):
    return json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()


def _rpc_call(rpc_url, method, params, timeout=10):
    req = urllib.request.Request(
        rpc_url, data=_rpc_payload(method, params), headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.load(resp)


class F3EventsTest(unittest.TestCase):
    anvil = None
    rpc = None
    units = {}
    stub = None
    target = None

    @classmethod
    def setUpClass(cls):
        for tool in ("anvil", "forge", "cast"):
            if shutil.which(tool) is None:
                raise unittest.SkipTest(f"{tool} not on PATH")
        cls.rpc = f"http://127.0.0.1:{PORT}"
        cls.anvil = subprocess.Popen(
            ["anvil", "--port", str(PORT), "--chain-id", "31337"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            deadline = time.time() + 30
            while True:
                try:
                    _rpc_call(cls.rpc, "eth_blockNumber", [])
                    break
                except Exception:
                    if time.time() > deadline:
                        raise RuntimeError("anvil did not come up")
                    time.sleep(0.25)
            cls._deploy_harness()
        except Exception:
            cls._kill_anvil()
            raise

    @classmethod
    def _kill_anvil(cls):
        if cls.anvil is not None:
            cls.anvil.send_signal(signal.SIGTERM)
            try:
                cls.anvil.wait(timeout=10)
            except subprocess.TimeoutExpired:
                cls.anvil.kill()
            cls.anvil = None

    @classmethod
    def tearDownClass(cls):
        cls._kill_anvil()

    @classmethod
    def _deploy_harness(cls):
        proc = subprocess.run(
            [
                "forge", "script", "scripts/DeployF3Harness.s.sol:DeployF3Harness",
                "--rpc-url", cls.rpc, "--broadcast", "--private-key", ANVIL_KEY0,
            ],
            cwd=ROOT, capture_output=True, text=True, timeout=300,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"forge script failed:\n{proc.stdout}\n{proc.stderr}")
        for line in proc.stdout.splitlines():
            m = re.search(r"\[F3\] unit=(\S+) pm=(0x[0-9a-fA-F]+) sid=(0x[0-9a-fA-F]+) pid=(0x[0-9a-fA-F]+)", line)
            if m:
                cls.units[m.group(1)] = {
                    "pm": m.group(2), "sid": m.group(3), "pid": m.group(4),
                }
            m2 = re.search(r"\[F3\] stub=(0x[0-9a-fA-F]+)", line)
            if m2:
                cls.stub = m2.group(1)
            m3 = re.search(r"\[F3\] target=(0x[0-9a-fA-F]+)", line)
            if m3:
                cls.target = m3.group(1)
        missing = {"pause", "exhaust-spend", "exhaust-accrued", "unverified", "honest"} - set(cls.units)
        if missing:
            raise RuntimeError(f"deploy parse failed, missing units: {missing}\n{proc.stdout}")
        if not cls.stub or not cls.target:
            raise RuntimeError(f"deploy parse failed (stub/target):\n{proc.stdout}")

    # -- helpers ------------------------------------------------------
    def _block_number(self):
        return int(_rpc_call(self.rpc, "eth_blockNumber", [])["result"], 16)

    def _cast(self, args, expect_json=True):
        proc = subprocess.run(
            ["cast"] + args + ["--rpc-url", self.rpc],
            cwd=ROOT, capture_output=True, text=True, timeout=120,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"cast {' '.join(args)} failed:\n{proc.stdout}\n{proc.stderr}")
        if expect_json:
            return json.loads(proc.stdout)
        return proc.stdout

    def _trigger(self, unit_name):
        """Trigger one unit's postOp via the stub; return (tx_hash, from, to)."""
        u = self.units[unit_name]
        from_block = self._block_number()
        out = self._cast([
            "send", self.stub,
            "triggerUnit(address,bytes32,address,address,uint256,uint256)",
            u["pm"], u["pid"], ANVIL_ADDR0, self.target, "0", str(FEE_PER_GAS),
            "--private-key", ANVIL_KEY0, "--json",
        ])
        tx_hash = out["transactionHash"]
        receipt = self._cast(["receipt", tx_hash, "--json"])
        self.assertEqual(receipt.get("status"), "0x1", f"trigger tx reverted: {receipt}")
        return tx_hash, from_block, self._block_number()

    @staticmethod
    def _decode_fallback(log):
        # topics[0] = topic0, topics[1] = indexed streamId, data = amount.
        return {"streamId": log["topics"][1].lower(), "amount": int(log["data"], 16)}

    @staticmethod
    def _decode_spend_settled(log):
        # topics: [topic0, policyId, user, userOpHash]; data words: mode,
        # actualGasCost, streamPortion, basePortion, postOpGasReserveCost.
        data = bytes.fromhex(log["data"][2:])
        words = [int.from_bytes(data[i * 32:(i + 1) * 32], "big") for i in range(5)]
        return {
            "mode": words[0], "actualGasCost": words[1],
            "streamPortion": words[2], "basePortion": words[3],
            "postOpGasReserveCost": words[4],
        }

    def _assert_fallback_unit(self, unit_name, tx_hash, from_block, to_block):
        u = self.units[unit_name]
        expected_topic = FALLBACK_TOPICS[unit_name]
        expected_name = FALLBACK_NAMES[unit_name]

        # (1) Receipt: the event was really emitted by the paymaster.
        receipt = self._cast(["receipt", tx_hash, "--json"])
        logs = [l for l in receipt["logs"] if l["address"].lower() == u["pm"].lower()]
        fallbacks = [l for l in logs if l["topics"][0].lower() == expected_topic]
        self.assertEqual(len(fallbacks), 1, f"{unit_name}: expected exactly 1 {expected_name} log, got {len(fallbacks)}")
        decoded = self._decode_fallback(fallbacks[0])
        self.assertEqual(decoded["streamId"], u["sid"].lower(), f"{unit_name}: streamId mismatch")
        settled = [l for l in logs if l["topics"][0].lower() == TOPIC_SPEND_SETTLED]
        self.assertEqual(len(settled), 1, f"{unit_name}: expected exactly 1 SpendSettled log")
        spend = self._decode_spend_settled(settled[0])
        self.assertEqual(spend["streamPortion"], 0, f"{unit_name}: fallback must settle base-only")
        self.assertEqual(
            decoded["amount"], spend["basePortion"],
            f"{unit_name}: fallback amount must equal the base-absorbed settled cost",
        )
        # Secondary exact-value check (R210 trigger values: settled cost
        # is actualGasCost 320_000 gwei + the 650_000-gas postOp reserve
        # at 1 gwei = 970_000 gwei — see SETTLED_COST above).
        self.assertEqual(decoded["amount"], SETTLED_COST, f"{unit_name}: amount != 970_000 gwei")

        # (2) Detector, direct: real scan_events over real eth_getLogs.
        from detector.gaspass_detector import GasPassDetector
        detector = GasPassDetector(rpc_url=self.rpc, paymaster=u["pm"], chain_id=31337)
        scan = detector.scan_events(from_block, to_block)
        self.assertEqual(scan["malformed"], [], f"{unit_name}: malformed logs in scan")
        found = scan["events"][expected_name]
        self.assertEqual(len(found), 1, f"{unit_name}: detector must see exactly 1 {expected_name}")
        self.assertEqual(found[0]["streamId"].lower(), u["sid"].lower())
        self.assertEqual(found[0]["amount"], decoded["amount"])
        for other in ("StreamPausedFallbackToBase", "StreamStipendExhaustionFallbackToBase",
                      "StreamDebitUnverifiedFallbackToBase"):
            if other != expected_name:
                self.assertEqual(scan["events"][other], [], f"{unit_name}: no {other} expected")

        # (3) Detector, full CLI run: events + attention flag in the report.
        proc = subprocess.run(
            [sys.executable, "-m", "detector.gaspass_detector",
             "--rpc-url", self.rpc, "--paymaster", u["pm"], "--chain-id", "31337",
             "--from-block", str(from_block), "--to-block", str(to_block), "--json"],
            cwd=ROOT, capture_output=True, text=True, timeout=120,
        )
        # Exit codes: 0 HEALTHY, 2 BRICKED/HALTED, 3 UNKNOWN/STALE. The
        # funding verdict on this stub-EntryPoint rig is out of scope
        # for F3; assert on the event content, not the verdict.
        self.assertIn(proc.returncode, (0, 2, 3), f"detector CLI crashed: {proc.stdout}\n{proc.stderr}")
        report = json.loads(proc.stdout[proc.stdout.index("{"):])
        cli_found = report["events"][expected_name]
        self.assertEqual(len(cli_found), 1, f"{unit_name}: CLI must report exactly 1 {expected_name}")
        self.assertEqual(cli_found[0]["streamId"].lower(), u["sid"].lower())
        self.assertEqual(cli_found[0]["amount"], decoded["amount"])
        self.assertTrue(report["attention"], f"{unit_name}: fallback event must raise attention")

    # -- tests --------------------------------------------------------
    def test_00_units_deployed(self):
        self.assertEqual(
            set(self.units),
            {"pause", "exhaust-spend", "exhaust-accrued", "unverified", "honest"},
        )
        self.assertTrue(self.stub and self.target)

    def test_01_pause_fallback(self):
        tx, fb, tb = self._trigger("pause")
        self._assert_fallback_unit("pause", tx, fb, tb)

    def test_02_exhaust_spend_fallback(self):
        tx, fb, tb = self._trigger("exhaust-spend")
        self._assert_fallback_unit("exhaust-spend", tx, fb, tb)

    def test_03_exhaust_accrued_fallback(self):
        tx, fb, tb = self._trigger("exhaust-accrued")
        self._assert_fallback_unit("exhaust-accrued", tx, fb, tb)

    def test_04_unverified_fallback(self):
        tx, fb, tb = self._trigger("unverified")
        self._assert_fallback_unit("unverified", tx, fb, tb)

    def test_05_honest_control_no_fallback(self):
        u = self.units["honest"]
        tx, from_block, to_block = self._trigger("honest")
        receipt = self._cast(["receipt", tx, "--json"])
        logs = [l for l in receipt["logs"] if l["address"].lower() == u["pm"].lower()]
        for topic in (TOPIC_PAUSED, TOPIC_EXHAUSTION, TOPIC_UNVERIFIED):
            self.assertEqual(
                [l for l in logs if l["topics"][0].lower() == topic], [],
                "honest control must emit no fallback event",
            )
        settled = [l for l in logs if l["topics"][0].lower() == TOPIC_SPEND_SETTLED]
        self.assertEqual(len(settled), 1, "honest control must emit exactly 1 SpendSettled")
        spend = self._decode_spend_settled(settled[0])
        self.assertEqual(spend["basePortion"], 0, "honest settle must be pure-stream")
        self.assertEqual(spend["streamPortion"], SETTLED_COST, "honest stream portion == settled cost")

        from detector.gaspass_detector import GasPassDetector
        detector = GasPassDetector(rpc_url=self.rpc, paymaster=u["pm"], chain_id=31337)
        scan = detector.scan_events(from_block, to_block)
        for name in ("StreamPausedFallbackToBase", "StreamStipendExhaustionFallbackToBase",
                     "StreamDebitUnverifiedFallbackToBase"):
            self.assertEqual(scan["events"][name], [], f"honest control: detector must see no {name}")
        self.assertEqual(len(scan["events"]["SpendSettled"]), 1, "detector must see the SpendSettled")


if __name__ == "__main__":
    unittest.main()
