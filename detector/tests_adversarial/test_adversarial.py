#!/usr/bin/env python3
"""Adversarial test suite for the GasPass detector — Phase 8.5.25, Sergeant 2.

SCOPE: attacks the detector in ~/workspace/8525-detector/ (read as-is, never
modified) via a scripted fake transport and a fake HTTP layer, plus static
checks. Covers the 10 attack areas in the Sergeant-2 task: exact / +-1 wei
boundaries, stale RPC, wrong addresses, RPC failure / malformed responses,
state changes between reads, surplus/halt transitions, false positives /
false negatives, recovery-amount mismatch, the read-only guarantee, and
S1's documented design choices (attention-only fallback events, no reorg
handling, RPC-trusted timestamps, uncorrelated zero-stream SpendSettled).

STATUS — NOT RUN. This suite was authored 2026-12-09 but NOT executed: the
copy/run step was blocked by an execution-risk safeguard on the shell
session (see ADVERSARIAL_RESULTS.md §0). Nothing in this file has been
verified empirically. Do NOT treat any test here as passing until the
follow-up run executes it.

HOW TO RUN (after the user go-ahead that unblocks the copy/run step):
  1. Complete the copy of the detector into this worktree (the first copy
     attempt was partial: detector/ landed, tests/detector/,
     scripts/DetectorVerify.sol, scripts/RecoveryPlan.sol,
     scripts/DeployDetectorMocks.s.sol and DETECTOR_REPORT.md did not):
         cp -r ~/workspace/8525-detector/tests/detector tests/
         cp -r ~/workspace/8525-detector/tests/test_detector.py tests/
         cp -r ~/workspace/8525-detector/scripts/DetectorVerify.sol \\
               ~/workspace/8525-detector/scripts/RecoveryPlan.sol \\
               ~/workspace/8525-detector/scripts/DeployDetectorMocks.s.sol scripts/
     Verify the copy against the original (sha256sum) before running.
  2. Run the fake-transport suite (no node needed):
         python3 tests_adversarial/test_adversarial.py -v
  3. Run S1's own baselines first, to confirm the detector works at all:
         python3 tests/test_detector.py -v
         forge test --match-contract DetectorVerifyTest -vv
  4. Run the forge cross-checks in this directory:
         forge test --match-contract DetectorVerifyAdversarialTest -vv

TEST ORGANISATION:
  * TestPassing* — pins behaviour that is CORRECT on the current detector.
    A failure here means either a regression or a static-analysis mistake
    by Sergeant 2; investigate before dismissing.
  * TestExpectedFail* — asserts the DESIRED (fixed) behaviour for a
    Finding in ADVERSARIAL_RESULTS.md. Each is EXPECTED TO FAIL on the
    current detector; the follow-up run must show exactly these failing
    and no others. The Finding id is in the test name/docstring.

Exit-code assertions go through main() with the fake HTTP layer, so the
CLI contract (0 HEALTHY / 2 BRICKED-or-HALTED / 3 UNKNOWN-or-STALE /
1 usage error) is tested, not just the report dict.
"""

import io
import json
import os
import sys
import time
import unittest
import urllib.error
import urllib.request

WORKTREE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DETECTOR_ROOT = os.environ.get("DETECTOR_ROOT", WORKTREE)
sys.path.insert(0, DETECTOR_ROOT)
sys.path.insert(0, os.path.join(DETECTOR_ROOT, "detector"))

