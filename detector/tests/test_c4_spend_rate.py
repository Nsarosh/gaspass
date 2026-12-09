"""C4 item #7 (Phase 8.5.60, Sergeant 2): spend-rate / evaluateAndTrip
watch (S4F4).

The 8.5.50 gate-4 table found this ABSENT — 0 occurrences of
evaluateAndTrip; spendRateWindow was read only to compute a safe-wait
duration. The watch mirrors evaluateAndTrip() with VIEW reads only
(read-only: the detector NEVER calls evaluateAndTrip itself): it reads
spendRateThreshold, spendRateWindow, isCircuitBreakerTripped and
getSpendRate(window) from the defender at the pinned block and reports
whether getSpendRate(window) > spendRateThreshold — i.e. whether a
permissionless evaluateAndTrip() call WOULD trip the breaker right now.

Only when a threshold is configured (threshold != 0 and window != 0);
otherwise the watch reports configured=False and stays quiet. A
would-trip state is attention + a reason, never a verdict change. An
unreadable rate with a configured threshold is attention (the trip
condition cannot be checked); an unreadable config is reported as
not-configured, never fatal.
"""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "detector"))
sys.path.insert(0, os.path.join(ROOT, "detector", "tests"))

from test_detector import (  # noqa: E402
    FakeChain, DEFENDER, PAYMASTER, make_detector,
)
from detector.gaspass_detector import SELECTORS  # noqa: E402

ZERO_ADDRESS = "0x" + "00" * 20


def _u256(n):
    return "0x" + n.to_bytes(32, "big").hex()


def _bool(b):
    return "0x" + ("01" if b else "00").rjust(64, "0")


class DefenderChain(FakeChain):
    """FakeChain + a SelfDefendingController-shaped defender:
    spendRateThreshold / spendRateWindow / getSpendRate(window) /
    isCircuitBreakerTripped answer from the configured values.
    defender_addr controls what identify() sees as the defender
    (zero => no defender). get_rate_raises makes getSpendRate revert;
    threshold_raises makes the config reads revert."""

    def __init__(self, *args, defender_addr=DEFENDER, threshold=0,
                 window=120, rate=0, breaker_tripped=False,
                 get_rate_raises=False, threshold_raises=False, **kwargs):
        super().__init__(*args, **kwargs)
        self.defender_addr = defender_addr
        self.threshold = threshold
        self.window = window
        self.rate = rate
        self.breaker_tripped = breaker_tripped
        self.get_rate_raises = get_rate_raises
        self.threshold_raises = threshold_raises

    def __call__(self, method, params):
        if method == "eth_call":
            # Intercepted here (not delegated): record the call like
            # FakeChain does, or call-count assertions see nothing.
            self.calls.append((method, params))
            to = params[0]["to"].lower()
            data = params[0]["data"]
            sel = data[:10]
            if to == PAYMASTER and sel == SELECTORS["defender"]:
                return "0x" + "00" * 12 + self.defender_addr[2:]
            if to == self.defender_addr.lower():
                from detector.gaspass_detector import RpcError
                if sel == SELECTORS["spendRateThreshold"]:
                    if self.threshold_raises:
                        raise RpcError("fake: spendRateThreshold reverted")
                    return _u256(self.threshold)
                if sel == SELECTORS["spendRateWindow"]:
                    return _u256(self.window)
                if sel == SELECTORS["isCircuitBreakerTripped"]:
                    return _bool(self.breaker_tripped)
                if sel == SELECTORS["getSpendRate"]:
                    if self.get_rate_raises:
                        raise RpcError("fake: getSpendRate reverted")
                    return _u256(self.rate)
        return super().__call__(method, params)


def det(**chain_kwargs):
    chain = DefenderChain(**chain_kwargs)
    return make_detector(chain)


