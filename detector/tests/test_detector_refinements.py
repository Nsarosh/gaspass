#!/usr/bin/env python3
"""Detector refinements — Phase 8.5.29, Sergeant 4 (Task D).

Covers, against the isolated refined candidate in ~/workspace/8529-refined/:
  * D5-OBS-1 FIX: the default scan window is 1,000 blocks inclusive
    (span 999), never the old 1,001-block window the public RPC rejects
    with -32602; every eth_getLogs the detector issues is split into
    chunks of span <= 999 (regression: a 1,001-block default-range
    request is split, never sent as one request).
  * PAGINATION: paginated log fetching covers the requested range with
    no gaps and no double-counted logs — overlapping pages deduped,
    adjacent pages continuous, out-of-order delivery re-ordered.
  * UNKNOWN SEMANTICS preserved: malformed logs / RPC failures land
    UNKNOWN (exit 3), never SAFE, never a crash — including when the
    failure hits a later pagination chunk.
  * UOE MONITOR (8.5.28 S5 gap analysis, integrated as a separate
    DEFAULT-OFF capability): strict decode, window splitting, reconcile
    diagnostics, and the hard rules — no verdict reclassification, no
    storm-count contamination, no alert class, no exit code of its own.
    Live decoding stays INCONCLUSIVE (no live proof is claimed here).

Run:  python3 tests/test_detector_refinements.py -v   (from the worktree root)
  or: python3 -m unittest discover -s tests -v
"""

import ast
import json
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests_adversarial"))

from test_detector import (  # noqa: E402
    ENTRYPOINT,
    FakeChain,
    PAYMASTER,
    POLICY_ID,
    fallback_log,
    make_detector,
    spend_settled_log,
)
from test_adversarial import READ_METHODS, run_cli  # noqa: E402
from detector.gaspass_detector import (  # noqa: E402
    DEFAULT_SCAN_BLOCKS,
    EVENT_TOPICS,
    LIVE_ENTRYPOINT,
    MAX_LOG_SPAN,
    UOE_EXPECTED_TOPIC,
    UOE_TOPIC,
    GasPassDetector,
    MalformedResponse,
    RpcClient,
    RpcError,
    main as detector_main,
    _decode_user_operation_event,
)
from keccak import keccak_256  # noqa: E402

ZERO_ADDR = "0x" + "00" * 20
TOPIC_TRANSFER = ("0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef")
SENDER = "0x1111111111111111111111111111111111111111"
UOE_PAYMASTER = "0x2222222222222222222222222222222222222222"
USER_OP_HASH = "0x" + "11" * 32


def _addr_word(addr: str) -> str:
    return "0x" + "00" * 12 + addr[2:]


def _word(n: int) -> bytes:
    return n.to_bytes(32, "big")


def uoe_log(nonce=7, success=True, actual_gas_cost=123456789012345678,
            actual_gas_used=250000, user_op_hash=USER_OP_HASH,
            sender=SENDER, paymaster=UOE_PAYMASTER, block_number=0x64,
            log_index=0x0, tx_hash="0x" + "ff" * 32):
    """Build one well-formed UserOperationEvent log (8.5.27 fixture layout)."""
    data = b"".join([
        _word(nonce),
        _word(1 if success else 0),
        _word(actual_gas_cost),
        _word(actual_gas_used),
    ])
    return {
        "topics": [UOE_TOPIC, user_op_hash, _addr_word(sender),
                   _addr_word(paymaster)],
        "data": "0x" + data.hex(),
        "blockNumber": hex(block_number),
        "transactionHash": tx_hash,
        "logIndex": hex(log_index),
        "address": LIVE_ENTRYPOINT,
    }


def v2_victim_uoe_log():
    """The real 8.5.27 local-emission V2 victim UOE values (synthetic log
    carrying the real decoded values; userOpHash middle bytes are
    reconstructed — only its recorded prefix/suffix are asserted here)."""
    return uoe_log(
        nonce=1, success=True,
        actual_gas_cost=637430000000000, actual_gas_used=637430,
        user_op_hash="0xbae22ce2" + "ab" * 24 + "0030ab76",
        sender="0xd6bbde9174b1cdaa358d2cf4d57d1a9f7178fbff",
        paymaster="0xc7183455a4c133ae270771860664b6b7ec320bb1",
        block_number=0x64, log_index=0x1,
    )


def v2_trigger_uoe_log():
    """The real 8.5.27 local-emission V2 trigger UOE: zero paymaster
    (no paymaster) is VALID and must decode, never be malformed."""
    return uoe_log(
        nonce=0, success=True,
        actual_gas_cost=151716000000000, actual_gas_used=151716,
        user_op_hash="0xf6dd0404" + "cd" * 25 + "09de74",
        sender="0xd6bbde9174b1cdaa358d2cf4d57d1a9f7178fbff",
        paymaster=ZERO_ADDR,
        block_number=0x64, log_index=0x0,
    )


def fallback_log_at(block: int, index: int = 0):
    """One fallback log at a given block, with a unique streamId."""
    log = fallback_log("StreamPausedFallbackToBase",
                       stream_id="0x" + block.to_bytes(32, "big").hex())
    log["blockNumber"] = hex(block)
    log["logIndex"] = hex(index)
    log["transactionHash"] = "0x" + ("%064x" % block)
    return log