from detector.gaspass_detector import (  # noqa: E402
    EVENT_TOPICS,
    OBSERVABLE_TOPICS,
    PAYMASTER_OBSERVABLE_NAMES,
    EXPECTED_TOPICS,
    GasPassDetector,
    InconsistentState,
    MalformedResponse,
    RpcClient,
    RpcError,
    SELECTORS,
    _decode_address,
    _decode_bool,
    _decode_int,
    _decode_uint,
    main,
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
POLICY_ID = "0x" + "0b" * 32
OTHER_POLICY_ID = "0x" + "ff" * 32

READ_METHODS = {
    "eth_chainId", "eth_blockNumber", "eth_getBlockByNumber",
    "eth_getCode", "eth_call", "eth_getLogs",
}


def u256(n: int) -> str:
    return "0x" + (n & (2 ** 256 - 1)).to_bytes(32, "big").hex()


def i256(n: int) -> str:
    return "0x" + (n & (2 ** 256 - 1)).to_bytes(32, "big").hex()


def addr(a: str) -> str:
    return "0x" + "00" * 12 + a[2:]


def boolean(b: bool) -> str:
    return "0x" + ("01" if b else "00").rjust(64, "0")


def spend_settled_log(stream_portion, base_portion=10 ** 15, policy_id=None,
                      user="0x" + "dd" * 20):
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
            "0x" + "00" * 12 + user[2:],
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
# Fake chain — scripted JSON-RPC transport (Sergeant 2's own implementation)
# ---------------------------------------------------------------------------
class FakeChain:
    """Answers the detector's RPC calls from scripted state.

    Knobs beyond S1's fake: fork_on_calls (values switch after the first
    eth_getBlockByNumber, simulating a reorg rewrite of the pinned block),
    per-method raw returns, getblock/blocknumber/chainid/getlogs overrides,
    and a logs list that may contain arbitrarily malformed entries.
    """

    def __init__(self, expected=ETHER, live=ETHER, delta=DELTA, halt=HALT,
                 short_override=None, paused=False, defender_window=120,
                 defender_addr=None,
                 chain_id=31337, block_number=100, block_timestamp=None,
                 move_on_latest=None, fork_on_calls=None,
                 rpc_error_on=(), malformed_on=(), code_empty_for=(),
                 logs=None, raw_returns=None, getblock=None,
                 blocknumber=None, chainid=None, getlogs=None,
                 defender_raw=None):
        self.expected = expected
        self.live = live
        self.delta = delta
        self.halt = halt
        self.short_override = short_override
        self.paused = paused
        self.defender_window = defender_window
        self.defender_addr = defender_addr or DEFENDER
        self.chain_id = chain_id
        self.block_number = block_number
        self.block_timestamp = block_timestamp or int(time.time())
        self.move_on_latest = move_on_latest
        self.fork_on_calls = fork_on_calls  # (expected, live) after getBlock
        self.rpc_error_on = set(rpc_error_on)
        self.malformed_on = set(malformed_on)
        self.code_empty_for = set(code_empty_for)
        self.logs = list(logs) if logs is not None else []
        self.raw_returns = dict(raw_returns or {})  # selector -> raw hex str
        self.getblock = getblock
        self.blocknumber = blocknumber
        self.chainid = chainid
        self.getlogs = getlogs
        self.defender_raw = defender_raw
        self.calls = []
        self._got_block = False

    def _short(self, expected, live):
        if self.short_override is not None:
            return self.short_override
        return expected - live

    def __call__(self, method, params):
        self.calls.append((method, params))
        if method in self.rpc_error_on:
            raise RpcError(f"fake RPC error on {method}")
        if method == "eth_chainId":
            return self.chainid if self.chainid is not None else hex(self.chain_id)
        if method == "eth_blockNumber":
            if self.blocknumber is not None:
                return self.blocknumber
            return hex(self.block_number)
        if method == "eth_getBlockByNumber":
            self._got_block = True
            if self.getblock is not None:
                return self.getblock
            return {"timestamp": hex(self.block_timestamp),
                    "number": hex(self.block_number),
                    "hash": "0x" + "aa" * 32}
        if method == "eth_getCode":
            address = params[0].lower()
            if address in self.code_empty_for:
                return "0x"
            return "0x60006000"
        if method == "eth_getLogs":
            if self.getlogs is not None:
                return self.getlogs
            return list(self.logs)
        if method == "eth_call":
            to = params[0]["to"].lower()
            data = params[0]["data"]
            tag = params[1]
            sel = data[:10]
            if sel in self.raw_returns:
                return self.raw_returns[sel]
            if sel in self.malformed_on:
                return "0xdeadbeef"  # 4 bytes, not 32
            expected, live = self.expected, self.live
            if tag == "latest" and self.move_on_latest is not None:
                expected, live = self.move_on_latest
            elif self._got_block and self.fork_on_calls is not None:
                expected, live = self.fork_on_calls
            short = self._short(expected, live)
            if to == DEFENDER and sel == SELECTORS["spendRateWindow"]:
                if self.defender_raw is not None:
                    return self.defender_raw
                if self.defender_window is None:
                    raise RpcError("fake defender revert")
                return u256(self.defender_window)
            if to != PAYMASTER:
                raise RpcError(f"fake: no contract at {to}")
            mapping = {
                SELECTORS["expectedDeposit"]: i256(expected),
                SELECTORS["getDeposit"]: u256(live),
                SELECTORS["shortObserved"]: i256(short),
                SELECTORS["FUNDING_DELTA"]: u256(self.delta),
                SELECTORS["FUNDING_HALT_BOUND"]: u256(self.halt),
                SELECTORS["boundPolicyId"]: POLICY_ID,
                SELECTORS["paused"]: boolean(self.paused),
                SELECTORS["entryPoint"]: addr(ENTRYPOINT),
                SELECTORS["defender"]: addr(self.defender_addr),
                SELECTORS["streamController"]: addr(STREAM_CTRL),
                SELECTORS["registry"]: addr(REGISTRY),
            }
            if sel not in mapping:
                raise RpcError(f"fake: unknown selector {sel}")
            return mapping[sel]
        raise AssertionError(f"fake chain: unexpected method {method}")


def make_detector(chain, **kwargs):
    return GasPassDetector(
        rpc_url="http://fake:8545",
        paymaster=PAYMASTER,
        chain_id=31337,
        transport=chain,
        now_fn=lambda: chain.block_timestamp + 5,  # pinned block is 5s old
        **kwargs,
    )


# ---------------------------------------------------------------------------
# Fake HTTP layer — serves a FakeChain through the REAL RpcClient/CLI path
# ---------------------------------------------------------------------------
class _FakeHTTPResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeHTTP:
    """Context manager patching urllib.request.urlopen so main() and
    RpcClient talk to a FakeChain (or a canned raw body) over real HTTP
    plumbing. Used for exit-code tests and JSON-payload shape tests."""

    def __init__(self, chain=None, raw_body=None):
        self.chain = chain
        self.raw_body = raw_body
        self._orig_urlopen = None

    def _handler(self, req, timeout=None):
        if self.raw_body is not None:
            return _FakeHTTPResponse(self.raw_body)
        body = req.data if isinstance(req, urllib.request.Request) else req
        payload = json.loads(body.decode())
        result = self.chain(payload["method"], payload["params"])
        return _FakeHTTPResponse(json.dumps(
            {"jsonrpc": "2.0", "id": payload.get("id", 1), "result": result}
        ).encode())

    def __enter__(self):
        self._orig_urlopen = urllib.request.urlopen
        urllib.request.urlopen = self._handler
        return self

    def __exit__(self, *exc):
        urllib.request.urlopen = self._orig_urlopen
        return False


def run_cli(chain, paymaster=PAYMASTER, extra=(), json_out=True):
    """Run main() against a FakeChain over the fake HTTP layer.
    Returns (exit_code, stdout_text). Raises on detector crash."""
    import contextlib
    argv = ["--rpc-url", "http://fake:8545", "--paymaster", paymaster,
            "--chain-id", "31337", *extra]
    if json_out:
        argv.append("--json")
    buf = io.StringIO()
    with FakeHTTP(chain), contextlib.redirect_stdout(buf):
        code = main(argv)
    return code, buf.getvalue()


# ===========================================================================
# PASSING tests — behaviour that is CORRECT on the current detector.
# A failure here is a regression or a Sergeant-2 static-analysis error.
# ===========================================================================
class TestPassingBoundaries(unittest.TestCase):
    def test_classify_edges_inclusive_healthy(self):
        # SHORT == -delta and SHORT == H are healthy on BOTH sides.
        for expected, live in ((ETHER, ETHER + DELTA), (ETHER, ETHER - HALT),
                               (ETHER, ETHER), (0, 0)):
            report = make_detector(FakeChain(expected=expected, live=live)).run()
            self.assertEqual(report["verdict"], "HEALTHY", f"E={expected} D={live}")

    def test_classify_pm1_wei(self):
        cases = [
            (ETHER, ETHER + DELTA + 1, "BRICKED_SURPLUS"),
            (ETHER, ETHER - HALT - 1, "HALTED_SHORTFALL"),
            (ETHER, ETHER + DELTA - 1, "HEALTHY"),
            (ETHER, ETHER - HALT + 1, "HEALTHY"),
        ]
        for expected, live, want in cases:
            report = make_detector(FakeChain(expected=expected, live=live)).run()
            self.assertEqual(report["verdict"], want, f"E={expected} D={live}")

    def test_classify_degenerate_configs(self):
        # delta = 0: any negative SHORT bricks; H = 0: any positive SHORT halts.
        r = make_detector(FakeChain(expected=ETHER, live=ETHER + 1, delta=0)).run()
        self.assertEqual(r["verdict"], "BRICKED_SURPLUS")
        r = make_detector(FakeChain(expected=ETHER, live=ETHER, delta=0)).run()
        self.assertEqual(r["verdict"], "HEALTHY")
        # H = 0, S0 = 1: classify() itself is HALTED_SHORTFALL, but the
        # RUN verdict is UNKNOWN, not HALTED_SHORTFALL. The low recovery
        # plan can never verify at H = 0: its landing (H - eps = -delta)
        # sits exactly on the band edge, inside the 0.0005-ether margin
        # gate, so path B rejects it and the detector refuses to report
        # a halt with an unverifiable amount (fail-closed by design).
        # C25-2 FIX, same class as the mid-even fix (8.5.26 S4): the old
        # expectation asserted HALTED_SHORTFALL and ignored the margin
        # gate. Pin both halves: the classification AND the fail-closed
        # run verdict with the margin reason.
        self.assertEqual(GasPassDetector.classify(1, DELTA, 0), "HALTED_SHORTFALL")
        r = make_detector(FakeChain(expected=ETHER, live=ETHER - 1, halt=0)).run()
        self.assertEqual(r["verdict"], "UNKNOWN")
        self.assertIn("margin", r["recovery"]["plans"]["low"]["reason"])
        self.assertTrue(r["recovery"]["plans"]["mid"]["verified"])
        r = make_detector(FakeChain(expected=ETHER, live=ETHER, halt=0)).run()
        self.assertEqual(r["verdict"], "HEALTHY")

    def test_classify_negative_expected_deposit(self):
        # E_p < 0 (ledger over-withdrawn): SHORT negative -> bricked side.
        r = make_detector(FakeChain(expected=-5 * 10 ** 15, live=0)).run()
        self.assertEqual(r["verdict"], "BRICKED_SURPLUS")
        r = make_detector(FakeChain(expected=-10 ** 15, live=0)).run()
        self.assertEqual(r["verdict"], "HEALTHY")  # SHORT == -delta exactly

    def test_halted_minimum_gap_recovery(self):
        # S0 = H + 1 wei: smallest halted gap. Low topUp = 1 + eps.
        chain = FakeChain(expected=ETHER, live=ETHER - HALT - 1)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        plans = report["recovery"]["plans"]
        self.assertTrue(plans["low"]["verified"])
        self.assertEqual(plans["low"]["topUp"], 1 + EPSILON)
        self.assertEqual(plans["low"]["landing"], HALT - EPSILON)
        self.assertTrue(plans["mid"]["verified"])
        self.assertEqual(plans["mid"]["landing"], (HALT - DELTA) // 2)

    def test_recovery_huge_s0(self):
        # S0 = 10^30 wei: no overflow, plans exact, headroom exact.
        s0 = 10 ** 30
        d = make_detector(FakeChain())
        plans = d.recovery_plan(s0, HALT, DELTA)
        self.assertTrue(plans["low"]["verified"])
        self.assertEqual(plans["low"]["topUp"], s0 - HALT + EPSILON)
        self.assertEqual(plans["low"]["stackingHeadroom"], HALT - EPSILON + DELTA)
        self.assertTrue(plans["mid"]["verified"])
        self.assertEqual(plans["mid"]["topUp"], s0 - (HALT - DELTA) // 2)

    def test_recovery_low_unverifiable_when_halt_below_epsilon(self):
        # H = 0.0004 ether < eps + margin: low landing H - eps trips the
        # margin gate -> UNVERIFIED (fail-closed). Mid stays verifiable.
        d = make_detector(FakeChain())
        plans = d.recovery_plan(70 * 10 ** 15, 4 * 10 ** 14, DELTA)
        self.assertFalse(plans["low"]["verified"])
        self.assertIn("margin", plans["low"]["reason"])
        self.assertTrue(plans["mid"]["verified"])

    def test_recovery_zero_halt_bound_margin_edge(self):
        # H = 0: mid landing is EXACTLY -delta/2 == -delta + MARGIN ==
        # H - MARGIN (margin gate is strict, equality passes) -> verified.
        # Low landing is -eps == -delta -> margin rejects -> unverified.
        d = make_detector(FakeChain())
        plans = d.recovery_plan(10 ** 15, 0, DELTA)
        self.assertFalse(plans["low"]["verified"])
        self.assertTrue(plans["mid"]["verified"])
        self.assertEqual(plans["mid"]["landing"], -5 * 10 ** 14)

    def test_mid_delta_gt_halt_even_agrees(self):
        # Control case for Finding 7: H - delta = -2 wei (even, negative)
        # -> floor and trunc agree (-1). Only the ODD case diverges.
        # C25-2 FIX (8.5.26 S4): the old values (H=100, delta=102) made
        # the mid plan UNVERIFIABLE for an unrelated reason — landing -1
        # sits within the 0.0005-ether margin gate of the band edge, so
        # path B's margin check rejects it and verified=False. The test
        # then asserted verified=True and failed on the margin gate, not
        # on the floor/trunc question. Realistic H/delta keep the
        # landing (-1) far from both band edges, so the margin gate
        # passes and the test isolates the even/odd question.
        d = make_detector(FakeChain())
        plans = d.recovery_plan(10 ** 18, 60 * 10 ** 15, 60 * 10 ** 15 + 2)
        self.assertTrue(plans["mid"]["verified"])
        self.assertEqual(plans["mid"]["landing"], -1)

    def test_recovery_not_halted_refused(self):
        d = make_detector(FakeChain())
        for s0 in (HALT, HALT - 1, 0, -DELTA, -10 ** 18):
            plans = d.recovery_plan(s0, HALT, DELTA)
            self.assertFalse(plans["low"]["verified"], f"s0={s0}")
            self.assertFalse(plans["mid"]["verified"], f"s0={s0}")
            self.assertIn("not-halted", plans["low"]["reason"])

    def test_bricked_has_no_topup_amount(self):
        chain = FakeChain(expected=ETHER, live=ETHER + DELTA + 1)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")
        self.assertFalse(report["recovery"]["verified"])
        self.assertNotIn("plans", report["recovery"])
        self.assertIn("PERMANENT", report["recovery"]["reason"])
        # And the CLI exit code is 2, with no topUp anywhere in the JSON.
        code, out = run_cli(chain)
        self.assertEqual(code, 2)
        self.assertNotIn("topUp", out)


class TestPassingFreshness(unittest.TestCase):
    def test_block_age_exactly_at_limit_passes(self):
        # age == max (300s) passes: the check is `age > max`.
        chain = FakeChain()
        det = GasPassDetector(rpc_url="http://fake:8545", paymaster=PAYMASTER,
                              chain_id=31337, transport=chain,
                              now_fn=lambda: chain.block_timestamp + 300)
        self.assertEqual(det.run()["verdict"], "HEALTHY")

    def test_block_age_one_second_over_is_stale(self):
        chain = FakeChain()
        det = GasPassDetector(rpc_url="http://fake:8545", paymaster=PAYMASTER,
                              chain_id=31337, transport=chain,
                              now_fn=lambda: chain.block_timestamp + 301)
        self.assertEqual(det.run()["verdict"], "STALE_OR_CHANGED")

    def test_frozen_latest_is_fine_when_values_agree(self):
        # blockNumber never advances; both snapshots identical -> HEALTHY.
        chain = FakeChain()
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertFalse(report["stateMovedBetweenReads"])

    def test_move_same_class_healthy_noted(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 10 ** 14,
                          move_on_latest=(ETHER, ETHER - 2 * 10 ** 14))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertTrue(report["stateMovedBetweenReads"])
        self.assertTrue(any("changed between" in r for r in report["reasons"]))

    def test_move_healthy_to_halted_is_stale(self):
        chain = FakeChain(move_on_latest=(ETHER, ETHER - 70 * 10 ** 15))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "STALE_OR_CHANGED")

    def test_move_halted_to_healthy_is_stale(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          move_on_latest=(ETHER, ETHER))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "STALE_OR_CHANGED")

    def test_move_bricked_same_class_still_bricked(self):
        chain = FakeChain(expected=ETHER, live=ETHER + DELTA + 1,
                          move_on_latest=(ETHER, ETHER + DELTA + 5))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "BRICKED_SURPLUS")

    def test_move_while_halted_blocks_amount(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          move_on_latest=(ETHER, ETHER - 71 * 10 ** 15))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "STALE_OR_CHANGED")
        self.assertFalse(report["recovery"]["verified"])
        self.assertNotIn("plans", report["recovery"])

    def test_inconsistent_short_by_one_wei(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          short_override=70 * 10 ** 15 + 1)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("inconsistent", report["reasons"][0].lower())

    def test_inconsistent_short_negative_direction(self):
        chain = FakeChain(expected=ETHER, live=ETHER,
                          short_override=-1)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")