class TestSpendRateWatchUnit(unittest.TestCase):
    def test_no_defender_is_not_configured(self):
        d = det(defender_addr=ZERO_ADDRESS)
        w = d.spend_rate_watch(ZERO_ADDRESS, "0x64")
        self.assertFalse(w["configured"])
        self.assertIn("zero address", w["reason"])

    def test_zero_threshold_is_not_configured(self):
        d = det(threshold=0, window=120, rate=10 ** 12)
        w = d.spend_rate_watch(DEFENDER, "0x64")
        self.assertFalse(w["configured"])
        self.assertIn("not configured", w["reason"])

    def test_zero_window_is_not_configured(self):
        d = det(threshold=10 ** 12, window=0, rate=10 ** 12)
        w = d.spend_rate_watch(DEFENDER, "0x64")
        self.assertFalse(w["configured"])

    def test_rate_below_threshold_does_not_trip(self):
        d = det(threshold=10 ** 12, window=120, rate=10 ** 12 - 1)
        w = d.spend_rate_watch(DEFENDER, "0x64")
        self.assertTrue(w["configured"])
        self.assertTrue(w["rateKnown"])
        self.assertEqual(w["spendRateWeiPerSecond"], 10 ** 12 - 1)
        self.assertFalse(w["wouldTrip"])
        self.assertFalse(w["breakerTripped"])

    def test_rate_above_threshold_would_trip(self):
        d = det(threshold=10 ** 12, window=120, rate=10 ** 12 + 1)
        w = d.spend_rate_watch(DEFENDER, "0x64")
        self.assertTrue(w["wouldTrip"])
        self.assertFalse(w["breakerTripped"])

    def test_rate_equal_to_threshold_does_not_trip(self):
        """evaluateAndTrip trips on STRICTLY greater (getSpendRate >
        threshold), so rate == threshold must not trip."""
        d = det(threshold=10 ** 12, window=120, rate=10 ** 12)
        w = d.spend_rate_watch(DEFENDER, "0x64")
        self.assertFalse(w["wouldTrip"])

    def test_breaker_state_reported(self):
        d = det(threshold=10 ** 12, window=120, rate=10 ** 12 + 1,
                breaker_tripped=True)
        w = d.spend_rate_watch(DEFENDER, "0x64")
        self.assertTrue(w["wouldTrip"])
        self.assertTrue(w["breakerTripped"])

    def test_unreadable_rate_is_unknown_not_fatal(self):
        d = det(threshold=10 ** 12, window=120, get_rate_raises=True)
        w = d.spend_rate_watch(DEFENDER, "0x64")
        self.assertTrue(w["configured"])
        self.assertFalse(w["rateKnown"])
        self.assertIn("unreadable", w["reason"])

    def test_unreadable_config_is_not_configured(self):
        d = det(threshold_raises=True)
        w = d.spend_rate_watch(DEFENDER, "0x64")
        self.assertFalse(w["configured"])


class TestSpendRateWatchRun(unittest.TestCase):
    def test_run_reports_watch_section(self):
        report = det(threshold=10 ** 12, window=120,
                     rate=5 * 10 ** 11).run()
        w = report["spendRateWatch"]
        self.assertTrue(w["configured"])
        self.assertFalse(w["wouldTrip"])
        self.assertFalse(report["attention"])

    def test_would_trip_is_attention_not_verdict(self):
        report = det(threshold=10 ** 12, window=120,
                     rate=2 * 10 ** 12).run()
        w = report["spendRateWatch"]
        self.assertTrue(w["wouldTrip"])
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertTrue(report["attention"])
        self.assertTrue(any("evaluateAndTrip() would trip" in r
                            for r in report["reasons"]))
        self.assertTrue(any("does NOT call evaluateAndTrip" in r
                            for r in report["reasons"]))

    def test_unconfigured_defender_is_quiet(self):
        """Threshold 0 (the default): the section reports
        configured=False and the run is exactly the pre-8.5.60 run."""
        report = det(threshold=0, window=120).run()
        self.assertFalse(report["spendRateWatch"]["configured"])
        self.assertFalse(report["attention"])
        self.assertEqual(report["verdict"], "HEALTHY")

    def test_unreadable_rate_is_attention_not_verdict(self):
        report = det(threshold=10 ** 12, window=120,
                     get_rate_raises=True).run()
        w = report["spendRateWatch"]
        self.assertTrue(w["configured"])
        self.assertFalse(w["rateKnown"])
        self.assertTrue(report["attention"])
        self.assertEqual(report["verdict"], "HEALTHY")
        self.assertTrue(any("trip condition cannot be checked" in r
                            for r in report["reasons"]))

    def test_watch_reads_pinned_block(self):
        """The defender reads are pinned to the snapshot block tag
        (hex(b0)), not 'latest' — the watch describes the same state
        the funding verdict was computed from."""
        chain = DefenderChain(threshold=10 ** 12, window=120, rate=1)
        make_detector(chain).run()
        pinned = [c for c in chain.calls
                  if c[0] == "eth_call"
                  and c[1][0]["data"][:10] == SELECTORS["spendRateThreshold"]]
        self.assertEqual(len(pinned), 1)
        self.assertEqual(pinned[0][1][1], hex(100))


if __name__ == "__main__":
    unittest.main()
