#!/usr/bin/env python3
"""Candidate B cursor-pipeline tests (fake transport, deterministic).

Covers: cursor advance + confirmations, capped catch-up (gap never
skipped), failure UNKNOWN + rescan, alert-once dedupe across runs,
reorg rewind/retract/rescan, reorg beyond bound fail-closed,
removed-flag retraction, exponential backoff + Retry-After floor,
adaptive log-span halving + persisted learned span, funding
transition-only + cooldown reminder + recovery, storm transitions,
provenance on every alert, corrupt-state fail-closed + start_block
resume, defender/registry observable alerts, bounded alert ring.
"""
import io
import json
import os
import sys
import tempfile
import time
import unittest

MON = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(os.path.dirname(MON))
sys.path.insert(0, MON)
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.join(REPO, "detector"))
sys.path.insert(0, os.path.join(REPO, "detector", "tests"))

import gaspass_pipeline as pipe  # noqa: E402
from detector import gaspass_detector as det  # noqa: E402
from test_detector import (  # noqa: E402
    DEFENDER, DELTA, ENTRYPOINT, ETHER, HALT, PAYMASTER, POLICY_ID,
    REGISTRY, STREAM_CTRL, addr, boolean, i256, u256,
)

OTHER_POLICY = "0x" + "ff" * 32
USER_TOPIC = "0x" + "00" * 12 + "dd" * 20