class TestPassingFailureModes(unittest.TestCase):
    def test_no_code_paymaster(self):
        report = make_detector(FakeChain(code_empty_for={PAYMASTER})).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_no_code_entrypoint(self):
        report = make_detector(FakeChain(code_empty_for={ENTRYPOINT})).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_no_code_defender(self):
        report = make_detector(FakeChain(code_empty_for={DEFENDER})).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_zero_defender_accepted_window_unknown(self):
        # Defender == 0x0: code check skipped, window unknown, wait = 120.
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          defender_addr="0x" + "00" * 20)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertEqual(report["recovery"]["waitSeconds"], 120)
        self.assertFalse(report["recovery"]["windowKnown"])

    def test_wrong_policy_pinned(self):
        det = make_detector(FakeChain(),
                             expected_policy_id="0x" + "ff" * 32)
        report = det.run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertIn("bound policy", report["reasons"][0])

    def test_right_contract_wrong_policy_unpinned_classifies(self):
        # Without pinning the detector trusts the contract's own claim.
        # Pins the current behaviour (operator must pass --policy).
        report = make_detector(FakeChain()).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["identity"]["boundPolicyId"], POLICY_ID)

    def test_chain_mismatch(self):
        report = make_detector(FakeChain(chain_id=1)).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_chainid_zero_hex(self):
        report = make_detector(FakeChain(chainid="0x")).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_rpc_error_each_method(self):
        for method in ("eth_chainId", "eth_blockNumber", "eth_getBlockByNumber",
                       "eth_getCode", "eth_call", "eth_getLogs"):
            report = make_detector(FakeChain(rpc_error_on={method})).run()
            self.assertEqual(report["verdict"], "UNKNOWN",
                             f"RPC error on {method} must fail closed")

    def test_event_scan_failure_masks_healthy(self):
        # A logs outage fails the WHOLE run to UNKNOWN even with a healthy
        # ledger (fail-closed by design; liveness cost — see report).
        report = make_detector(FakeChain(rpc_error_on={"eth_getLogs"})).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_malformed_each_selector(self):
        # Every VERDICT-FEEDING paymaster read failing malformed fails
        # the run closed. The observability-only reads are best-effort
        # by design and are excluded:
        #   spendRateWindow — falls back to the 120 s floor with
        #     windowKnown False (see the dedicated test below);
        #   spendRateThreshold / getSpendRate / isCircuitBreakerTripped
        #     — C4 item #7 spend-rate watch (8.5.60): the watch degrades
        #     gracefully (configured=False / rateKnown=False) and never
        #     changes the verdict;
        #   streamOf — C4 item #3 pinned-stream correlation (8.5.60):
        #     a malformed read resolves to "unknown", never a verdict
        #     input, and the read is only attempted when a pin is
        #     configured.
        # (Coordinator, 2026-12-10: the item-#7 port added these four
        # selectors to SELECTORS; the blanket rule as written would
        # demand UNKNOWN for reads that never feed the verdict. The
        # exclusion records the deliberate design, it does not weaken
        # any verdict guarantee — every verdict-feeding read is still
        # covered here.)
        BEST_EFFORT = {
            "spendRateWindow",
            "spendRateThreshold",
            "getSpendRate",
            "isCircuitBreakerTripped",
            "streamOf",
        }
        for name, sel in SELECTORS.items():
            if name in BEST_EFFORT:
                continue
            report = make_detector(FakeChain(malformed_on={sel})).run()
            self.assertEqual(report["verdict"], "UNKNOWN",
                             f"malformed {name} must fail closed")

    def test_malformed_defender_window_is_best_effort(self):
        # spendRateWindow is read only on the HALTED path, and its failure
        # is best-effort: the halt verdict stands, wait falls to 120 s.
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          malformed_on={SELECTORS["spendRateWindow"]})
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertEqual(report["recovery"]["waitSeconds"], 120)
        self.assertFalse(report["recovery"]["windowKnown"])

    def test_malformed_lengths(self):
        # 0 / 31 / 33 bytes for a 32-byte word; bool=2; bool high bits;
        # address with non-zero padding; non-hex returndata.
        variants = {
            "empty": "0x",
            "short31": "0x" + "00" * 31,
            "long33": "0x" + "00" * 33,
            "bool2": "0x" + "00" * 31 + "02",
            "bool_high": "0x" + "01" + "00" * 31,
            "addr_pad": "0x" + "01" + "00" * 11 + "aa" * 20,
            "nonhex": "0xzz",
            "no_prefix": "deadbeef",
        }
        for label, raw in variants.items():
            chain = FakeChain(raw_returns={SELECTORS["shortObserved"]: raw})
            report = make_detector(chain).run()
            self.assertEqual(report["verdict"], "UNKNOWN",
                             f"variant {label} must fail closed")

    def test_getblock_malformed(self):
        report = make_detector(FakeChain(getblock={})).run()  # no timestamp
        self.assertEqual(report["verdict"], "UNKNOWN")
        report = make_detector(FakeChain(getblock=["timestamp"])).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_getlogs_returns_dict_is_unknown(self):
        # eth_getLogs returning a non-list is caught -> UNKNOWN.
        chain = FakeChain(getlogs={"not": "a list"})
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_blocknumber_zero_hex_is_genesis_stale(self):
        # Block 0's timestamp is old relative to wall-clock -> STALE.
        chain = FakeChain(blocknumber="0x", block_timestamp=1000)
        det = GasPassDetector(rpc_url="http://fake:8545", paymaster=PAYMASTER,
                              chain_id=31337, transport=chain,
                              now_fn=lambda: 1000 + 3600)
        self.assertEqual(det.run()["verdict"], "STALE_OR_CHANGED")

    def test_defender_window_malformed_falls_back(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          defender_raw="0xdeadbeef")
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertEqual(report["recovery"]["waitSeconds"], 120)
        self.assertFalse(report["recovery"]["windowKnown"])

    def test_defender_window_zero_means_floor(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          defender_window=0)
        report = make_detector(chain).run()
        self.assertEqual(report["recovery"]["waitSeconds"], 120)
        self.assertTrue(report["recovery"]["windowKnown"])

    def test_defender_window_huge(self):
        chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15,
                          defender_window=2 ** 256 - 1)
        report = make_detector(chain).run()
        self.assertEqual(report["recovery"]["waitSeconds"], 2 ** 256 - 1)