def _getlogs_calls(chain):
    return [c for c in chain.calls if c[0] == "eth_getLogs"]


def _spans(chain):
    spans = []
    for _, params in _getlogs_calls(chain):
        f = params[0]
        spans.append((int(f["fromBlock"], 16), int(f["toBlock"], 16)))
    return spans


class WindowedChain(FakeChain):
    """Range-aware FakeChain: eth_getLogs answers per requested window.

    pool / uoe_pool hold the logs; each eth_getLogs returns only the logs
    whose blockNumber falls in the requested window (optionally widened
    by overlap_blocks, to simulate overlapping pages, or reversed, to
    simulate out-of-order delivery). Other methods delegate to FakeChain.
    fail_on_getlogs_call / non_list_on_getlogs_call / raise_on_getlogs_call
    (a (call_no, exception) pair) simulate RPC failures on a chosen
    chunk — the Nth eth_getLogs call overall, across both scans."""

    def __init__(self, *args, overlap_blocks=0, reverse_pages=False,
                 fail_on_getlogs_call=None, non_list_on_getlogs_call=None,
                 raise_on_getlogs_call=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.overlap_blocks = overlap_blocks
        self.reverse_pages = reverse_pages
        self.fail_on_getlogs_call = fail_on_getlogs_call
        self.non_list_on_getlogs_call = non_list_on_getlogs_call
        self.raise_on_getlogs_call = raise_on_getlogs_call
        self.getlogs_calls = 0
        self.pool = []
        self.uoe_pool = []

    def __call__(self, method, params):
        if method != "eth_getLogs":
            return super().__call__(method, params)
        self.getlogs_calls += 1
        self.calls.append((method, params))
        if self.fail_on_getlogs_call == self.getlogs_calls:
            raise RpcError(
                f"fake: eth_getLogs failed on chunk {self.getlogs_calls}")
        if (self.raise_on_getlogs_call
                and self.raise_on_getlogs_call[0] == self.getlogs_calls):
            raise self.raise_on_getlogs_call[1]
        if self.non_list_on_getlogs_call == self.getlogs_calls:
            return {"not": "a list"}
        filt = params[0]
        source = (self.uoe_pool if filt.get("topics") == [UOE_TOPIC]
                  else self.pool)
        lo = int(filt["fromBlock"], 16) - self.overlap_blocks
        hi = int(filt["toBlock"], 16)
        out = []
        for e in source:
            if not isinstance(e, dict):
                # Cannot filter a non-object by block: return it so the
                # decoder records it malformed (never silently dropped).
                out.append(e)
            elif (isinstance(e.get("blockNumber"), str)
                    and lo <= int(e["blockNumber"], 16) <= hi):
                out.append(e)
        if self.reverse_pages:
            out = list(reversed(out))
        return out


def halted_chain(**kwargs):
    kwargs.setdefault("expected", 10 ** 18)
    kwargs.setdefault("live", 10 ** 18 - 70 * 10 ** 15)
    return WindowedChain(**kwargs)


def bricked_chain(**kwargs):
    kwargs.setdefault("expected", 10 ** 18)
    kwargs.setdefault("live", 10 ** 18 + 10 ** 15 + 1)
    return WindowedChain(**kwargs)


# ===========================================================================
# D5-OBS-1: window cap + range splitting
# ===========================================================================
class TestSplitRange(unittest.TestCase):
    def test_single_block_is_one_chunk(self):
        self.assertEqual(GasPassDetector._split_range(500, 500), [(500, 500)])

    def test_exactly_1000_blocks_is_one_chunk_span_999(self):
        chunks = GasPassDetector._split_range(0, 999)
        self.assertEqual(chunks, [(0, 999)])
        self.assertEqual(chunks[0][1] - chunks[0][0], 999)

    def test_1001_blocks_split_into_two(self):
        self.assertEqual(GasPassDetector._split_range(0, 1000),
                         [(0, 999), (1000, 1000)])

    def test_2501_blocks_split_into_three(self):
        self.assertEqual(GasPassDetector._split_range(0, 2500),
                         [(0, 999), (1000, 1999), (2000, 2500)])

    def test_inverted_range_yields_no_chunks(self):
        # _split_range itself still tiles to nothing; run() rejects
        # the inverted range as UNKNOWN before scanning
        # (test_inverted_or_negative_range_is_unknown_not_healthy).
        self.assertEqual(GasPassDetector._split_range(200, 100), [])

    def test_chunks_tile_without_gaps_or_overlaps(self):
        for start, end in ((0, 0), (0, 999), (0, 1000), (0, 2500),
                           (4001, 5000), (123, 9876), (0, 5000)):
            chunks = GasPassDetector._split_range(start, end)
            self.assertTrue(all(b - a <= MAX_LOG_SPAN for a, b in chunks),
                            f"oversize chunk in {chunks}")
            covered = []
            for a, b in chunks:
                covered.extend(range(a, b + 1))
            self.assertEqual(covered, list(range(start, end + 1)),
                             f"gap/overlap in {chunks}")
            for i in range(len(chunks) - 1):
                self.assertEqual(chunks[i + 1][0], chunks[i][1] + 1,
                                 f"chunks not adjacent in {chunks}")


class TestDefaultWindowD5Obs1(unittest.TestCase):
    def test_default_window_is_1000_blocks_span_999(self):
        # D5-OBS-1 regression: the old default (4000..5000, span 1000,
        # 1,001 blocks inclusive) was rejected by the RPC with -32602.
        chain = WindowedChain(block_number=5000)
        report = make_detector(chain).run()
        self.assertEqual(report["eventScan"]["fromBlock"], 4001)
        self.assertEqual(report["eventScan"]["toBlock"], 5000)
        spans = _spans(chain)
        self.assertEqual(len(spans), 1)
        self.assertEqual(spans[0], (4001, 5000))
        self.assertEqual(spans[0][1] - spans[0][0], MAX_LOG_SPAN)

    def test_default_window_at_genesis_clamps_to_zero(self):
        chain = WindowedChain(block_number=100)
        report = make_detector(chain).run()
        self.assertEqual(report["eventScan"]["fromBlock"], 0)
        self.assertEqual(report["eventScan"]["toBlock"], 100)
        self.assertEqual(_spans(chain), [(0, 100)])

    def test_explicit_1001_block_range_is_split_not_sent_whole(self):
        chain = WindowedChain(block_number=5000)
        report = make_detector(chain).run(from_block=0, to_block=1000)
        spans = _spans(chain)
        self.assertEqual(spans, [(0, 999), (1000, 1000)])
        self.assertEqual(report["eventScan"]["fromBlock"], 0)
        self.assertEqual(report["eventScan"]["toBlock"], 1000)

    def test_explicit_2501_block_range_split_into_three_contiguous(self):
        chain = WindowedChain(block_number=5000)
        make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(_spans(chain),
                         [(0, 999), (1000, 1999), (2000, 2500)])

    def test_no_request_ever_exceeds_span_999(self):
        for start, end in ((0, 999), (0, 1000), (0, 2500), (0, 5000),
                           (4001, 5000), (0, 9999)):
            chain = WindowedChain(block_number=10000)
            make_detector(chain).run(from_block=start, to_block=end)
            for a, b in _spans(chain):
                self.assertLessEqual(b - a, MAX_LOG_SPAN,
                                     f"oversize request [{a}, {b}]")

    def test_inverted_or_negative_range_is_unknown_not_healthy(self):
        # Bug-hunt 2026-12-16 10:30: an inverted range used to scan
        # nothing and still report HEALTHY on the empty window.
        # Fail closed: UNKNOWN, no crash.
        for kwargs in ({"from_block": 200, "to_block": 100},
                       {"from_block": -5, "to_block": 100},
                       {"from_block": 0, "to_block": -1},
                       {"from_block": 10 ** 9}):
            chain = WindowedChain()
            report = make_detector(chain).run(**kwargs)
            self.assertEqual(report["verdict"], "UNKNOWN", kwargs)

    def test_future_to_block_is_unknown_not_healthy(self):
        # Bug-hunt round 2 2026-12-16: an explicit to_block beyond
        # the latest head claimed a window including unmined blocks;
        # RPCs that silently cap at head would let the report claim
        # the tail was scanned. Fail closed: UNKNOWN.
        chain = WindowedChain(block_number=5000)
        report = make_detector(chain).run(from_block=4000, to_block=5001)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertTrue(any("beyond latest block" in r
                            for r in report["reasons"]))

    def test_bad_chain_id_and_block_age_are_usage_errors(self):
        # Bug-hunt 2026-12-16 10:30: chain_id=True passed as chain 1;
        # NaN/inf/<=0 max_block_age disabled staleness checks.
        import math
        for kwargs in ({"chain_id": True}, {"chain_id": 0},
                       {"chain_id": -1}, {"chain_id": "688689"},
                       {"max_block_age_seconds": math.nan},
                       {"max_block_age_seconds": math.inf},
                       {"max_block_age_seconds": 0},
                       {"max_block_age_seconds": -5},
                       {"max_block_age_seconds": True}):
            with self.assertRaises(ValueError, msg=str(kwargs)):
                GasPassDetector(rpc_url="http://fake:8545",
                                paymaster=PAYMASTER, **kwargs)


# ===========================================================================
# Pagination: continuity, deduplication, ordering, chunk failures
# ===========================================================================
class TestPagination(unittest.TestCase):
    def test_overlapping_pages_deduped(self):
        # The transport re-delivers the boundary block on every page
        # (overlap_blocks=1): each chunk's first block repeats the
        # previous chunk's last block. Each log must count exactly once.
        chain = WindowedChain(block_number=5000, overlap_blocks=1)
        chain.pool = [fallback_log_at(b) for b in range(0, 2501)]
        report = make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(
            report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 2501)
        self.assertEqual(report["storm"]["count"], 2501)
        self.assertEqual(report["verdict"], "HEALTHY")

    def test_adjacent_pages_continuous_no_gaps(self):
        chain = WindowedChain(block_number=5000)
        chain.pool = [fallback_log_at(b) for b in range(0, 2000)]
        report = make_detector(chain).run(from_block=0, to_block=1999)
        got = {e["streamId"] for e in
               report["events"]["StreamPausedFallbackToBase"]}
        want = {"0x" + b.to_bytes(32, "big").hex() for b in range(0, 2000)}
        self.assertEqual(got, want)
        self.assertEqual(len(got), 2000)

    def test_out_of_order_delivery_reordered_by_block(self):
        chain = WindowedChain(block_number=5000, reverse_pages=True)
        chain.pool = [fallback_log_at(b) for b in range(0, 2000)]
        report = make_detector(chain).run(from_block=0, to_block=1999)
        blocks = [int(e["blockNumber"], 16) for e in
                  report["events"]["StreamPausedFallbackToBase"]]
        self.assertEqual(blocks, sorted(blocks))
        self.assertEqual(blocks, list(range(0, 2000)))

    def test_duplicate_log_inside_one_page_collapses(self):
        chain = WindowedChain(block_number=5000)
        dup = fallback_log_at(42)
        chain.pool = [dup, dict(dup), fallback_log_at(43)]
        report = make_detector(chain).run(from_block=0, to_block=100)
        self.assertEqual(
            report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 2)

    def test_identical_logs_without_log_index_never_deduped(self):
        # Pinned rule (8.5.26 S4 test_duplicate_identical_logs_counted_
        # no_dedup): byte-identical logs WITHOUT on-chain identity count
        # as separate signals — fail-loud by design. A range-aware
        # transport returns the 10 identical logs only in the chunk
        # whose window contains their block; pagination must count all
        # 10, never collapse them.
        chain = WindowedChain(block_number=5000)
        chain.pool = [fallback_log("StreamPausedFallbackToBase")] * 10
        report = make_detector(chain, storm_alert=True).run(
            from_block=0, to_block=2500)
        self.assertEqual(report["storm"]["count"], 10)
        self.assertTrue(report["storm"]["detected"])
        self.assertEqual(
            report["eventScan"]["counts"]["StreamPausedFallbackToBase"], 10)

    def test_mid_scan_transport_failure_is_unknown(self):
        chain = WindowedChain(block_number=5000, fail_on_getlogs_call=2)
        chain.pool = [fallback_log_at(b) for b in range(0, 2501)]
        report = make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(report["verdict"], "UNKNOWN")
        # Fresh counter for the CLI run: the injection fires on the Nth
        # eth_getLogs call of a run, and the first run already consumed
        # calls 1-3.
        chain.getlogs_calls = 0
        code, out = run_cli(chain, extra=("--from-block", "0",
                                          "--to-block", "2500"))
        self.assertEqual(code, 3)
        self.assertEqual(json.loads(out)["verdict"], "UNKNOWN")

    def test_non_list_page_is_unknown(self):
        chain = WindowedChain(block_number=5000, non_list_on_getlogs_call=1)
        report = make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_timeout_on_second_chunk_is_unknown(self):
        chain = WindowedChain(
            block_number=5000,
            raise_on_getlogs_call=(2, TimeoutError("fake: RPC timed out")))
        report = make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertNotEqual(report["verdict"], "HEALTHY")

    def test_empty_wide_range_is_healthy(self):
        chain = WindowedChain(block_number=10000)
        report = make_detector(chain).run(from_block=0, to_block=5000)
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertEqual(len(_spans(chain)), 6)  # 5001 blocks -> 6 chunks

    def test_malformed_log_in_second_chunk_demotes(self):
        chain = WindowedChain(block_number=5000)
        bad = fallback_log_at(1500)
        bad["data"] = "0x" + "00" * 31  # 31 bytes, want 32
        chain.pool = [fallback_log_at(10), bad]
        report = make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_unknown_topic0_in_second_chunk_is_malformed(self):
        chain = WindowedChain(block_number=5000)
        unknown = fallback_log_at(1500)
        unknown["topics"] = ["0x" + "ab" * 32, unknown["topics"][1]]
        chain.pool = [fallback_log_at(10), unknown]
        report = make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(len(report["eventScan"]["malformedLogs"]), 1)
        self.assertIn("unknown event signature",
                      report["eventScan"]["malformedLogs"][0]["reason"])
        self.assertEqual(report["verdict"], "UNKNOWN")


# ===========================================================================
# UOE decode (strict, prototype-parity)
# ===========================================================================
class TestUoeDecode(unittest.TestCase):
    def test_topic_matches_cast(self):
        # Same import-time cross-check the module performs, asserted
        # explicitly: the topic0 must be the cast 1.10.1 value.
        self.assertEqual(UOE_TOPIC, UOE_EXPECTED_TOPIC)
        self.assertEqual(
            "0x" + keccak_256(
                b"UserOperationEvent(bytes32,address,address,uint256,"
                b"bool,uint256,uint256)").hex(),
            UOE_EXPECTED_TOPIC)

    def test_valid_log_decodes(self):
        d = _decode_user_operation_event(uoe_log())
        self.assertEqual(d["userOpHash"], USER_OP_HASH)
        self.assertEqual(d["sender"], SENDER)
        self.assertEqual(d["paymaster"], UOE_PAYMASTER)
        self.assertEqual(d["nonce"], 7)
        self.assertIs(d["success"], True)
        self.assertEqual(d["actualGasCost"], 123456789012345678)
        self.assertEqual(d["actualGasUsed"], 250000)

    def test_zero_paymaster_is_valid_not_malformed(self):
        # 8.5.27 V2 trigger op: paymaster = 0x000...000 means "no
        # paymaster" and must decode, never be treated as malformed.
        d = _decode_user_operation_event(v2_trigger_uoe_log())
        self.assertEqual(d["paymaster"], ZERO_ADDR)
        self.assertEqual(d["actualGasCost"], 151716000000000)
        self.assertEqual(d["actualGasUsed"], 151716)
        self.assertEqual(d["nonce"], 0)

    def test_v2_victim_real_values(self):
        d = _decode_user_operation_event(v2_victim_uoe_log())
        self.assertTrue(d["userOpHash"].startswith("0xbae22ce2"))
        self.assertTrue(d["userOpHash"].endswith("0030ab76"))
        self.assertEqual(d["paymaster"],
                         "0xc7183455a4c133ae270771860664b6b7ec320bb1")
        self.assertEqual(d["nonce"], 1)
        self.assertEqual(d["actualGasCost"], 637430000000000)
        self.assertEqual(d["actualGasUsed"], 637430)

    def test_malformed_classes(self):
        cases = []

        def _mut(fn):
            log = uoe_log()
            fn(log)
            return log

        cases.append(("truncated data 96B", _mut(
            lambda l: l.update(data="0x" + "00" * 96))))
        cases.append(("extra data word 160B", _mut(
            lambda l: l.update(data=l["data"] + "00" * 32))))
        cases.append(("3 topics", _mut(
            lambda l: l.update(topics=l["topics"][:3]))))
        cases.append(("5 topics", _mut(
            lambda l: l.update(topics=l["topics"] + [USER_OP_HASH]))))
        cases.append(("wrong topic0 Transfer", _mut(
            lambda l: l["topics"].__setitem__(0, TOPIC_TRANSFER))))
        cases.append(("success word 2", _mut(
            lambda l: l.update(data="0x" + (
                _word(7) + _word(2) + _word(1) + _word(1)).hex()))))
        cases.append(("sender non-zero padding", _mut(
            lambda l: l["topics"].__setitem__(2, "0x" + "ff" + "11" * 31))))
        cases.append(("paymaster non-zero padding", _mut(
            lambda l: l["topics"].__setitem__(3, "0x" + "ff" + "22" * 31))))
        cases.append(("short topic word", _mut(
            lambda l: l["topics"].__setitem__(1, "0x12"))))
        cases.append(("non-hex data", _mut(
            lambda l: l.update(data="0xZZZ"))))
        cases.append(("missing data", _mut(lambda l: l.pop("data"))))
        cases.append(("missing topics", _mut(lambda l: l.pop("topics"))))
        cases.append(("empty topics", _mut(
            lambda l: l.update(topics=[]))))
        cases.append(("topics not a list", _mut(
            lambda l: l.update(topics="not-a-list"))))
        cases.append(("non-dict entry", "not-a-dict"))
        cases.append(("null entry", None))
        cases.append(("int entry", 42))
        for label, log in cases:
            with self.assertRaises(MalformedResponse, msg=label):
                _decode_user_operation_event(log)

    def test_scan_uoe_mixed_logs(self):
        chain = WindowedChain(block_number=500)
        bad_data = uoe_log(block_number=150, log_index=1)
        bad_data["data"] = "0x" + "00" * 96
        transfer = {"address": "0x3333333333333333333333333333333333333333",
                    "topics": [TOPIC_TRANSFER], "data": "0x",
                    "blockNumber": "0x96", "transactionHash": "0x" + "77" * 32,
                    "logIndex": "0x2"}
        chain.uoe_pool = [uoe_log(block_number=100, log_index=0),
                          bad_data, transfer, None]
        det = make_detector(chain)
        out = det.scan_uoe(100, 200, entrypoint=LIVE_ENTRYPOINT)
        self.assertEqual(len(out["events"]), 1)
        self.assertEqual(out["events"][0]["nonce"], 7)
        self.assertEqual(len(out["malformed"]), 3)
        filt = [c for c in chain.calls if c[0] == "eth_getLogs"][0][1][0]
        self.assertEqual(filt["address"], LIVE_ENTRYPOINT)
        self.assertEqual(filt["topics"], [UOE_TOPIC])

    def test_scan_uoe_window_split(self):
        chain = WindowedChain(block_number=5000)
        chain.uoe_pool = [uoe_log(block_number=b, log_index=0)
                          for b in (10, 1500, 2400)]
        det = make_detector(chain)
        out = det.scan_uoe(0, 2500, entrypoint=LIVE_ENTRYPOINT)
        self.assertEqual(len(out["events"]), 3)
        uoe_calls = [c for c in chain.calls
                     if c[0] == "eth_getLogs"
                     and c[1][0].get("topics") == [UOE_TOPIC]]
        self.assertEqual(len(uoe_calls), 3)
        for _, params in uoe_calls:
            f = params[0]
            self.assertLessEqual(int(f["toBlock"], 16) - int(f["fromBlock"], 16),
                                MAX_LOG_SPAN)


# ===========================================================================
# UOE reconcile (diagnostic only)
# ===========================================================================
class TestUoeReconcile(unittest.TestCase):
    def _v2_pair(self):
        uoe = _decode_user_operation_event(v2_victim_uoe_log())
        settled = spend_settled_log(
            0, base_portion=920155000000000,
            policy_id=POLICY_ID)
        # Rebuild the SpendSettled data words to the V2 pair values:
        # actualGasCost 700,000,000,000,000; reserve 220,155,000,000,000.
        data = b"".join([
            (1).to_bytes(32, "big"),
            (700000000000000).to_bytes(32, "big"),
            (0).to_bytes(32, "big"),
            (920155000000000).to_bytes(32, "big"),
            (220155000000000).to_bytes(32, "big"),
        ])
        settled["data"] = "0x" + data.hex()
        settled["topics"][3] = uoe["userOpHash"]
        # Decode through the detector's own scan path for fidelity.
        chain = FakeChain()
        chain.logs = [settled]
        det = make_detector(chain)
        decoded = det.scan_events(0, 100)["events"]["SpendSettled"]
        self.assertEqual(len(decoded), 1)
        return uoe, decoded[0]

    def test_v2_divergence_delta_exact(self):
        uoe, settled = self._v2_pair()
        diags = GasPassDetector.reconcile_uoe([uoe], [settled])
        self.assertEqual(len(diags), 1)
        d = diags[0]
        self.assertEqual(d["type"], "SETTLED_UOE_DIVERGENCE")
        self.assertEqual(d["severity"], "diagnostic")
        self.assertEqual(d["deltaSettledMinusUoe"], 282725000000000)
        self.assertEqual(d["settledCost"], 920155000000000)
        self.assertTrue(d["basePortionMatchesCostPlusReserve"])

    def test_unmatched_uoe_is_diagnostic_not_alarm(self):
        uoe = _decode_user_operation_event(uoe_log())
        diags = GasPassDetector.reconcile_uoe([uoe], [])
        self.assertEqual(len(diags), 1)
        self.assertEqual(diags[0]["type"], "UOE_WITHOUT_SETTLED")
        self.assertEqual(diags[0]["severity"], "diagnostic")

    def test_unmatched_settled_is_diagnostic_not_alarm(self):
        _, settled = self._v2_pair()
        diags = GasPassDetector.reconcile_uoe([], [settled])
        self.assertEqual(len(diags), 1)
        self.assertEqual(diags[0]["type"], "SETTLED_WITHOUT_UOE")

    def test_hash_match_is_case_insensitive(self):
        uoe, settled = self._v2_pair()
        settled["userOpHash"] = settled["userOpHash"].upper()
        diags = GasPassDetector.reconcile_uoe([uoe], [settled])
        self.assertEqual(diags[0]["type"], "SETTLED_UOE_DIVERGENCE")


# ===========================================================================
# UOE monitor in run(): default OFF, hard rules, fail-closed
# ===========================================================================
class TestUoeMonitorRun(unittest.TestCase):
    def test_off_by_default_no_extra_call(self):
        chain = WindowedChain(block_number=100)
        report = make_detector(chain).run()
        self.assertFalse(report["uoeScan"]["enabled"])
        self.assertIsNone(report["uoeScan"]["count"])
        self.assertEqual(report["uoeScan"]["malformedLogs"], [])
        self.assertEqual(report["uoeScan"]["diagnostics"], [])
        # Default window at block 100 is one chunk: exactly one
        # eth_getLogs (the fallback scan) — the monitor issued none.
        self.assertEqual(len(_getlogs_calls(chain)), 1)

    def test_on_reports_count_and_diagnostics(self):
        chain = WindowedChain(block_number=500)
        uoe = v2_victim_uoe_log()
        chain.uoe_pool = [uoe]
        settled = spend_settled_log(0, base_portion=920155000000000)
        data = b"".join([
            (1).to_bytes(32, "big"), (700000000000000).to_bytes(32, "big"),
            (0).to_bytes(32, "big"), (920155000000000).to_bytes(32, "big"),
            (220155000000000).to_bytes(32, "big"),
        ])
        settled["data"] = "0x" + data.hex()
        settled["topics"][3] = uoe["topics"][1]
        settled["blockNumber"] = "0x64"
        settled["logIndex"] = "0x0"
        chain.pool = [settled]
        report = make_detector(chain, uoe_monitor=True).run()
        self.assertTrue(report["uoeScan"]["enabled"])
        self.assertEqual(report["uoeScan"]["count"], 1)
        self.assertEqual(report["uoeScan"]["entrypoint"], ENTRYPOINT)
        self.assertEqual(len(report["uoeScan"]["diagnostics"]), 1)
        self.assertEqual(report["uoeScan"]["diagnostics"][0]["type"],
                         "SETTLED_UOE_DIVERGENCE")
        self.assertEqual(report["verdict"], "HEALTHY")

    def test_uoe_never_counts_as_storm(self):
        chain = WindowedChain(block_number=500)
        chain.uoe_pool = [uoe_log(block_number=100 + i, log_index=i)
                          for i in range(10)]
        report = make_detector(chain, uoe_monitor=True,
                               storm_alert=True, storm_max_events=10).run()
        self.assertEqual(report["storm"]["count"], 0)
        self.assertFalse(report["storm"]["detected"])
        self.assertEqual(report["verdict"], "HEALTHY")
        code, _ = run_cli(chain, extra=("--uoe-monitor", "--storm-alert"))
        self.assertEqual(code, 0, "10 UOEs must not declare a storm")

    def test_uoe_never_reclassifies(self):
        # A failed op with a huge charge never changes HEALTHY...
        chain = WindowedChain(block_number=500)
        chain.uoe_pool = [uoe_log(success=False,
                                  actual_gas_cost=10 ** 18,
                                  actual_gas_used=10 ** 6)]
        report = make_detector(chain, uoe_monitor=True).run()
        self.assertEqual(report["verdict"], "HEALTHY")
        # ...and never clears a HALTED funding verdict.
        chain = halted_chain(block_number=500)
        chain.uoe_pool = [uoe_log()]
        report = make_detector(chain, uoe_monitor=True).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        code, _ = run_cli(chain, extra=("--uoe-monitor",))
        self.assertEqual(code, 2)

    def test_uoe_malformed_demotes_healthy(self):
        chain = WindowedChain(block_number=500)
        bad = uoe_log(block_number=100)
        bad["data"] = "0x" + "00" * 96
        chain.uoe_pool = [bad]
        report = make_detector(chain, uoe_monitor=True).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        self.assertEqual(len(report["uoeScan"]["malformedLogs"]), 1)
        self.assertTrue(any("UOE window" in r for r in report["reasons"]))
        code, out = run_cli(chain, extra=("--uoe-monitor",))
        self.assertEqual(code, 3)
        self.assertEqual(json.loads(out)["verdict"], "UNKNOWN")

    def test_uoe_malformed_halted_stays_halted(self):
        # Semantics B: an already-unsafe funding verdict stands; the
        # malformed UOE log is recorded, never a promotion to HEALTHY.
        chain = halted_chain(block_number=500)
        bad = uoe_log(block_number=100)
        bad["data"] = "0x" + "00" * 96
        chain.uoe_pool = [bad]
        report = make_detector(chain, uoe_monitor=True).run()
        self.assertEqual(report["verdict"], "HALTED_SHORTFALL")
        self.assertEqual(len(report["uoeScan"]["malformedLogs"]), 1)

    def test_uoe_scan_failure_is_unknown(self):
        # Fallback scan is call 1; the UOE scan is call 2. Failing it
        # must fail the run closed — never "0 UOEs, therefore healthy".
        chain = WindowedChain(block_number=500, fail_on_getlogs_call=2)
        chain.uoe_pool = [uoe_log()]
        report = make_detector(chain, uoe_monitor=True).run()
        self.assertEqual(report["verdict"], "UNKNOWN")
        # Fresh counter for the CLI run (see the mid-scan test above).
        chain.getlogs_calls = 0
        code, _ = run_cli(chain, extra=("--uoe-monitor",))
        self.assertEqual(code, 3)

    def test_uoe_scan_uses_identified_entrypoint(self):
        chain = WindowedChain(block_number=500)
        chain.uoe_pool = [uoe_log()]
        report = make_detector(chain, uoe_monitor=True).run()
        self.assertEqual(report["uoeScan"]["entrypoint"], ENTRYPOINT)
        filt = [c for c in chain.calls
                if c[0] == "eth_getLogs"
                and c[1][0].get("topics") == [UOE_TOPIC]][0][1][0]
        self.assertEqual(filt["address"], ENTRYPOINT)

    def test_cli_uoe_monitor_flag(self):
        chain = WindowedChain(block_number=500)
        chain.uoe_pool = [uoe_log()]
        code, out = run_cli(chain, extra=("--uoe-monitor",))
        self.assertEqual(code, 0)
        report = json.loads(out)
        self.assertTrue(report["uoeScan"]["enabled"])
        self.assertEqual(report["uoeScan"]["count"], 1)
        code, out = run_cli(chain)
        self.assertEqual(code, 0)
        self.assertFalse(json.loads(out)["uoeScan"]["enabled"])

    def test_uoe_window_split_in_run(self):
        chain = WindowedChain(block_number=5000)
        chain.uoe_pool = [uoe_log(block_number=b) for b in (10, 1500, 2400)]
        report = make_detector(chain, uoe_monitor=True).run(
            from_block=0, to_block=2500)
        self.assertEqual(report["uoeScan"]["count"], 3)
        uoe_calls = [c for c in chain.calls
                     if c[0] == "eth_getLogs"
                     and c[1][0].get("topics") == [UOE_TOPIC]]
        self.assertEqual(len(uoe_calls), 3)
        for _, params in uoe_calls:
            f = params[0]
            self.assertLessEqual(int(f["toBlock"], 16) - int(f["fromBlock"], 16),
                                MAX_LOG_SPAN)


# ===========================================================================
# RPC failures on the paginated path + read-only re-verification
# ===========================================================================
class TestRpcFailuresPaginated(unittest.TestCase):
    def test_rpc_error_on_first_chunk_is_unknown(self):
        chain = WindowedChain(block_number=5000, fail_on_getlogs_call=1)
        report = make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_rpc_error_object_on_logs_is_unknown(self):
        # A transport raising RpcError (the real RpcClient's shape for
        # an error envelope / -32602) fails closed, never SAFE.
        chain = WindowedChain(
            block_number=5000,
            raise_on_getlogs_call=(1, RpcError(
                "RPC error on eth_getLogs: {'code': -32602, 'message': "
                "'exceeded maximum block range'}")))
        report = make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(report["verdict"], "UNKNOWN")

    def test_url_error_on_logs_is_unknown(self):
        import urllib.error
        chain = WindowedChain(
            block_number=5000,
            raise_on_getlogs_call=(
                1, urllib.error.URLError("fake: connection refused")))
        report = make_detector(chain).run(from_block=0, to_block=2500)
        self.assertEqual(report["verdict"], "UNKNOWN")


class TestReadOnlyPreserved(unittest.TestCase):
    def test_only_six_read_methods_with_uoe_on(self):
        for chain in (WindowedChain(block_number=500),
                      halted_chain(block_number=500),
                      bricked_chain(block_number=500)):
            chain.uoe_pool = [uoe_log()]
            chain.pool = [fallback_log("StreamPausedFallbackToBase"),
                          spend_settled_log(0)]
            make_detector(chain, uoe_monitor=True).run()
            used = {m for m, _ in chain.calls}
            self.assertTrue(used <= READ_METHODS, f"unexpected method: {used}")
            self.assertNotIn("eth_sendTransaction", used)
            self.assertNotIn("eth_sendRawTransaction", used)

    def test_no_new_urlopen_and_stdlib_imports_only(self):
        path = os.path.join(ROOT, "detector", "gaspass_detector.py")
        src = open(path).read()
        self.assertEqual(src.count("urlopen"), 1)
        tree = ast.parse(src)
        imports = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                imports.update(a.name for a in node.names)
            elif isinstance(node, ast.ImportFrom):
                imports.add(node.module or "")
        allowed = {"__future__", "argparse", "json", "sys", "time",
                   "urllib.error", "urllib.parse", "urllib.request", "keccak", "math"}
        self.assertTrue(imports <= allowed, f"unexpected import: {imports}")

    def test_no_write_identifiers_in_code(self):
        path = os.path.join(ROOT, "detector", "gaspass_detector.py")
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


class TestF2StillOff(unittest.TestCase):
    def test_storm_without_flag_exits_0_with_uoe_on(self):
        # Candidate B F2 fix: storm alerting is ON by default, so the
        # same storm now exits 4; explicit opt-out restores exit 0.
        chain = WindowedChain(block_number=500)
        chain.pool = [fallback_log("StreamPausedFallbackToBase")] * 10
        chain.uoe_pool = [uoe_log()]
        report = make_detector(chain, uoe_monitor=True).run()
        self.assertEqual(report["storm"]["count"], 10)
        self.assertTrue(report["storm"]["enabled"])
        self.assertTrue(report["storm"]["detected"])
        self.assertEqual(report["verdict"], "HEALTHY")
        code, _ = run_cli(chain, extra=("--uoe-monitor",))
        self.assertEqual(code, 4)
        code, _ = run_cli(chain, extra=("--uoe-monitor",
                                        "--no-storm-alert"))
        self.assertEqual(code, 0)

    def test_default_scan_blocks_constant(self):
        self.assertEqual(DEFAULT_SCAN_BLOCKS, 1000)
        self.assertEqual(MAX_LOG_SPAN, DEFAULT_SCAN_BLOCKS - 1)


class TestRpcUrlValidation(unittest.TestCase):
    """Bug-hunt 2026-12-16: detector --rpc-url had no scheme /
    credential validation (the monitor already did)."""

    def test_non_http_schemes_rejected(self):
        for url in ("file:///etc/passwd", "ftp://rpc.example",
                    "ws://rpc.example", "rpc.example", "",
                    "https://", "http://exa mple.com"):
            with self.assertRaises(ValueError, msg=url):
                RpcClient(url)

    def test_embedded_credentials_rejected_and_not_echoed(self):
        with self.assertRaises(ValueError) as ctx:
            RpcClient("https://user:secretpass@rpc.example")
        self.assertNotIn("secretpass", str(ctx.exception))

    def test_invalid_port_rejected(self):
        with self.assertRaises(ValueError):
            RpcClient("https://rpc.example:99999")

    def test_http_https_with_path_and_port_accepted(self):
        RpcClient("http://127.0.0.1:8545")
        RpcClient("https://rpc.example/v2/somekey")

    def test_cli_bad_rpc_url_is_usage_error(self):
        code = detector_main(["--rpc-url", "file:///etc/passwd",
                              "--paymaster", PAYMASTER])
        self.assertEqual(code, 1)

    def test_help_window_matches_default_scan_blocks(self):
        import contextlib
        import io
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            with self.assertRaises(SystemExit):
                detector_main(["--help"])
        help_text = buf.getvalue()
        self.assertIn(f"latest-{DEFAULT_SCAN_BLOCKS - 1}", help_text)
        self.assertNotIn("latest-1000", help_text)


if __name__ == "__main__":
    unittest.main(verbosity=2)