def dyn(payload: bytes) -> bytes:
    return (32).to_bytes(32, "big") + len(payload).to_bytes(32, "big") \
        + payload.ljust(((len(payload) + 31) // 32) * 32, b"\x00")


class Chain:
    """Scripted chain: head, per-block hashes (fork salt), filtered logs."""

    def __init__(self, head=100):
        self.head = head
        self.salt = 0
        self.hash_override = {}   # block -> hash (reorg simulation)
        self.logs = []
        self.calls = []
        self.expected = ETHER
        self.live = ETHER
        self.fail_getlogs = 0     # fail next N eth_getLogs
        self.max_span = None      # reject wider eth_getLogs spans
        self.timestamp = int(time.time())

    def block_hash(self, n):
        if n in self.hash_override:
            return self.hash_override[n]
        return "0x" + f"{self.salt * 10**6 + n:064x}"

    def add_log(self, topics, data, block, log_index=0, address=PAYMASTER,
                removed=False, tx="ab"):
        log = {
            "topics": topics, "data": "0x" + data.hex(),
            "blockNumber": hex(block), "blockHash": self.block_hash(block),
            "transactionHash": "0x" + tx * 32,
            "logIndex": hex(log_index), "address": address,
            "removed": removed,
        }
        self.logs.append(log)
        return log

    def fallback(self, block, log_index=0, stream=1):
        return self.add_log(
            [det.EVENT_TOPICS["StreamPausedFallbackToBase"],
             "0x" + f"{stream:064x}"],
            (10 ** 15).to_bytes(32, "big"), block, log_index)

    def __call__(self, method, params):
        self.calls.append((method, params))
        if method == "eth_chainId":
            return hex(31337)
        if method == "eth_blockNumber":
            return hex(self.head)
        if method == "eth_getBlockByNumber":
            n = int(params[0], 16)
            if n > self.head:
                return None
            return {"timestamp": hex(self.timestamp), "number": hex(n),
                    "hash": self.block_hash(n),
                    "parentHash": self.block_hash(max(0, n - 1))}
        if method == "eth_getCode":
            return "0x60006000"
        if method == "eth_getLogs":
            if self.fail_getlogs > 0:
                self.fail_getlogs -= 1
                raise det.RpcError("fake RPC error on eth_getLogs")
            f = params[0]
            frm, to = int(f["fromBlock"], 16), int(f["toBlock"], 16)
            if self.max_span is not None and to - frm > self.max_span:
                raise det.RpcError(
                    "RPC error on eth_getLogs: {'code': -32602, "
                    "'message': 'block range too large'}")
            topics = f.get("topics") or []
            wanted = set(topics[0]) if topics and isinstance(
                topics[0], list) else set(topics)
            out = []
            for log in self.logs:
                bn = int(log["blockNumber"], 16)
                if not (frm <= bn <= to):
                    continue
                if f.get("address") and \
                        log["address"].lower() != f["address"].lower():
                    continue
                if wanted and log["topics"][0].lower() not in \
                        {t.lower() for t in wanted}:
                    continue
                out.append(dict(log))
            return out
        if method == "eth_call":
            to = params[0]["to"].lower()
            sel = params[0]["data"][:10]
            if to != PAYMASTER:
                raise det.RpcError(f"fake: no contract at {to}")
            short = self.expected - self.live
            mapping = {
                det.SELECTORS["expectedDeposit"]: i256(self.expected),
                det.SELECTORS["getDeposit"]: u256(self.live),
                det.SELECTORS["shortObserved"]: i256(short),
                det.SELECTORS["FUNDING_DELTA"]: u256(DELTA),
                det.SELECTORS["FUNDING_HALT_BOUND"]: u256(HALT),
                det.SELECTORS["boundPolicyId"]: POLICY_ID,
                det.SELECTORS["paused"]: boolean(False),
                det.SELECTORS["entryPoint"]: addr(ENTRYPOINT),
                det.SELECTORS["defender"]: addr(DEFENDER),
                det.SELECTORS["streamController"]: addr(STREAM_CTRL),
                det.SELECTORS["registry"]: addr(REGISTRY),
            }
            if sel not in mapping:
                raise det.RpcError(f"fake: unknown selector {sel}")
            return mapping[sel]
        raise AssertionError(f"unexpected method {method}")


class _Rng:
    def uniform(self, a, b):
        return 0.0


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.out = io.StringIO()
        self.now = [1_800_000_000.0]
        self.chain = Chain(head=100)

    def cfg(self, **over):
        cfg = {
            "rpc_url": "https://rpc.example.com:8545/v2/key",
            "paymaster": PAYMASTER, "chain_id": 31337,
            "poll_seconds": 60, "storm_alert": True,
            "storm_max_events": 10, "cancel_watch": False,
            "postop_revert_watch": False, "uoe_monitor": False,
            "pinned_stream_id": None,
            "alert_log": os.path.join(self.tmp.name, "alerts.jsonl"),
            "state_file": os.path.join(self.tmp.name, "state.json"),
            "webhook_url": None, "max_block_age_seconds": 300,
            "cursor_mode": True, "confirmations": 2,
            "rewind_blocks": 64, "max_log_span": 999,
            "start_block": 90, "funding_reminder_cooldown_seconds": 3600,
            "alert_ring_size": 4096, "max_scan_blocks_per_poll": 10000,
            "observable_watch": True,
        }
        cfg.update(over)
        return cfg

    def pipeline(self, **over):
        return pipe.CursorPipeline(
            self.cfg(**over), det, transport=self.chain,
            now_fn=lambda: self.now[0], rng=_Rng())

    def poll(self, **over):
        return self.pipeline(**over).poll_once(out=self.out)

    def alerts(self):
        path = os.path.join(self.tmp.name, "alerts.jsonl")
        if not os.path.exists(path):
            return []
        with open(path) as fh:
            return [json.loads(x) for x in fh if x.strip()]

    def state(self):
        with open(os.path.join(self.tmp.name, "state.json")) as fh:
            return json.load(fh)

    def types(self):
        return [a["type"] for a in self.alerts()]


class TestCursor(Base):
    def test_advance_with_confirmations_no_rescan(self):
        self.chain.fallback(95)
        res = self.poll()
        self.assertEqual(res["exit_code"], 0)
        self.assertEqual(res["cursor_block"], 98)  # head 100 - 2 conf
        self.assertEqual(self.types().count("SPONSORSHIP_EVENT"), 1)
        # Second poll, head unchanged: empty range, no duplicate alert.
        res2 = self.poll()
        self.assertEqual(res2["cursor_block"], 98)
        self.assertEqual(self.types().count("SPONSORSHIP_EVENT"), 1)
        # Head advances: only new range scanned.
        self.chain.head = 103
        self.chain.fallback(100, stream=2)
        res3 = self.poll()
        self.assertEqual(res3["cursor_block"], 101)
        self.assertEqual(res3["cursor_range"], {"from": 99, "to": 101})
        self.assertEqual(self.types().count("SPONSORSHIP_EVENT"), 2)

    def test_capped_catchup_never_skips_gap(self):
        res = self.poll(max_scan_blocks_per_poll=3)
        self.assertEqual(res["cursor_block"], 92)  # 90..92
        res = self.poll(max_scan_blocks_per_poll=3)
        self.assertEqual(res["cursor_block"], 95)
        res = self.poll(max_scan_blocks_per_poll=3)
        self.assertEqual(res["cursor_block"], 98)

    def test_failure_unknown_cursor_unchanged_then_rescan(self):
        self.chain.fallback(95)
        self.chain.fail_getlogs = 1
        res = self.poll()
        self.assertEqual(res["exit_code"], 3)
        self.assertIn("MONITOR_UNKNOWN", self.types())
        self.assertNotIn("cursor_block", self.state())
        res2 = self.poll()
        self.assertEqual(res2["exit_code"], 0)
        self.assertEqual(res2["cursor_block"], 98)
        self.assertEqual(self.types().count("SPONSORSHIP_EVENT"), 1)

    def test_dedupe_across_runs_on_overlap_rescan(self):
        self.chain.fallback(95)
        self.poll()
        # Simulate operator rewinding the cursor: event must not
        # re-alert (ring dedupe by blockHash+logIndex).
        st = self.state()
        st["cursor_block"] = 94
        st["cursor_block_hash"] = self.chain.block_hash(94)
        with open(os.path.join(self.tmp.name, "state.json"), "w") as fh:
            json.dump(st, fh)
        self.poll()
        self.assertEqual(self.types().count("SPONSORSHIP_EVENT"), 1)

    def test_provenance_on_every_alert(self):
        self.chain.fallback(95)
        self.poll()
        for a in self.alerts():
            for field in ("chainId", "blockNumber", "blockHash",
                          "txHash", "logIndex", "emitter", "topic0",
                          "cursor_range", "rpc_host"):
                self.assertIn(field, a)
            self.assertEqual(a["rpc_host"], "rpc.example.com:8545")
            self.assertNotIn("/v2/key", json.dumps(a))
        ev = [a for a in self.alerts()
              if a["type"] == "SPONSORSHIP_EVENT"][0]
        self.assertEqual(ev["blockNumber"], 95)
        self.assertEqual(ev["logIndex"], 0)
        self.assertEqual(ev["emitter"], PAYMASTER)
        self.assertEqual(ev["topic0"],
                         det.EVENT_TOPICS["StreamPausedFallbackToBase"])
        self.assertEqual(ev["cursor_range"], {"from": 90, "to": 98})


class TestReorg(Base):
    def _advance(self):
        self.chain.fallback(95, stream=1)
        self.poll()  # cursor 98
        self.chain.head = 101
        self.poll()  # cursor 99
        self.chain.head = 102
        self.poll()  # cursor 100

    def test_reorg_rewind_retract_rescan(self):
        self._advance()
        self.assertEqual(self.state()["cursor_block"], 100)
        # Reorg blocks 96..100: new hashes; old fallback at 95 stays
        # (ancestor 95 stored via event block hash + cursor points).
        for b in range(96, 103):
            self.chain.hash_override[b] = "0x" + f"{9000 + b:064x}"
        self.chain.logs = [l for l in self.chain.logs
                           if int(l["blockNumber"], 16) < 96]
        self.chain.fallback(97, stream=7)  # new-fork event
        res = self.poll()
        self.assertEqual(res["exit_code"], 0)
        self.assertIn("REORG_DETECTED", self.types())
        # 95 event is at/below ancestor: not retracted.
        self.assertNotIn("ALERT_RETRACTED", self.types())
        events = [a for a in self.alerts()
                  if a["type"] == "SPONSORSHIP_EVENT"]
        self.assertEqual(len(events), 2)  # 95 original + 97 new fork

    def test_reorg_retracts_alerted_event_above_ancestor(self):
        self.chain.fallback(99, stream=3)
        self.chain.head = 102
        self.poll()  # cursor 100, event at 99 alerted
        self.assertEqual(self.types().count("SPONSORSHIP_EVENT"), 1)
        for b in range(98, 103):
            self.chain.hash_override[b] = "0x" + f"{8000 + b:064x}"
        self.chain.logs = []
        res = self.poll()
        self.assertIn("ALERT_RETRACTED", self.types())
        self.assertEqual(res["cursor_block"], 100)

    def test_reorg_beyond_bound_fail_closed(self):
        self.poll()  # cursor 98
        self.chain.salt = 5  # every hash changes
        res = self.poll(rewind_blocks=4)
        self.assertEqual(res["exit_code"], 3)
        self.assertIn("REORG_BEYOND_BOUND", self.types())
        self.assertEqual(self.state()["cursor_block"], 98)

    def test_removed_flag_retracts(self):
        log = self.chain.fallback(95)
        self.poll()
        self.assertEqual(self.types().count("SPONSORSHIP_EVENT"), 1)
        # Rewind cursor manually so the removed log is rescanned.
        st = self.state()
        st["cursor_block"] = 94
        st["cursor_block_hash"] = self.chain.block_hash(94)
        with open(os.path.join(self.tmp.name, "state.json"), "w") as fh:
            json.dump(st, fh)
        log["removed"] = True
        self.poll()
        self.assertIn("ALERT_RETRACTED", self.types())
        self.assertEqual(self.types().count("SPONSORSHIP_EVENT"), 1)


class TestBackoffAndSpan(Base):
    def test_backoff_curve_and_retry_after_floor(self):
        self.assertEqual(pipe.backoff_delay(0, rng=_Rng()), 0.0)
        self.assertEqual(pipe.backoff_delay(1, rng=_Rng()), 5.0)
        self.assertEqual(pipe.backoff_delay(2, rng=_Rng()), 10.0)
        self.assertEqual(pipe.backoff_delay(3, rng=_Rng()), 20.0)
        self.assertEqual(pipe.backoff_delay(20, rng=_Rng()), 300.0)
        self.assertEqual(
            pipe.backoff_delay(1, retry_after=120, rng=_Rng()), 120.0)

    def test_backoff_retry_after_untrusted_values_bounded(self):
        # R2-S1: inf/huge/NaN Retry-After must not blind the daemon.
        self.assertEqual(
            pipe.backoff_delay(1, retry_after=float("inf"), rng=_Rng()), 5.0)
        self.assertEqual(
            pipe.backoff_delay(1, retry_after=float("nan"), rng=_Rng()), 5.0)
        self.assertEqual(
            pipe.backoff_delay(1, retry_after=999999999, rng=_Rng()), 3600.0)
        self.assertEqual(
            pipe.backoff_delay(1, base=float("nan"), rng=_Rng()), 5.0)
        self.assertEqual(
            pipe.backoff_delay(1, cap=float("inf"), rng=_Rng()), 5.0)

    def test_failure_delay_grows_with_consecutive_errors(self):
        self.chain.fail_getlogs = 10
        res = self.poll()
        self.assertEqual(res["consecutive_errors"], 1)
        self.assertGreaterEqual(res["next_delay_seconds"], 60)
        res = self.poll()
        self.assertEqual(res["consecutive_errors"], 2)

    def test_adaptive_span_halving_persisted(self):
        self.chain.max_span = 9  # Alchemy-Free-like cap
        res = self.poll(start_block=0)
        self.assertEqual(res["exit_code"], 0)
        self.assertEqual(res["cursor_block"], 98)
        learned = self.state()["learned_max_log_span"]
        self.assertLessEqual(learned, 9)
        # Next poll starts from the learned span: no range error.
        self.chain.head = 120
        res2 = self.poll()
        self.assertEqual(res2["exit_code"], 0)
        spans = [int(p[0]["toBlock"], 16) - int(p[0]["fromBlock"], 16)
                 for m, p in self.chain.calls if m == "eth_getLogs"]
        self.assertTrue(all(s <= 999 for s in spans))

    def test_alchemy_profile_span_9(self):
        self.chain.max_span = 9
        res = self.poll(max_log_span=pipe.ALCHEMY_FREE_MAX_LOG_SPAN)
        self.assertEqual(res["exit_code"], 0)
        spans = [int(p[0]["toBlock"], 16) - int(p[0]["fromBlock"], 16)
                 for m, p in self.chain.calls if m == "eth_getLogs"]
        self.assertTrue(spans and all(s <= 9 for s in spans))


class TestTransitions(Base):
    def test_funding_transition_only_cooldown_recovery(self):
        self.chain.live = ETHER - HALT - 1  # HALTED_SHORTFALL
        res = self.poll()
        self.assertEqual(res["exit_code"], 2)
        self.assertEqual(self.types().count("FUNDING_HALTED_SHORTFALL"), 1)
        self.chain.head = 103
        self.poll()  # same verdict, within cooldown: no re-alert
        self.assertEqual(self.types().count("FUNDING_HALTED_SHORTFALL"), 1)
        self.now[0] += 3601
        self.chain.head = 106
        self.poll()  # cooldown reminder
        self.assertEqual(self.types().count("FUNDING_HALTED_SHORTFALL"), 2)
        self.chain.live = ETHER
        self.chain.head = 109
        res = self.poll()
        self.assertEqual(res["exit_code"], 0)
        self.assertIn("FUNDING_RECOVERED", self.types())

    def test_storm_started_and_cleared(self):
        for i in range(10):
            self.chain.fallback(90 + (i % 9), log_index=i, stream=i + 1)
        res = self.poll()
        self.assertEqual(res["exit_code"], 4)
        self.assertIn("STORM_STARTED", self.types())
        # Advance beyond the storm window: signals age out, cleared.
        self.chain.head = 1200
        self.chain.logs = []
        res = self.poll()
        self.assertEqual(res["exit_code"], 0)
        self.assertIn("STORM_CLEARED", self.types())

    def test_observable_defender_registry_and_foreign_filtered(self):
        self.chain.add_log(
            [det.OBSERVABLE_TOPICS["CircuitBreakerTripped"],
             "0x" + "00" * 12 + "cc" * 20], dyn(b"rate"), 95,
            address=DEFENDER)
        self.chain.add_log(
            [det.OBSERVABLE_TOPICS["PolicyRevoked"], POLICY_ID], b"",
            96, address=REGISTRY)
        self.chain.add_log(
            [det.OBSERVABLE_TOPICS["PolicyPaused"], OTHER_POLICY], b"",
            97, address=REGISTRY)
        res = self.poll()
        self.assertEqual(res["exit_code"], 0)
        events = [a["event"] for a in self.alerts()
                  if a["type"] == "SPONSORSHIP_EVENT"]
        self.assertIn("CircuitBreakerTripped", events)
        self.assertIn("PolicyRevoked", events)
        self.assertNotIn("PolicyPaused", events)  # foreign policy

    def test_alert_ring_bounded(self):
        for i in range(6):
            self.chain.fallback(90 + i, log_index=i, stream=i + 1)
        self.poll(alert_ring_size=3)
        self.assertLessEqual(len(self.state()["alerted_events"]), 3)


class TestBlockHashes(Base):
    def test_block_hashes_sequential_via_transport(self):
        p = self.pipeline()
        out = p._block_hashes([90, 91, 92])
        self.assertEqual(out, {n: self.chain.block_hash(n)
                               for n in (90, 91, 92)})


class TestCorruptState(Base):
    def test_corrupt_fail_closed_then_start_block_resume(self):
        with open(os.path.join(self.tmp.name, "state.json"), "w") as fh:
            fh.write("{not json")
        res = self.poll(start_block=None)
        self.assertEqual(res["exit_code"], 3)
        self.assertIn("MONITOR_STATE_CORRUPT", self.types())
        # Still fail-closed without start_block (gap never skipped).
        res = self.poll(start_block=None)
        self.assertEqual(res["exit_code"], 3)
        # Operator resumes from a known block.
        res = self.poll(start_block=90)
        self.assertEqual(res["exit_code"], 0)
        self.assertEqual(res["cursor_block"], 98)

    def test_wrong_type_state_fails_closed_not_crash(self):
        # DAY1-S2: valid JSON, wrong field types -> UNKNOWN (exit 3),
        # never an uncaught crash and never silently trusted.
        for bad in ({"learned_max_log_span": "abc"},
                    {"cursor_block": "98", "cursor_block_hash": "0x" + "00" * 32},
                    {"alerted_events": ["not-a-dict"]},
                    {"recent_block_hashes": {"x": "0x00"}}):
            with open(os.path.join(self.tmp.name, "state.json"), "w") as fh:
                json.dump(bad, fh)
            res = self.poll()
            self.assertEqual(res["exit_code"], 3, bad)


class TestBatchResponseBound(Base):
    def test_oversized_batch_falls_back_to_bounded_sequential(self):
        # R9 S1: the batch eth_getBlockByNumber path read the RPC body
        # unbounded (the one path DAY1-S2's 8 MiB bound missed). An
        # oversized batch must be refused after a bounded read and
        # fall back to sequential calls, not buffered whole.
        p = self.pipeline()
        p.transport = None  # batch gate; _rpc keeps the fake transport
        read_sizes = []

        class FakeResp:
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def read(self, n=-1):
                read_sizes.append(n)
                return b"x" * n

        orig = pipe.urllib.request.urlopen
        pipe.urllib.request.urlopen = lambda req, timeout=None: FakeResp()
        try:
            hashes = p._block_hashes([90, 91])
        finally:
            pipe.urllib.request.urlopen = orig
        self.assertEqual(read_sizes, [pipe.MAX_BATCH_RESPONSE_BYTES + 1])
        self.assertEqual(hashes, {90: self.chain.block_hash(90),
                                  91: self.chain.block_hash(91)})


if __name__ == "__main__":
    unittest.main()