class TestPassingEvents(unittest.TestCase):
    def test_all_three_fallback_events_flagged(self):
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase"),
                      fallback_log("StreamStipendExhaustionFallbackToBase"),
                      fallback_log("StreamDebitUnverifiedFallbackToBase")]
        report = make_detector(chain).run()
        self.assertTrue(report["attention"])
        counts = report["eventScan"]["counts"]
        self.assertEqual(counts["StreamPausedFallbackToBase"], 1)
        self.assertEqual(counts["StreamStipendExhaustionFallbackToBase"], 1)
        self.assertEqual(counts["StreamDebitUnverifiedFallbackToBase"], 1)

    def test_zero_stream_flagged_nonzero_not(self):
        chain = FakeChain()
        chain.logs = [spend_settled_log(0), spend_settled_log(10 ** 15)]
        report = make_detector(chain).run()
        self.assertTrue(report["attention"])
        self.assertEqual(report["eventScan"]["spendSettledZeroStream"], 1)

    def test_malformed_log_recorded_not_dropped(self):
        chain = FakeChain()
        bad = fallback_log("StreamPausedFallbackToBase")
        bad["data"] = "0x1234"
        chain.logs = [bad]
        report = make_detector(chain).run()
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)
        self.assertTrue(report["attention"])

    def test_malformed_log_variants_handled(self):
        # Wrong topic count / wrong data length / unknown topic0 -> malformed.
        unknown_topic = "0x" + "99" * 32
        variants = [
            {"topics": [EVENT_TOPICS["StreamPausedFallbackToBase"]],
             "data": "0x" + "00" * 32},
            {"topics": [EVENT_TOPICS["StreamPausedFallbackToBase"],
                        "0x" + "01" * 32, "0x" + "02" * 32],
             "data": "0x" + "00" * 32},
            {"topics": [EVENT_TOPICS["SpendSettled"],
                        "0x" + "01" * 32, "0x" + "02" * 32, "0x" + "03" * 32],
             "data": "0x" + "00" * 128},  # 4 words, need 5
            {"topics": [unknown_topic, "0x" + "01" * 32],
             "data": "0x" + "00" * 32},
            {"topics": [EVENT_TOPICS["StreamPausedFallbackToBase"],
                        "0x" + "01" * 32]},  # missing data key
        ]
        for i, entry in enumerate(variants):
            chain = FakeChain(logs=[entry])
            report = make_detector(chain).run()
            self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1,
                             f"variant {i} must be recorded malformed")
            self.assertTrue(report["attention"])

    def test_no_events_no_attention(self):
        report = make_detector(FakeChain()).run()
        self.assertFalse(report["attention"])

    def test_event_window_default_is_latest_minus_999(self):
        # Task D (8.5.29) D5-OBS-1 fix: the default window is 1,000 blocks
        # inclusive (span 999), NOT the old latest-1000 window (1,001
        # blocks inclusive), which the public RPC rejects with -32602.
        chain = FakeChain(block_number=5000)
        report = make_detector(chain).run()
        self.assertEqual(report["eventScan"]["fromBlock"], 4001)
        self.assertEqual(report["eventScan"]["toBlock"], 5000)

    def test_event_filter_pins_address_and_topics(self):
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase")]
        make_detector(chain).run()
        getlogs = [c for c in chain.calls if c[0] == "eth_getLogs"]
        self.assertEqual(len(getlogs), 1)
        filt = getlogs[0][1][0]
        self.assertEqual(filt["address"], PAYMASTER)
        self.assertEqual(
            set(filt["topics"][0]),
            set(EVENT_TOPICS.values())
            | {OBSERVABLE_TOPICS[n] for n in PAYMASTER_OBSERVABLE_NAMES})

    def test_paused_healthy_still_healthy(self):
        # Pins current behaviour (Finding 11): paused + healthy ledger
        # reports HEALTHY, exit 0. The paused flag is in identity only.
        chain = FakeChain(paused=True)
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertTrue(report["identity"]["paused"])
        code, _ = run_cli(chain)
        self.assertEqual(code, 0)


