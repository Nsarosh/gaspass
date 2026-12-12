#!/usr/bin/env python3
"""GasPass live sponsorship event monitor — cursor pipeline (Candidate B).

The daemon core the snapshot monitor was missing. The legacy monitor
(`gaspass_monitor.py`) rescans a fixed window every poll: it re-emits
the same alerts, can miss events between windows, has no reorg
handling, no backoff, and no defence against a provider eth_getLogs
span cap tighter than 999. This pipeline fixes exactly that, reusing
the detector for every chain read and verdict (read-only methods only:
eth_chainId / eth_blockNumber / eth_getBlockByNumber / eth_getCode /
eth_call / eth_getLogs). No signer, no key, no broadcast path.

ONE POLL:
  1. Read state (atomic write; corrupt state fails closed — see below).
  2. eth_blockNumber -> head; target = head - confirmations
     (default 2). Scan range is [cursor+1, target], capped per poll
     (max_scan_blocks_per_poll, default 10,000) so a long outage
     catches up over several polls instead of one giant scan. The
     cursor NEVER jumps a gap: it advances only after the full range
     scanned successfully, and only to the end of that range.
  3. Reorg continuity: the stored cursor_block_hash must match the
     chain's hash at cursor_block. On mismatch, search backwards for
     a common ancestor within rewind_blocks (default 64) using stored
     block hashes; found -> ALERT_RETRACTED for every alerted event
     above the ancestor, cursor rewinds, rescan proceeds in the same
     poll. Not found -> fail-closed UNKNOWN + operator alert, cursor
     unchanged (never skip, never guess).
  4. Detector run over the scan range (funding verdict, fallback /
     SpendSettled / paymaster-observable events, storm signals) plus
     defender/registry observable scans. Range errors from
     eth_getLogs halve the learned max_log_span (bounded, persisted)
     and retry the same range; other failures -> UNKNOWN alert,
     cursor unchanged.
  5. Alerts are deduplicated across runs by (blockHash, logIndex)
     against a bounded ring in state: one alert per event, ever
     (until ring eviction). Removed-flag logs retract a previously
     alerted event and are never alerted as new. Funding verdict
     alerts are transition-only with a configurable reminder
     cooldown; storm STARTED/CLEARED transitions use a rolling
     storm_window_blocks signal count.
  6. Every alert carries provenance: chainId, blockNumber,
     blockHash, txHash, logIndex, emitter, topic0, cursor_range,
     rpc_host (host only — never credentials, path, or query).

BACKOFF: daemon delay after a failed poll is exponential
(base 5s, doubling, cap 300s) + jitter, driven by consecutive_errors;
an HTTP 429 Retry-After is respected as a floor up to a 1h ceiling
(untrusted header; R2-S1). A successful
poll resets to the poll interval.

CORRUPT STATE: preserved + MONITOR_STATE_CORRUPT alert (legacy
behaviour), and the cursor is NOT silently reset to head (that would
skip an unscanned gap): polls fail closed to UNKNOWN until the
operator configures start_block to resume from a known block.

Standard library only. No web3, no requests.
"""

from __future__ import annotations

import datetime
import json
import math
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
import gaspass_monitor as _mon  # noqa: E402  (state/alert helpers, reused)

EXIT_HEALTHY = 0
EXIT_BRICKED_HALTED = 2
EXIT_UNKNOWN_STALE = 3
EXIT_STORM = 4

DEFAULT_CONFIRMATIONS = 2
DEFAULT_REWIND_BLOCKS = 64
DEFAULT_MAX_SCAN_BLOCKS = 10_000
DEFAULT_ALERT_RING_SIZE = 4096
DEFAULT_FUNDING_COOLDOWN_SECONDS = 3600
DEFAULT_BACKOFF_BASE_SECONDS = 5.0
DEFAULT_BACKOFF_CAP_SECONDS = 300.0
DEFAULT_STORM_WINDOW_BLOCKS = 1000
# Alchemy Free caps eth_getLogs at 10 blocks per query -> span 9.
ALCHEMY_FREE_MAX_LOG_SPAN = 9

_RANGE_ERROR_HINTS = (
    "-32602", "range", "too many blocks", "block range", "exceeds",
    "span", "limit", "10 blocks", "query returned more",
)
_RETRY_AFTER_RE = re.compile(r"Retry-After ([0-9]+(?:\.[0-9]+)?)s")

_SEVERITY = {
    "CircuitBreakerTripped": "warning",
    "GlobalPaused": "warning",
    "Paused": "warning",
    "PolicyRevoked": "warning",
    "PolicyPaused": "warning",
    "SpendSettledAfterRevoke": "warning",
    "SpendRecordFailed": "warning",
    "StreamDailySpendRecordFailed": "warning",
    "ReservationSettleFailed": "warning",
    "DefenderReportFailed": "warning",
    "QuotaEngineConsumeFailed": "warning",
    "Unpaused": "info",
    "GlobalUnpaused": "info",
    "CircuitBreakerReset": "info",
}


# R2-S1: ceiling for an honoured Retry-After. The header (and any value
# parsed back out of reason text) is untrusted RPC output: 'inf', '1e999'
# or 999999999 honoured uncapped as a floor would sleep the daemon —
# and blind the detector — effectively forever. Finite values are
# honoured up to this ceiling; non-finite values are ignored.
MAX_RETRY_AFTER_SECONDS = 3600.0

# Round 9 S1: bound on the batch eth_getBlockByNumber response body,
# mirroring RpcClient's 8 MiB single-call bound (DAY1-S2). The batch
# path read resp.read() unbounded, so a malicious/broken RPC could
# OOM the monitor through the one path the earlier bound missed.
# Oversize is treated as a garbled batch: sequential fallback, where
# every call is individually bounded.
MAX_BATCH_RESPONSE_BYTES = 8 * 1024 * 1024


def _finite_seconds(value, default, ceiling):
    """Coerce to a finite float in [0, ceiling]; default when the value
    is non-numeric, NaN, or infinite (R2-S1 config/header hardening)."""
    try:
        v = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(v):
        return default
    return min(ceiling, max(0.0, v))


