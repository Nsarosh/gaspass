"""R7 alert dedupe + adversarial state/config hardening.

Legacy snapshot monitor previously re-emitted (and re-webhooked) the
identical FUNDING/FALLBACK_STORM/MONITOR_UNKNOWN/attention alert on
every poll. Pipeline: valid-JSON-but-wrong-type state fields crashed
poll_once, alternating unknown keys bypassed the cooldown, a future
last-alert epoch suppressed reminders until wall-clock caught up,
and junk cfg values crashed int()/float() coercions.
"""
import io
import json
import os
import sys
import tempfile
import unittest

MON = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(os.path.dirname(MON))
sys.path.insert(0, MON)
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.join(REPO, "detector"))
sys.path.insert(0, os.path.join(REPO, "detector", "tests"))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gaspass_monitor as mon  # noqa: E402
import gaspass_pipeline as pipe  # noqa: E402
from test_cursor_pipeline import Base as PipelineBase  # noqa: E402
from test_detector import ETHER, FakeChain  # noqa: E402
from test_f2_storm import episode_logs  # noqa: E402
from test_monitor_service import _alerts, _cfg, _detector_shim, _state, _types  # noqa: E402


class LegacyDedupeBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.out = io.StringIO()
        self.now = [1_800_000_000.0]

    def monitor(self, chain, **over):
        return mon.Monitor(_cfg(self.tmp.name, **over),
                           _detector_shim(chain),
                           now_fn=lambda: self.now[0])

    def count(self, alert_type):
        return _types(_alerts(self.tmp.name)).count(alert_type)


class TestLegacyAlertDedupe(LegacyDedupeBase):
    def test_storm_alert_once_then_reminder_after_cooldown(self):
        chain = FakeChain()
        chain.logs = episode_logs(5)
        m = self.monitor(chain, storm_alert=True)
        for _ in range(3):
            res = m.run_once(out=self.out)
            self.assertEqual(res["exit_code"], 4)
        self.assertEqual(self.count("FALLBACK_STORM"), 1)
        self.assertEqual(self.count("STORM_STARTED"), 1)
        self.now[0] += 3601
        m.run_once(out=self.out)
        self.assertEqual(self.count("FALLBACK_STORM"), 2)

    def test_funding_alert_deduped_exit_code_unchanged(self):
        chain = FakeChain(expected=ETHER,
                          live=ETHER - 70 * 10 ** 15)
        m = self.monitor(chain, storm_alert=True)
        for _ in range(3):
            res = m.run_once(out=self.out)
            self.assertEqual(res["exit_code"], 2)
        self.assertEqual(self.count("FUNDING_HALTED_SHORTFALL"), 1)

    def test_unknown_alert_deduped_errors_still_counted(self):
        chain = FakeChain(rpc_error_on={"eth_chainId"})
        m = self.monitor(chain, storm_alert=True)
        for _ in range(3):
            res = m.run_once(out=self.out)
            self.assertEqual(res["exit_code"], 3)
        self.assertEqual(self.count("MONITOR_UNKNOWN"), 1)
        self.assertEqual(_state(self.tmp.name)["consecutive_errors"], 3)

    def test_future_dedupe_epoch_never_suppresses(self):
        chain = FakeChain(rpc_error_on={"eth_chainId"})
        m = self.monitor(chain, storm_alert=True)
        m.run_once(out=self.out)
        state = _state(self.tmp.name)
        state["alert_dedupe"] = {
            "monitor_unknown_stale": self.now[0] + 10 ** 9}
        with open(os.path.join(self.tmp.name, "state.json"), "w") as fh:
            json.dump(state, fh)
        m.run_once(out=self.out)
        self.assertEqual(self.count("MONITOR_UNKNOWN"), 2)

    def test_junk_state_counter_and_dedupe_do_not_crash(self):
        chain = FakeChain(rpc_error_on={"eth_chainId"})
        with open(os.path.join(self.tmp.name, "state.json"), "w") as fh:
            json.dump({"consecutive_errors": "x",
                       "alert_dedupe": {"k": "not-a-number"},
                       "storm_active": False}, fh)
        res = self.monitor(chain).run_once(out=self.out)
        self.assertEqual(res["exit_code"], 3)
        self.assertEqual(_state(self.tmp.name)["consecutive_errors"], 1)

    def test_alert_message_control_chars_stripped(self):
        out = mon.sanitize_alert_message(
            "boom\n[MONITOR] FUNDING_FAKE severity=critical\x1b[31m")
        self.assertNotIn("\n", out)
        self.assertNotIn("\x1b", out)

    def test_cooldown_junk_cfg_falls_back(self):
        self.assertEqual(
            mon.alert_cooldown_seconds(
                {"funding_reminder_cooldown_seconds": float("nan")}),
            3600.0)
        self.assertEqual(
            mon.alert_cooldown_seconds(
                {"funding_reminder_cooldown_seconds": "junk"}),
            3600.0)


class TestPipelineHardening(PipelineBase):
    def _write_state(self, state):
        with open(os.path.join(self.tmp.name, "state.json"), "w") as fh:
            json.dump(state, fh)

    def test_wrong_type_state_fields_fail_closed_not_crash(self):
        for state in (
                {"alerted_events": [{"key": "k",
                                     "block_number": "x"}]},
                {"storm_signals": [{"key": "k", "block": "x"}]},
                {"consecutive_errors": "x"},
                {"last_unknown_alert_epoch": "x"},
                {"storm_active": "yes"},
                {"cursor_block": 95, "cursor_block_hash": 123},
        ):
            self._write_state(state)
            res = self.poll()
            self.assertEqual(res["exit_code"], 3, state)

    def test_alternating_unknown_keys_cannot_spam(self):
        p = self.pipeline()
        state, alerts = {}, []
        for key in ("error:A", "error:B", "error:A", "error:B"):
            p._maybe_unknown_alert(state, self.out, alerts, key, "m")
        self.assertEqual(len(alerts), 1)
        self.assertEqual(state["last_unknown_key"], "error:B")
        self.now[0] += 3601
        p._maybe_unknown_alert(state, self.out, alerts, "error:A", "m")
        self.assertEqual(len(alerts), 2)

    def test_future_unknown_epoch_emits_and_resets(self):
        p = self.pipeline()
        state = {"last_unknown_key": "error:A",
                 "last_unknown_alert_epoch": self.now[0] + 10 ** 9}
        alerts = []
        p._maybe_unknown_alert(state, self.out, alerts, "error:A", "m")
        self.assertEqual(len(alerts), 1)
        self.assertEqual(state["last_unknown_alert_epoch"], self.now[0])

    def test_junk_cfg_values_fall_back(self):
        p = self.pipeline(confirmations="x", rewind_blocks=float("nan"),
                          funding_reminder_cooldown_seconds="junk",
                          alert_ring_size=-3)
        self.assertEqual(p.confirmations, pipe.DEFAULT_CONFIRMATIONS)
        self.assertEqual(p.rewind_blocks, pipe.DEFAULT_REWIND_BLOCKS)
        self.assertEqual(p._cooldown(),
                         float(pipe.DEFAULT_FUNDING_COOLDOWN_SECONDS))
        res = p.poll_once(out=self.out)
        self.assertIn(res["exit_code"], (0, 2, 3, 4))


if __name__ == "__main__":
    unittest.main()