class TestPassingRecoveryMismatch(unittest.TestCase):
    def test_path_a_disagreement_blocks_amount(self):
        # Inject a 1-wei error into path A: plans must go UNVERIFIED and
        # the verdict must drop to UNKNOWN with no verified amount printed.
        orig_a = GasPassDetector._recovery_path_a

        @staticmethod
        def bad_a(s0, halt_bound, delta, mode):
            plan = orig_a(s0, halt_bound, delta, mode)
            plan["topUp"] += 1
            return plan
        GasPassDetector._recovery_path_a = bad_a
        try:
            chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15)
            report = make_detector(chain).run()
            self.assertEqual(report["verdict"], "UNKNOWN")
            plans = report["recovery"]["plans"]
            self.assertFalse(plans["low"]["verified"])
            self.assertFalse(plans["mid"]["verified"])
            self.assertIn("disagreement", plans["low"]["reason"])
            code, out = run_cli(chain, json_out=False)
            self.assertEqual(code, 3)
            self.assertNotIn("DUAL-PATH VERIFIED", out)
            self.assertIn("UNVERIFIED", out)
        finally:
            # C25-2 FIX (8.5.26 S4): restoring the bare function LOSES
            # the @staticmethod descriptor — the next recovery_plan call
            # then binds `self` as s0 and raises TypeError, polluting
            # every later test in the process (test_path_b errored in
            # full-suite runs but passed in isolation). Re-wrap it.
            GasPassDetector._recovery_path_a = staticmethod(orig_a)

    def test_path_b_disagreement_blocks_amount(self):
        orig_b = GasPassDetector._recovery_path_b

        @staticmethod
        def bad_b(s0, halt_bound, delta, mode):
            plan = orig_b(s0, halt_bound, delta, mode)
            plan["landing"] -= 1
            return plan
        GasPassDetector._recovery_path_b = bad_b
        try:
            chain = FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15)
            report = make_detector(chain).run()
            self.assertEqual(report["verdict"], "UNKNOWN")
            self.assertFalse(report["recovery"]["plans"]["low"]["verified"])
        finally:
            # C25-2 FIX (8.5.26 S4): as in test_path_a — restore the
            # @staticmethod descriptor, not the bare function, or the
            # next recovery_plan call binds `self` as s0 (test pollution).
            GasPassDetector._recovery_path_b = staticmethod(orig_b)