def backoff_delay(consecutive_errors, base=DEFAULT_BACKOFF_BASE_SECONDS,
                  cap=DEFAULT_BACKOFF_CAP_SECONDS, retry_after=None,
                  rng=None):
    """Exponential backoff + jitter for the daemon sleep after a
    failed poll. errors<=0 -> 0 (caller uses the poll interval).
    Retry-After is a floor (never shortened by the cap) up to the
    MAX_RETRY_AFTER_SECONDS ceiling for untrusted values (R2-S1)."""
    if consecutive_errors is None or consecutive_errors <= 0:
        return 0.0
    base = _finite_seconds(base, DEFAULT_BACKOFF_BASE_SECONDS, 3600.0)
    cap = _finite_seconds(cap, DEFAULT_BACKOFF_CAP_SECONDS, 86400.0)
    exp = min(cap, base * (2 ** min(consecutive_errors - 1, 30)))
    jitter = (rng or random).uniform(0.0, exp * 0.25)
    delay = exp + jitter
    if retry_after is not None:
        delay = max(delay, _finite_seconds(retry_after, 0.0,
                                           MAX_RETRY_AFTER_SECONDS))
    return delay


def _utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _rpc_host(url) -> str | None:
    try:
        parts = urllib.parse.urlsplit(url or "")
        if not parts.hostname:
            return None
        return (f"{parts.hostname}:{parts.port}" if parts.port
                else parts.hostname)
    except (ValueError, AttributeError):
        return None