class TestPassingReadOnly(unittest.TestCase):
    def test_only_read_methods_called(self):
        # Across healthy, halted, bricked and event-heavy runs, the only
        # JSON-RPC methods ever issued are the six read methods.
        scenarios = [
            FakeChain(),
            FakeChain(expected=ETHER, live=ETHER - 70 * 10 ** 15),
            FakeChain(expected=ETHER, live=ETHER + DELTA + 1),
        ]
        scenarios[2].logs = [fallback_log("StreamPausedFallbackToBase"),
                             spend_settled_log(0)]
        for chain in scenarios:
            make_detector(chain).run()
            used = {m for m, _ in chain.calls}
            self.assertTrue(used <= READ_METHODS, f"write method seen: {used}")
            self.assertNotIn("eth_sendTransaction", used)
            self.assertNotIn("eth_sendRawTransaction", used)

    def test_no_write_strings_outside_docstring_and_steps(self):
        # Static check on the detector source (from the worktree copy):
        # send/signer/key strings may appear ONLY in the module docstring
        # (which states the guarantee) and in the printed operator steps
        # (instructions, never executed). No executable write path.
        # C25-2 FIX (8.5.26 S4): the old version asserted on the WHOLE
        # source, but the docstring it explicitly permits NAMES
        # eth_sendTransaction / eth_sendRawTransaction (lines 8-11 state
        # the grep contract), so the test failed on its own permitted
        # text. Strip the module docstring FIRST (ast-based, exact span
        # — no string-split heuristics), then assert on the remaining
        # code. The operator-step strings contain "depositTo" /
        # "rebaselineDeposit", which are NOT in the needle list, so no
        # further stripping is needed for the current needles.
        import ast
        path = os.path.join(DETECTOR_ROOT, "detector", "gaspass_detector.py")
        src = open(path).read()
        tree = ast.parse(src)
        doc_node = tree.body[0]
        assert isinstance(doc_node, ast.Expr) and isinstance(
            doc_node.value, ast.Constant) and isinstance(
            doc_node.value.value, str), "module docstring not found"
        code = "".join(src.splitlines(keepends=True)[doc_node.end_lineno:])
        for needle in ("eth_sendTransaction", "eth_sendRawTransaction",
                       "eth_sign", "personal_sign", "private_key",
                       "eth_account", "import web3", "import requests",
                       "Account.from_key", "send_transaction"):
            self.assertNotIn(needle, code, f"write path string present: {needle}")

    def test_keccak_vectors(self):
        self.assertEqual(
            keccak_256(b"").hex(),
            "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470")
        self.assertEqual(
            keccak_256(b"hello").hex(),
            "1c8aff950685c2ed4bc3174f3472287b56d9517b9c948127319a09a7a36deac8")
        # TODO (follow-up): add cast-computed vectors at the Keccak padding
        # boundaries (55/56 and 135/136 bytes) — generate with:
        #   cast keccak 0x$(python3 -c "print('61'*55)")
        #   cast keccak 0x$(python3 -c "print('61'*56)")
        #   cast keccak 0x$(python3 -c "print('61'*135)")
        #   cast keccak 0x$(python3 -c "print('61'*136)")

    def test_topics_match_cast_reference(self):
        for name, sig_topic in EXPECTED_TOPICS.items():
            self.assertEqual(EVENT_TOPICS[name], sig_topic)

    def test_paused_selector_is_known_oz_value(self):
        # paused() is the OpenZeppelin Pausable selector — cross-checks
        # the keccak implementation on a short input, independent of the
        # four event topics checked at import time.
        self.assertEqual(SELECTORS["paused"], "0x5c975abb")

    def test_strict_decoders(self):
        with self.assertRaises(Exception):
            _decode_uint(bytes.fromhex("deadbeef"), "test")
        with self.assertRaises(Exception):
            _decode_bool(bytes.fromhex("00" * 31 + "02"), "test")
        with self.assertRaises(Exception):
            _decode_address(bytes.fromhex("01" + "00" * 11 + "aa" * 20), "test")
        self.assertEqual(_decode_int(bytes.fromhex(i256(-12345)[2:]), "test"), -12345)


# ===========================================================================
# EXPECTED-FAIL tests — assert the DESIRED (fixed) behaviour for a Finding
# in ADVERSARIAL_RESULTS.md. Each is EXPECTED TO FAIL (or ERROR) on the
# current detector; the follow-up run must show exactly these failing and
# no others. A test that errors with TypeError/AttributeError instead of
# returning UNKNOWN is the finding reproducing, not a test bug.
# ===========================================================================
class TestExpectedFailCrashes(unittest.TestCase):
    """Finding 1: uncaught exceptions on malformed RPC/log payloads.
    The detector's core promise is 'every doubt path returns UNKNOWN or
    STALE_OR_CHANGED'. These inputs crash it (traceback, exit 1) instead."""

    def test_f1_log_entry_is_none(self):
        chain = FakeChain(logs=[None])
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_f1_log_entry_is_string(self):
        chain = FakeChain(logs=["0x1234"])
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_f1_log_entry_is_int(self):
        chain = FakeChain(logs=[42])
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_f1_log_topics_is_int(self):
        chain = FakeChain(logs=[{"topics": 123,
                                 "data": "0x" + "00" * 32}])
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_f1_log_topic0_is_int(self):
        chain = FakeChain(logs=[{"topics": [12345, "0x" + "01" * 32],
                                 "data": "0x" + "00" * 32}])
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_f1_rpc_payload_null(self):
        client = RpcClient("http://fake:8545")
        with FakeHTTP(raw_body=b"null"):
            with self.assertRaises((RpcError, MalformedResponse)):
                client.call("eth_chainId", [])

    def test_f1_rpc_payload_number(self):
        client = RpcClient("http://fake:8545")
        with FakeHTTP(raw_body=b"123"):
            with self.assertRaises((RpcError, MalformedResponse)):
                client.call("eth_chainId", [])

    def test_f1_rpc_payload_string_result(self):
        # A JSON string containing "result": the `in` checks pass as
        # substring tests, then payload["result"] raises TypeError.
        client = RpcClient("http://fake:8545")
        with FakeHTTP(raw_body=b'"result"'):
            with self.assertRaises((RpcError, MalformedResponse)):
                client.call("eth_chainId", [])

    def test_f1_rpc_payload_bool(self):
        client = RpcClient("http://fake:8545")
        with FakeHTTP(raw_body=b"true"):
            with self.assertRaises((RpcError, MalformedResponse)):
                client.call("eth_chainId", [])

    def test_f1_crash_exit_code_is_not_usage_error(self):
        # Desired: a crashing run must surface as UNKNOWN (exit 3), never
        # as exit 1 ("usage error"). Currently main() propagates the
        # exception and the process exits 1 with a traceback.
        chain = FakeChain(logs=[None])
        code, out = run_cli(chain)
        self.assertEqual(code, 3)
        self.assertEqual(json.loads(out)["verdict"], "UNKNOWN")

    def test_f1b_topic_lengths_not_validated(self):
        # A SpendSettled log whose indexed topics are the wrong length is
        # decoded as-is (garbage policyId/user) instead of malformed.
        # Desired: topic length validation -> malformed record.
        bad = spend_settled_log(0)
        bad["topics"][1] = "0x12"              # policyId: 1 byte, not 32
        bad["topics"][2] = "0x34"              # user: 1 byte, not 32
        chain = FakeChain(logs=[bad])
        report = make_detector(chain).run()
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)