def _hex_int(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.startswith("0x"):
        try:
            return int(value, 16)
        except ValueError:
            return None
    return None


class CursorPipeline:
    """Persistent-cursor event pipeline. cfg is the monitor config
    dict (new keys read with .get defaults so legacy cfg dicts work).
    detector_module is the loaded gaspass_detector module; transport
    is an optional fake-transport callable for tests (None = real
    HTTP via rpc_url)."""

    def __init__(self, cfg, detector_module, transport=None,
                 now_fn=None, rng=None):
        self.cfg = cfg
        self.det = detector_module
        self.transport = transport
        self.now_fn = now_fn or time.time
        self.rng = rng
        self._stop = False
        self.rpc_calls = 0
        self._rpc = detector_module.RpcClient(cfg["rpc_url"],
                                              transport=transport)

    # -- config helpers -------------------------------------------------
    def _cfg(self, key, default):
        value = self.cfg.get(key)
        return default if value is None else value

    def _cfg_int(self, key, default, minimum, maximum):
        """R7: direct cfg dicts bypass build_config; a junk value
        (str/NaN/negative) must fall back to the default, never crash
        int() mid-poll or silently disable a bound."""
        v = self._cfg(key, default)
        if isinstance(v, bool) or not isinstance(v, (int, float)) \
                or not math.isfinite(v):
            return default
        return max(minimum, min(maximum, int(v)))

    def _cooldown(self):
        return _finite_seconds(
            self._cfg("funding_reminder_cooldown_seconds",
                      DEFAULT_FUNDING_COOLDOWN_SECONDS),
            float(DEFAULT_FUNDING_COOLDOWN_SECONDS), 7 * 86400.0)

    @property
    def confirmations(self):
        return self._cfg_int("confirmations", DEFAULT_CONFIRMATIONS,
                             0, 100000)

    @property
    def rewind_blocks(self):
        return self._cfg_int("rewind_blocks", DEFAULT_REWIND_BLOCKS,
                             0, 1000000)

    def stop(self):
        self._stop = True

    # -- RPC (counted; read-only methods only) --------------------------
    def _call(self, method, params):
        self.rpc_calls += 1
        return self._rpc.call(method, params)

    def _block_hash(self, number):
        block = self._call("eth_getBlockByNumber", [hex(number), False])
        if not isinstance(block, dict):
            return None
        h = block.get("hash")
        return h.lower() if isinstance(h, str) else None

    def _block_hashes(self, numbers):
        """{number: hash} for many heights. Real HTTP uses ONE
        JSON-RPC batch request (hash tracking would otherwise cost
        one round-trip per block and the cursor would fall behind a
        ~1s-block chain at public-RPC latency — measured in the
        Candidate B live soak). Fake transports answer sequentially.
        A batch failure falls back to sequential calls; a 429 raises
        RateLimitedError so backoff honours Retry-After."""
        numbers = list(numbers)
        if not numbers:
            return {}
        if self.transport is not None or len(numbers) == 1:
            out = {}
            for n in numbers:
                h = self._block_hash(n)
                if h:
                    out[n] = h
            return out
        body = json.dumps([
            {"jsonrpc": "2.0", "id": i, "method": "eth_getBlockByNumber",
             "params": [hex(n), False]}
            for i, n in enumerate(numbers)]).encode()
        req = urllib.request.Request(
            self.cfg["rpc_url"], data=body,
            headers={"Content-Type": "application/json"})
        self.rpc_calls += 1
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read(MAX_BATCH_RESPONSE_BYTES + 1)
                if len(raw) > MAX_BATCH_RESPONSE_BYTES:
                    raise ValueError(
                        "batch RPC response exceeds "
                        f"{MAX_BATCH_RESPONSE_BYTES} byte bound")
                payload = json.loads(raw.decode())
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                retry_after = None
                try:
                    raw = exc.headers.get("Retry-After") \
                        if exc.headers else None
                    retry_after = (_finite_seconds(
                        raw, None, MAX_RETRY_AFTER_SECONDS)
                        if raw is not None else None)
                except (TypeError, ValueError):
                    retry_after = None
                raise self.det.RateLimitedError(
                    "RPC rate limited (HTTP 429) on batch "
                    "eth_getBlockByNumber", retry_after=retry_after) \
                    from exc
            payload = None
        except (urllib.error.URLError, ValueError, UnicodeDecodeError):
            payload = None
        if not isinstance(payload, list):
            # Batch unsupported / garbled: sequential fallback.
            out = {}
            for n in numbers:
                h = self._block_hash(n)
                if h:
                    out[n] = h
            return out
        out = {}
        for item in payload:
            if not isinstance(item, dict):
                continue
            idx = item.get("id")
            block = item.get("result")
            if isinstance(idx, int) and 0 <= idx < len(numbers) \
                    and isinstance(block, dict) \
                    and isinstance(block.get("hash"), str):
                out[numbers[idx]] = block["hash"].lower()
        return out

    # -- alert plumbing ---------------------------------------------------
    def _provenance(self, cursor_range, event=None, topic0=None):
        ev = event or {}
        return {
            "chainId": self.cfg.get("chain_id"),
            "blockNumber": _hex_int(ev.get("blockNumber")),
            "blockHash": ev.get("blockHash"),
            "txHash": ev.get("txHash") or ev.get("transactionHash"),
            "logIndex": _hex_int(ev.get("logIndex")),
            "emitter": ev.get("address"),
            "topic0": topic0,
            "cursor_range": cursor_range,
            "rpc_host": _rpc_host(self.cfg.get("rpc_url")),
        }

    def _emit(self, alert, out, alerts):
        if "message" in alert:
            alert["message"] = _mon.sanitize_alert_message(
                alert["message"])
        alert.setdefault("ts", _utc_now())
        alert.setdefault("paymaster", self.cfg.get("paymaster"))
        alert.setdefault("chain_id", self.cfg.get("chain_id"))
        try:
            _mon.append_alert(self.cfg["alert_log"], alert)
        except OSError as exc:
            print(f"[PIPELINE] WARNING: could not append to alert log: "
                  f"{exc}", file=sys.stderr)
        webhook = self.cfg.get("webhook_url")
        if webhook:
            try:
                _mon.post_webhook(webhook, alert)
            except Exception as exc:  # noqa: BLE001 best-effort delivery
                print(f"[PIPELINE] WARNING: webhook POST failed: {exc}",
                      file=sys.stderr)
        print(f"[PIPELINE] {alert['type']} severity={alert['severity']} "
              f"{alert.get('message', '')}", file=out)
        alerts.append(alert)

    def _topic0(self, name):
        for table in (getattr(self.det, "EVENT_TOPICS", {}),
                      getattr(self.det, "OBSERVABLE_TOPICS", {})):
            if name in table:
                return table[name]
        if name == "StreamCancelled":
            return getattr(self.det, "CANCEL_TOPIC", None)
        if name == "PostOpRevertReason":
            return getattr(self.det, "POST_OP_REVERT_TOPIC", None)
        if name == "UserOperationEvent":
            return getattr(self.det, "UOE_TOPIC", None)
        return None

    # -- state ------------------------------------------------------------
    def _load_state(self, out, alerts):
        """Returns (state, corrupt). Corrupt state is preserved and
        alerted; the caller fails closed (no silent cursor reset)."""
        try:
            return _mon.read_state(self.cfg["state_file"]), False
        except _mon.StateFileCorrupt as exc:
            backup = _mon._backup_corrupt_state(self.cfg["state_file"])
            self._emit({
                "type": "MONITOR_STATE_CORRUPT", "severity": "error",
                "message": f"{exc} — cursor/alert tracking lost; corrupt "
                           f"file preserved at "
                           f"{backup or '(backup failed)'}; failing "
                           f"closed to UNKNOWN until the operator sets "
                           f"start_block (the cursor is never silently "
                           f"reset to head — that would skip a gap)",
                "backup": backup,
                **self._provenance(None),
            }, out, alerts)
            return {}, True

    def _save_state(self, state):
        try:
            _mon.write_state(self.cfg["state_file"], state)
        except OSError as exc:
            print(f"[PIPELINE] WARNING: could not write state file: "
                  f"{exc}", file=sys.stderr)

    # -- detector construction -------------------------------------------
    def _make_detector(self, max_log_span):
        kwargs = dict(
            rpc_url=self.cfg["rpc_url"],
            paymaster=self.cfg["paymaster"],
            chain_id=self.cfg.get("chain_id", 688689),
            max_block_age_seconds=self._cfg("max_block_age_seconds", 300),
            storm_alert=bool(self._cfg("storm_alert", True)),
            storm_max_events=self._cfg_int("storm_max_events", 10,
                                           1, 1000000),
            uoe_monitor=bool(self._cfg("uoe_monitor", False)),
            pinned_stream_id=self.cfg.get("pinned_stream_id"),
            cancel_watch=bool(self._cfg("cancel_watch", False)),
            post_op_revert_watch=bool(
                self._cfg("postop_revert_watch", False)),
            max_log_span=max(0, int(max_log_span))
            if isinstance(max_log_span, (int, float))
            and not isinstance(max_log_span, bool)
            and math.isfinite(max_log_span) else 999,
        )
        if self.transport is not None:
            kwargs["transport"] = self.transport
        return self.det.GasPassDetector(**kwargs)

    # -- one poll ----------------------------------------------------------
    def poll_once(self, out=None) -> dict:
        out = out if out is not None else sys.stdout
        self.rpc_calls = 0
        alerts: list = []
        state, corrupt = self._load_state(out, alerts)
        start_block = self.cfg.get("start_block")
        if corrupt and start_block is None:
            state.update({
                "last_run_utc": _utc_now(), "last_verdict": "UNKNOWN",
                "last_exit": EXIT_UNKNOWN_STALE,
                "cursor_reset_required": True,
                "consecutive_errors":
                    _mon.safe_nonneg_int(
                        state.get("consecutive_errors")) + 1,
            })
            self._save_state(state)
            return self._result(EXIT_UNKNOWN_STALE, alerts, state,
                                error="state corrupt; start_block required")
        if corrupt:
            state = {"cursor_reset_required": False}
        if state.get("cursor_reset_required") and start_block is None:
            self._maybe_unknown_alert(
                state, out, alerts, "cursor_reset_required",
                "cursor reset required after corrupt state; set "
                "start_block to resume — failing closed, gap not skipped")
            state["consecutive_errors"] = \
                _mon.safe_nonneg_int(
                    state.get("consecutive_errors")) + 1
            state.update({"last_run_utc": _utc_now(),
                          "last_verdict": "UNKNOWN",
                          "last_exit": EXIT_UNKNOWN_STALE})
            self._save_state(state)
            return self._result(EXIT_UNKNOWN_STALE, alerts, state,
                                error="cursor reset required")

        learned_span = state.get("learned_max_log_span")
        if learned_span is None:
            learned_span = self._cfg("max_log_span", 999)
        # DAY1-S2: valid-JSON-but-wrong-type state must fail closed to
        # UNKNOWN, never crash the daemon or be silently trusted.
        try:
            learned_span = int(learned_span)
            if isinstance(state.get("learned_max_log_span"), bool) \
                    or learned_span < 0:
                raise ValueError("learned_max_log_span")
            _cursor_v = state.get("cursor_block")
            if _cursor_v is not None and (
                    isinstance(_cursor_v, bool)
                    or not isinstance(_cursor_v, int) or _cursor_v < 0):
                raise ValueError("cursor_block")
            for _k in ("alerted_events", "storm_signals"):
                _v = state.get(_k)
                if _v is not None and (not isinstance(_v, list) or
                                       not all(isinstance(e, dict) for e in _v)):
                    raise ValueError(_k)
            _hashes_v = state.get("recent_block_hashes")
            if _hashes_v is not None and not isinstance(_hashes_v, dict):
                raise ValueError("recent_block_hashes")
            if isinstance(_hashes_v, dict):
                for _hk, _hv in _hashes_v.items():
                    if int(_hk) < 0:
                        raise ValueError("recent_block_hashes key")
                    if not isinstance(_hv, str):
                        raise ValueError("recent_block_hashes value")
            # R7: every other state field the poll arithmetic touches.
            # Valid-JSON-but-wrong-type values (block_number="x",
            # consecutive_errors="x", last_*_epoch="x") previously
            # crashed poll_once with TypeError/ValueError instead of
            # failing closed to UNKNOWN with an operator alert.
            _ce = state.get("consecutive_errors")
            if _ce is not None and (isinstance(_ce, bool)
                                    or not isinstance(_ce, int)
                                    or _ce < 0):
                raise ValueError("consecutive_errors")
            for _k in ("last_storm_alert_epoch",
                       "last_funding_alert_epoch",
                       "last_unknown_alert_epoch"):
                _v = state.get(_k)
                if _v is not None and (isinstance(_v, bool)
                                       or not isinstance(_v, (int, float))
                                       or not math.isfinite(_v)):
                    raise ValueError(_k)
            for _k in ("cursor_block_hash", "last_unknown_key",
                       "last_funding_verdict", "last_verdict"):
                _v = state.get(_k)
                if _v is not None and not isinstance(_v, str):
                    raise ValueError(_k)
            if state.get("storm_active") is not None and not isinstance(
                    state.get("storm_active"), bool):
                raise ValueError("storm_active")
            for _e in state.get("alerted_events") or []:
                if not isinstance(_e.get("key"), str):
                    raise ValueError("alerted_events.key")
                for _k in ("block_number", "log_index"):
                    _v = _e.get(_k)
                    if _v is not None and (isinstance(_v, bool)
                                           or not isinstance(_v, int)
                                           or _v < 0):
                        raise ValueError(f"alerted_events.{_k}")
                for _k in ("type", "event", "block_hash", "tx_hash",
                           "emitter", "topic0"):
                    _v = _e.get(_k)
                    if _v is not None and not isinstance(_v, str):
                        raise ValueError(f"alerted_events.{_k}")
            for _e in state.get("storm_signals") or []:
                if not isinstance(_e.get("key"), str):
                    raise ValueError("storm_signals.key")
                _v = _e.get("block")
                if isinstance(_v, bool) or not isinstance(_v, int) \
                        or _v < 0:
                    raise ValueError("storm_signals.block")
        except (TypeError, ValueError) as exc:
            return self._fail(
                state, out, alerts,
                self.det.MalformedResponse(
                    f"state file field type invalid ({exc}); failing "
                    f"closed — operator must inspect/reset state"),
                999)

        try:
            chain_id = _hex_int(self._call("eth_chainId", []))
            if chain_id != self.cfg.get("chain_id", 688689):
                raise self.det.ChainMismatch(
                    f"chain id {chain_id} != expected "
                    f"{self.cfg.get('chain_id', 688689)}")
            head = _hex_int(self._call("eth_blockNumber", []))
            if head is None:
                raise self.det.MalformedResponse(
                    "eth_blockNumber returned non-hex")
        except Exception as exc:  # noqa: BLE001 fail-closed
            return self._fail(state, out, alerts, exc, learned_span)

        target = head - self.confirmations
        cursor = state.get("cursor_block")
        cursor_hash = state.get("cursor_block_hash")
        hashes = dict(state.get("recent_block_hashes") or {})
        ring = list(state.get("alerted_events") or [])
        storm_signals = list(state.get("storm_signals") or [])

        # Reorg continuity check.
        if cursor is not None:
            if not cursor_hash:
                exc = self.det.MalformedResponse(
                    "state has cursor_block without cursor_block_hash; "
                    "continuity cannot be verified — failing closed")
                return self._fail(state, out, alerts, exc, learned_span)
            try:
                current = self._block_hash(cursor) if cursor <= head else None
            except Exception as exc:  # noqa: BLE001
                return self._fail(state, out, alerts, exc, learned_span)
            if current != cursor_hash.lower():
                ancestor = None
                try:
                    heights = [b for b in range(
                        cursor - 1,
                        max(cursor - self.rewind_blocks, 0) - 1, -1)
                        if hashes.get(str(b)) and b <= head]
                    current_hashes = self._block_hashes(heights)
                    for b in heights:
                        if current_hashes.get(b) == \
                                hashes[str(b)].lower():
                            ancestor = b
                            break
                except Exception as exc:  # noqa: BLE001
                    return self._fail(state, out, alerts, exc, learned_span)
                if ancestor is None:
                    self._emit({
                        "type": "REORG_BEYOND_BOUND", "severity": "error",
                        "message": f"cursor block {cursor} hash "
                                   f"{cursor_hash} no longer on chain "
                                   f"and no common ancestor within "
                                   f"{self.rewind_blocks} blocks — "
                                   f"fail-closed UNKNOWN, cursor "
                                   f"unchanged, operator action required",
                        **self._provenance(
                            {"from": cursor + 1, "to": target}),
                    }, out, alerts)
                    state["consecutive_errors"] = \
                        _mon.safe_nonneg_int(
                            state.get("consecutive_errors")) + 1
                    state.update({"last_run_utc": _utc_now(),
                                  "last_verdict": "UNKNOWN",
                                  "last_exit": EXIT_UNKNOWN_STALE,
                                  "learned_max_log_span": learned_span})
                    self._save_state(state)
                    return self._result(EXIT_UNKNOWN_STALE, alerts, state,
                                        head=head, target=target,
                                        error="reorg beyond bound")
                # Retract alerts above the ancestor, rewind, rescan.
                kept = []
                for entry in ring:
                    if (entry.get("block_number") is not None
                            and entry["block_number"] > ancestor):
                        self._emit({
                            "type": "ALERT_RETRACTED",
                            "severity": "warning",
                            "message": f"reorg: retracting "
                                       f"{entry.get('type')} for "
                                       f"{entry.get('event')} at block "
                                       f"{entry['block_number']} "
                                       f"(common ancestor {ancestor})",
                            "retracted_key": entry.get("key"),
                            "event": entry.get("event"),
                            **self._provenance(
                                {"from": ancestor + 1, "to": target},
                                {"blockNumber": entry["block_number"],
                                 "blockHash": entry.get("block_hash"),
                                 "txHash": entry.get("tx_hash"),
                                 "logIndex": entry.get("log_index"),
                                 "address": entry.get("emitter")},
                                entry.get("topic0")),
                        }, out, alerts)
                    else:
                        kept.append(entry)
                ring = kept
                storm_signals = [s for s in storm_signals
                                 if s.get("block", 0) <= ancestor]
                hashes = {k: v for k, v in hashes.items()
                          if int(k) <= ancestor}
                self._emit({
                    "type": "REORG_DETECTED", "severity": "warning",
                    "message": f"reorg at cursor {cursor}: rewound to "
                               f"common ancestor {ancestor}, rescanning "
                               f"[{ancestor + 1}, {target}]",
                    **self._provenance({"from": ancestor + 1,
                                        "to": target}),
                }, out, alerts)
                cursor = ancestor
                cursor_hash = hashes.get(str(ancestor))

        # Scan range.
        if cursor is None:
            scan_from = self._cfg_int("start_block", max(0, target),
                                      0, 1 << 62) \
                if start_block is not None else max(0, target)
        else:
            scan_from = cursor + 1
        max_scan = self._cfg_int("max_scan_blocks_per_poll",
                                 DEFAULT_MAX_SCAN_BLOCKS, 1, 1000000)
        scan_to = min(target, scan_from + max_scan - 1)
        empty = scan_to < scan_from
        # Funding verdict still needs a detector run on an empty range:
        # scan the cursor block itself (dedupe prevents re-alerts,
        # storm evaluation is skipped for empty ranges).
        run_from = scan_from if not empty else max(0, scan_from - 1)
        run_to = scan_to if not empty else run_from
        cursor_range = {"from": scan_from, "to": scan_to} if not empty \
            else {"from": scan_from, "to": scan_from - 1}

        # Scan with adaptive span halving on range errors.
        report = None
        observable = []
        observable_malformed = []
        retry_after = None
        for _attempt in range(12):
            detector = self._make_detector(learned_span)
            try:
                report = detector.run(from_block=run_from, to_block=run_to)
            except Exception as exc:  # noqa: BLE001 detector.run is
                # supposed to fail closed itself; belt and braces.
                return self._fail(state, out, alerts, exc, learned_span,
                                  cursor_range)
            verdict = report.get("verdict")
            reasons = " ".join(report.get("reasons") or [])
            m = _RETRY_AFTER_RE.search(reasons)
            if m:
                retry_after = float(m.group(1))
            # DAY1-S2: a 429 "rate limit exceeded" contains range hints;
            # halving + immediate retry would amplify load on a
            # throttling provider. Backoff (Retry-After) owns that case.
            _rate_limited = ("rate limit" in reasons.lower()
                             or "too many requests" in reasons.lower()
                             or "429" in reasons)
            range_error = verdict == "UNKNOWN" and not _rate_limited and any(
                h in reasons.lower() for h in _RANGE_ERROR_HINTS)
            observable = []
            observable_malformed = []
            obs_error = None
            if verdict in ("HEALTHY", "BRICKED_SURPLUS",
                           "HALTED_SHORTFALL") and not empty and \
                    self._cfg("observable_watch", True):
                ident = report.get("identity") or {}
                bound = (ident.get("boundPolicyId") or "").lower()
                for emitter, names in (
                        (ident.get("defender"),
                         getattr(self.det, "DEFENDER_OBSERVABLE_NAMES", ())),
                        (ident.get("registry"),
                         getattr(self.det, "REGISTRY_OBSERVABLE_NAMES", ()))):
                    if not emitter or emitter == "0x" + "00" * 20:
                        continue
                    try:
                        res = detector.scan_observable(
                            scan_from, scan_to, emitter, names)
                    except Exception as exc:  # noqa: BLE001
                        obs_error = exc
                        break
                    for ev in res["events"]:
                        if ("policyId" in ev and bound
                                and bound != "0x" + "00" * 32
                                and ev["policyId"].lower() != bound):
                            continue  # foreign policy (F6)
                        observable.append(ev)
                    observable_malformed.extend(res["malformed"])
                    for ev in res.get("removed", []):
                        ring = self._retract_removed(
                            ring, ev, cursor_range, out, alerts)
            if obs_error is not None:
                msg = str(obs_error).lower()
                if any(h in msg for h in _RANGE_ERROR_HINTS) \
                        and learned_span > 0:
                    learned_span = learned_span // 2
                    continue
                return self._fail(state, out, alerts, obs_error,
                                  learned_span, cursor_range)
            if range_error and learned_span > 0:
                learned_span = learned_span // 2
                continue
            break

        verdict = report.get("verdict")
        ident = report.get("identity") or {}
        bound = (ident.get("boundPolicyId") or "").lower()

        # Removed-flag logs from the paymaster scan retract prior alerts.
        for ev in (report.get("eventScan") or {}).get("removedLogs", []):
            ring = self._retract_removed(ring, ev, cursor_range, out,
                                         alerts)

        scan_ok = verdict in ("HEALTHY", "BRICKED_SURPLUS",
                              "HALTED_SHORTFALL") \
            and not observable_malformed
        if not scan_ok:
            # Fail closed: UNKNOWN alert (cooldown-deduped), cursor
            # unchanged, range rescanned next poll — never skipped.
            key = f"unknown:{verdict}:{'obs-malformed' if observable_malformed else 'detector'}"
            self._maybe_unknown_alert(
                state, out, alerts, key,
                f"detector verdict {verdict} over "
                f"[{run_from}, {run_to}] — fail-closed UNKNOWN, "
                f"cursor unchanged at {cursor}, range will be "
                f"rescanned (never skipped): "
                f"{'; '.join((report.get('reasons') or [])[:2])}",
                cursor_range)
            state["consecutive_errors"] = \
                _mon.safe_nonneg_int(
                    state.get("consecutive_errors")) + 1
            state.update({"last_run_utc": _utc_now(),
                          "last_verdict": verdict,
                          "last_exit": EXIT_UNKNOWN_STALE,
                          "learned_max_log_span": learned_span,
                          "alerted_events": ring,
                          "storm_signals": storm_signals,
                          "recent_block_hashes": hashes})
            if cursor is not None:
                state["cursor_block"] = cursor
                state["cursor_block_hash"] = cursor_hash
            self._save_state(state)
            return self._result(EXIT_UNKNOWN_STALE, alerts, state,
                                head=head, target=target,
                                cursor_range=cursor_range,
                                retry_after=retry_after,
                                error=f"verdict {verdict}")

        # Event alerts (alert-once via ring) + storm signals.
        ring_keys = {e.get("key") for e in ring}
        signal_keys = {s.get("key") for s in storm_signals}
        new_events = []
        if not empty:
            events = report.get("events") or {}
            for name in getattr(self.det, "FALLBACK_EVENT_NAMES", ()):
                for ev in events.get(name, []):
                    new_events.append((name, ev, True))
            for ev in events.get("SpendSettled", []):
                if ev.get("streamPortionZero") and (
                        not bound or bound == "0x" + "00" * 32
                        or (ev.get("policyId") or "").lower() == bound):
                    new_events.append(("SpendSettled", ev, True))
            for name in getattr(self.det, "PAYMASTER_OBSERVABLE_NAMES",
                                ()):
                for ev in events.get(name, []):
                    if ("policyId" in ev and bound
                            and bound != "0x" + "00" * 32
                            and ev["policyId"].lower() != bound):
                        continue
                    new_events.append((name, ev, False))
            for ev in observable:
                new_events.append((ev["event"], ev, False))
            canc = report.get("streamCancellations") or {}
            for ev in canc.get("cancellations", []):
                new_events.append(("StreamCancelled", ev, False))
            postop = report.get("postOpReverts") or {}
            for bucket in ("streamDebitFailed", "streamNotFound",
                           "other"):
                for ev in postop.get(bucket, []):
                    new_events.append(("PostOpRevertReason", ev, False))

        for name, ev, is_signal in new_events:
            block_number = _hex_int(ev.get("blockNumber"))
            log_index = _hex_int(ev.get("logIndex"))
            block_hash = ev.get("blockHash")
            if block_hash and log_index is not None:
                key = f"{block_hash.lower()}:{log_index}"
            else:
                key = (f"noidx:{ev.get('txHash') or ev.get('transactionHash')}"
                       f":{name}:{block_number}:{log_index}"
                       f":{str(ev.get('address')).lower()}")
            if is_signal and key not in signal_keys:
                storm_signals.append({"key": key,
                                      "block": block_number or scan_to})
                signal_keys.add(key)
            if key in ring_keys:
                continue
            severity = _SEVERITY.get(name, "warning")
            alert = {
                "type": "SPONSORSHIP_EVENT", "severity": severity,
                "event": name,
                "message": f"{name} at block {block_number} "
                           f"(emitter {ev.get('address')})",
                "event_key": key,
                "decoded": {k: v for k, v in ev.items()
                            if k not in ("removed",)},
                **self._provenance(cursor_range, ev, self._topic0(name)),
            }
            self._emit(alert, out, alerts)
            ring.append({
                "key": key, "type": "SPONSORSHIP_EVENT", "event": name,
                "block_number": block_number, "block_hash": block_hash,
                "log_index": log_index,
                "tx_hash": ev.get("txHash") or ev.get("transactionHash"),
                "emitter": ev.get("address"),
                "topic0": self._topic0(name),
            })
            ring_keys.add(key)
        ring_size = self._cfg_int("alert_ring_size",
                                  DEFAULT_ALERT_RING_SIZE, 1, 1000000)
        if len(ring) > ring_size:
            ring = ring[-ring_size:]

        # Rolling storm evaluation over the storm window.
        storm_window = self._cfg_int("storm_window_blocks",
                                     DEFAULT_STORM_WINDOW_BLOCKS,
                                     1, 10000000)
        storm_signals = [s for s in storm_signals
                         if s.get("block", 0) > scan_to - storm_window]
        storm_count = len(storm_signals)
        threshold = self._cfg_int("storm_max_events", 10, 1, 1000000)
        storm_enabled = bool(self._cfg("storm_alert", True))
        storm_detected = storm_enabled and storm_count >= threshold
        was_storm = bool(state.get("storm_active"))
        cooldown = self._cooldown()
        now = self.now_fn()
        if storm_detected and not was_storm:
            self._emit({
                "type": "STORM_STARTED", "severity": "warning",
                "message": f"fallback storm started: {storm_count} "
                           f"signals >= threshold {threshold} in last "
                           f"{storm_window} blocks",
                "count": storm_count, "threshold": threshold,
                **self._provenance(cursor_range),
            }, out, alerts)
            state["storm_since_utc"] = _utc_now()
            state["last_storm_alert_epoch"] = now
        elif storm_detected and was_storm and \
                (now - float(state.get("last_storm_alert_epoch") or 0)
                 >= cooldown
                 or float(state.get("last_storm_alert_epoch") or 0)
                 > now):  # R7: future epoch never suppresses
            self._emit({
                "type": "FALLBACK_STORM", "severity": "warning",
                "message": f"fallback storm continues: {storm_count} "
                           f"signals >= threshold {threshold} "
                           f"(reminder after cooldown)",
                "count": storm_count, "threshold": threshold,
                **self._provenance(cursor_range),
            }, out, alerts)
            state["last_storm_alert_epoch"] = now
        elif not storm_detected and was_storm and not empty:
            self._emit({
                "type": "STORM_CLEARED", "severity": "info",
                "message": f"fallback storm cleared: {storm_count} "
                           f"signals < threshold {threshold}",
                "count": storm_count, "threshold": threshold,
                **self._provenance(cursor_range),
            }, out, alerts)
            state.pop("storm_since_utc", None)
        if empty:
            storm_detected = was_storm and storm_enabled

        # Funding verdict: transition-only + cooldown reminder.
        last_funding = state.get("last_funding_verdict")
        if verdict in ("BRICKED_SURPLUS", "HALTED_SHORTFALL"):
            _last_funding_epoch = float(
                state.get("last_funding_alert_epoch") or 0)
            due = verdict != last_funding or \
                now - _last_funding_epoch >= cooldown or \
                _last_funding_epoch > now
            if due:
                self._emit({
                    "type": f"FUNDING_{verdict}", "severity": "critical",
                    "message": f"funding verdict {verdict} at block "
                               f"{report.get('latestBlock')}: "
                               f"{'; '.join((report.get('reasons') or [])[:2])}",
                    "verdict": verdict,
                    **self._provenance(cursor_range),
                }, out, alerts)
                state["last_funding_alert_epoch"] = now
        elif verdict == "HEALTHY" and last_funding in (
                "BRICKED_SURPLUS", "HALTED_SHORTFALL"):
            self._emit({
                "type": "FUNDING_RECOVERED", "severity": "info",
                "message": f"funding verdict recovered "
                           f"{last_funding} -> HEALTHY",
                "verdict": verdict,
                **self._provenance(cursor_range),
            }, out, alerts)
        state["last_funding_verdict"] = verdict

        # Advance cursor only now: full range scanned successfully.
        new_cursor = cursor
        new_cursor_hash = cursor_hash
        if not empty:
            try:
                new_cursor_hash = self._block_hash(scan_to)
                if self._cfg("hash_tracking", True):
                    # Store a hash for every scanned height within the
                    # rewind bound of the new cursor, so the ancestor
                    # search can always find the true common ancestor
                    # for a reorg no deeper than rewind_blocks. Bounded
                    # by rewind_blocks extra RPC per poll (default 64;
                    # a normal poll range is far smaller). Disable with
                    # hash_tracking=False to store only cursor/event
                    # hashes (ancestor search then rewinds further or
                    # fails closed more often).
                    want = [b for b in range(
                        max(scan_from,
                            scan_to - self.rewind_blocks + 1), scan_to)
                        if str(b) not in hashes]
                    for b, h in self._block_hashes(want).items():
                        hashes[str(b)] = h
            except Exception as exc:  # noqa: BLE001
                return self._fail(state, out, alerts, exc, learned_span,
                                  cursor_range)
            if not new_cursor_hash:
                exc = self.det.MalformedResponse(
                    f"eth_getBlockByNumber({scan_to}) returned no hash; "
                    f"cursor not advanced")
                return self._fail(state, out, alerts, exc, learned_span,
                                  cursor_range)
            new_cursor = scan_to
            hashes[str(scan_to)] = new_cursor_hash
            for ev_name, ev, _sig in new_events:
                bn = _hex_int(ev.get("blockNumber"))
                if bn is not None and ev.get("blockHash"):
                    hashes[str(bn)] = ev["blockHash"].lower()
            floor = new_cursor - self.rewind_blocks - 8
            hashes = {k: v for k, v in hashes.items()
                      if int(k) >= floor}

        if verdict in ("BRICKED_SURPLUS", "HALTED_SHORTFALL"):
            exit_code = EXIT_BRICKED_HALTED
        elif storm_detected:
            exit_code = EXIT_STORM
        else:
            exit_code = EXIT_HEALTHY

        state.update({
            "last_run_utc": _utc_now(),
            "last_block": report.get("latestBlock"),
            "last_verdict": verdict,
            "last_exit": exit_code,
            "storm_active": storm_detected,
            "storm_count": storm_count,
            "consecutive_errors": 0,
            "cursor_block": new_cursor,
            "cursor_block_hash": new_cursor_hash,
            "recent_block_hashes": hashes,
            "alerted_events": ring,
            "storm_signals": storm_signals,
            "learned_max_log_span": learned_span,
            "cursor_reset_required": False,
        })
        self._save_state(state)
        print(f"[PIPELINE] poll head={head} target={target} "
              f"range={cursor_range} cursor={new_cursor} "
              f"verdict={verdict} storm={storm_count}/{threshold} "
              f"alerts={len(alerts)} rpc_calls={self.rpc_calls} "
              f"exit={exit_code}", file=out)
        return self._result(exit_code, alerts, state, head=head,
                            target=target, cursor_range=cursor_range,
                            report=report)

    def _retract_removed(self, ring, ev, cursor_range, out, alerts):
        block_hash = ev.get("blockHash")
        log_index = _hex_int(ev.get("logIndex"))
        key = (f"{block_hash.lower()}:{log_index}"
               if block_hash and log_index is not None else None)
        kept = []
        for entry in ring:
            if key and entry.get("key") == key:
                self._emit({
                    "type": "ALERT_RETRACTED", "severity": "warning",
                    "message": f"removed-flag log retracts "
                               f"{entry.get('event')} at block "
                               f"{entry.get('block_number')}",
                    "retracted_key": key, "event": entry.get("event"),
                    **self._provenance(cursor_range, ev,
                                       entry.get("topic0")),
                }, out, alerts)
            else:
                kept.append(entry)
        return kept

    def _maybe_unknown_alert(self, state, out, alerts, key, message,
                             cursor_range=None):
        # R7: one global unknown-alert cooldown. Keying suppression
        # on the exact key let alternating failure modes (A,B,A,B…)
        # emit an alert every poll; the latest key is still recorded
        # in state and the exit code/state stay fail-closed either
        # way. A future last-epoch (clock skew/tampered state) emits
        # and resets instead of suppressing until wall-clock catches up.
        cooldown = self._cooldown()
        now = self.now_fn()
        # _fail() reaches here with the very state that failed
        # validation, so the epoch itself may be junk — never crash
        # on the fail-closed path.
        last = _finite_seconds(
            state.get("last_unknown_alert_epoch"), 0.0, 1e18)
        if state.get("last_unknown_key") is not None \
                and 0 <= now - last < cooldown:
            state["last_unknown_key"] = key
            return
        self._emit({
            "type": "MONITOR_UNKNOWN", "severity": "error",
            "message": message,
            **self._provenance(cursor_range),
        }, out, alerts)
        state["last_unknown_key"] = key
        state["last_unknown_alert_epoch"] = now

    def _fail(self, state, out, alerts, exc, learned_span,
              cursor_range=None):
        retry_after = getattr(exc, "retry_after", None)
        self._maybe_unknown_alert(
            state, out, alerts, f"error:{type(exc).__name__}",
            f"pipeline poll failed {type(exc).__name__}: {exc} — "
            f"fail-closed UNKNOWN (never healthy), cursor unchanged",
            cursor_range)
        state["consecutive_errors"] = \
            _mon.safe_nonneg_int(state.get("consecutive_errors")) + 1
        state.update({"last_run_utc": _utc_now(),
                      "last_verdict": "UNKNOWN",
                      "last_exit": EXIT_UNKNOWN_STALE,
                      "learned_max_log_span": learned_span})
        self._save_state(state)
        return self._result(EXIT_UNKNOWN_STALE, alerts, state,
                            cursor_range=cursor_range,
                            retry_after=retry_after,
                            error=f"{type(exc).__name__}: {exc}")

    def _result(self, exit_code, alerts, state, head=None, target=None,
                cursor_range=None, report=None, retry_after=None,
                error=None):
        errors = _mon.safe_nonneg_int(state.get("consecutive_errors"))
        poll = _finite_seconds(self._cfg("poll_seconds", 60), 60.0, 86400.0)
        if exit_code == EXIT_UNKNOWN_STALE or errors > 0:
            delay = max(poll, backoff_delay(
                errors,
                base=_finite_seconds(
                    self._cfg("backoff_base_seconds",
                              DEFAULT_BACKOFF_BASE_SECONDS),
                    DEFAULT_BACKOFF_BASE_SECONDS, 3600.0),
                cap=_finite_seconds(
                    self._cfg("backoff_cap_seconds",
                              DEFAULT_BACKOFF_CAP_SECONDS),
                    DEFAULT_BACKOFF_CAP_SECONDS, 86400.0),
                retry_after=retry_after, rng=self.rng))
        else:
            delay = poll
        return {
            "exit_code": exit_code, "alerts": alerts, "report": report,
            "error": error, "head": head, "target": target,
            "cursor_block": state.get("cursor_block"),
            "cursor_range": cursor_range,
            "rpc_calls": self.rpc_calls,
            "consecutive_errors": errors,
            "next_delay_seconds": delay,
            "retry_after": retry_after,
        }

    def run_daemon(self, out=None, sleep_fn=None) -> int:
        out = out if out is not None else sys.stdout
        sleep_fn = sleep_fn or time.sleep
        print(f"[PIPELINE] daemon started: rpc_host="
              f"{_rpc_host(self.cfg.get('rpc_url'))} "
              f"paymaster={self.cfg.get('paymaster')} "
              f"poll={self._cfg('poll_seconds', 60)}s "
              f"confirmations={self.confirmations}", file=out)
        while not self._stop:
            try:
                result = self.poll_once(out=out)
                delay = result["next_delay_seconds"]
            except Exception as exc:  # noqa: BLE001 daemon never dies
                print(f"[PIPELINE] ERROR: unexpected failure outside "
                      f"the poll itself: {type(exc).__name__}: {exc} — "
                      f"continuing (fail-closed)", file=sys.stderr)
                delay = backoff_delay(
                    1, base=_finite_seconds(
                        self._cfg("backoff_base_seconds",
                                  DEFAULT_BACKOFF_BASE_SECONDS),
                        DEFAULT_BACKOFF_BASE_SECONDS, 3600.0),
                    cap=_finite_seconds(
                        self._cfg("backoff_cap_seconds",
                                  DEFAULT_BACKOFF_CAP_SECONDS),
                        DEFAULT_BACKOFF_CAP_SECONDS, 86400.0),
                    rng=self.rng)
            slept = 0.0
            while slept < delay and not self._stop:
                step = min(0.5, delay - slept)
                sleep_fn(step)
                slept += step
        print("[PIPELINE] daemon stopped", file=out)
        return 0