class TestExpectedFailAttention(unittest.TestCase):
    """Findings 2/3/4/6: attention-only design and its consequences."""

    def test_f2_fallback_storm_exits_nonzero(self):
        # 100 fallback events + healthy ledger. Desired: a storm must NOT
        # exit 0 (the documented exit-code contract is "for cron /
        # alerting"). Currently: verdict HEALTHY, exit 0, attention=True.
        chain = FakeChain()
        chain.logs = [fallback_log("StreamPausedFallbackToBase",
                                   stream_id="0x" + "%064x" % i)
                      for i in range(100)]
        report = make_detector(chain).run()
        self.assertTrue(report["attention"])
        code, out = run_cli(chain)
        self.assertNotEqual(code, 0, "fallback storm must not exit 0")

    def test_f3_unshipped_events_have_no_onchain_definition(self):
        # Two of the three watched fallback events are defined NOWHERE in
        # contracts/ at HEAD — they exist only in the (unmerged) 8.5.24
        # design. Desired: both events defined + emitted in the shipped
        # contracts, or the watch explicitly marked forward-looking.
        contracts_dir = os.path.join(WORKTREE, "contracts")
        found = []
        for fname in os.listdir(contracts_dir):
            if not fname.endswith(".sol"):
                continue
            src = open(os.path.join(contracts_dir, fname)).read()
            for ev in ("StreamStipendExhaustionFallbackToBase",
                       "StreamDebitUnverifiedFallbackToBase"):
                if f"event {ev}" in src:
                    found.append((fname, ev))
        self.assertEqual(
            sorted(set(ev for _, ev in found)),
            ["StreamDebitUnverifiedFallbackToBase",
             "StreamStipendExhaustionFallbackToBase"],
            "both R2-10 fallback events must be defined in shipped contracts")

    def test_f4_revocation_settlement_is_watched(self):
        # SpendSettledAfterRevoke IS emitted by the real contracts
        # (GasPassPaymasterLib: policy inactive / authorization revoked /
        # entitlement invalid) but the detector ignores it entirely.
        # Desired: counted and flagged like the other detection signals.
        topic = "0x" + keccak_256(
            b"SpendSettledAfterRevoke(bytes32,address,bytes32,string)").hex()
        log = {"topics": [topic, POLICY_ID, "0x" + "00" * 12 + "dd" * 20,
                          "0x" + "aa" * 32],
               "data": "0x" + (32).to_bytes(32, "big").hex()
                       + (15).to_bytes(32, "big").hex()
                       + b"policy inactive".ljust(32, b"\x00").hex(),
               "blockNumber": "0x64",
               "transactionHash": "0x" + "ff" * 32}
        chain = FakeChain(logs=[log])
        report = make_detector(chain).run()
        counts = report["eventScan"]["counts"]
        self.assertIn("SpendSettledAfterRevoke", counts)
        self.assertEqual(counts["SpendSettledAfterRevoke"], 1)
        self.assertTrue(report["attention"])

    def test_f6_foreign_policy_events_not_counted(self):
        # Events for a DIFFERENT policy are counted as attention for this
        # unit. Desired: only bound-policy events count (or foreign ones
        # reported separately).
        chain = FakeChain()
        chain.logs = [spend_settled_log(0, policy_id=OTHER_POLICY_ID)]
        report = make_detector(chain).run()
        self.assertFalse(report["attention"],
                         "foreign-policy events must not flag this unit")


class TestExpectedFailConfig(unittest.TestCase):
    """Findings 7/8/9: cross-implementation and config gaps."""

    def test_f7_mid_diverges_when_delta_gt_halt_odd(self):
        # H - delta = -1 wei (odd, negative): Python floor division gives
        # landing -1; Solidity truncating division gives 0. The two
        # independent paths must agree EXACTLY, so the Python mid plan
        # must match the Solidity value (0), not -1.
        # C25-2 FIX, same class as the mid-even fix (8.5.26 S4): the old
        # values (H=100, delta=101) made the mid plan UNVERIFIABLE via
        # the 0.0005-ether margin gate, so the test failed on the margin
        # gate instead of isolating the floor/trunc divergence.
        # Realistic H/delta keep the landing far from the band edges, so
        # the test now fails (as an expected-fail) ONLY on the -1 vs 0
        # divergence it is meant to demonstrate.
        d = make_detector(FakeChain())
        plans = d.recovery_plan(10 ** 18, 60 * 10 ** 15, 60 * 10 ** 15 + 1)
        self.assertTrue(plans["mid"]["verified"])
        self.assertEqual(plans["mid"]["landing"], 0)

    def test_f8_registry_without_code_rejected(self):
        # identify() never code-checks registry (or streamController).
        # A paymaster bound to an EOA registry is misconfigured, not safe.
        report = make_detector(FakeChain(code_empty_for={REGISTRY})).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_f8_stream_controller_without_code_rejected(self):
        report = make_detector(FakeChain(code_empty_for={STREAM_CTRL})).run()
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_f9_future_block_timestamp_rejected(self):
        # A block timestamp 1h in the FUTURE passes the age check (age is
        # negative). Desired: future timestamps are suspicious -> stale.
        chain = FakeChain()
        det = GasPassDetector(rpc_url="http://fake:8545", paymaster=PAYMASTER,
                              chain_id=31337, transport=chain,
                              now_fn=lambda: chain.block_timestamp - 3600)
        self.assertEqual(det.run()["verdict"], "STALE_OR_CHANGED")


class TestPassingReorg(unittest.TestCase):
    """Finding 10: no reorg handling. These PIN the current behaviour —
    they document the hole; they do not assert a fix (the fix is
    block-hash pinning, an owner decision)."""

    def test_reorg_same_values_undetectable(self):
        # The pinned block is rewritten by a reorg between the block read
        # and the calls, but the new fork has IDENTICAL values. The
        # detector reports HEALTHY with no signal at all — and the report
        # contains no block hash, so nothing downstream can tell either.
        chain = FakeChain(fork_on_calls=(ETHER, ETHER))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertNotIn("pinnedBlockHash", report)
        self.assertFalse(report["stateMovedBetweenReads"])

    def test_reorg_timestamp_and_values_come_from_different_forks(self):
        # The reorg hole, made observable: the timestamp check reads fork
        # A's block 100 (fresh), but every pinned eth_call at tag "0x64"
        # executes against fork B's block 100 (different values). The
        # report's pinnedBlockTimestamp is fork A's, the snapshot values
        # are fork B's — and NOTHING in the report records which fork the
        # values came from (no block hash anywhere). The detector cannot
        # tell its "fresh" timestamp and its values describe different
        # blocks; it reports HEALTHY with no signal.
        chain = FakeChain(block_timestamp=int(time.time()),
                          fork_on_calls=(ETHER, ETHER - 10 ** 14))
        report = make_detector(chain).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(report["pinnedBlockTimestamp"], chain.block_timestamp)
        self.assertEqual(report["snapshotPinned"]["liveDeposit"],
                         ETHER - 10 ** 14)  # fork B values, fork A timestamp
        self.assertNotIn("pinnedBlockHash", report)
        self.assertFalse(report["stateMovedBetweenReads"])

    def test_no_block_hash_ever_requested(self):
        chain = FakeChain()
        make_detector(chain).run()
        for method, params in chain.calls:
            if method == "eth_getBlockByNumber":
                # Only the block number + timestamp are consumed; the hash
                # returned by the node is never read or stored.
                self.assertEqual(params, [hex(100), False])


if __name__ == "__main__":
    unittest.main(verbosity=2)
