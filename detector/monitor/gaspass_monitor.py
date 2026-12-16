#!/usr/bin/env python3
"""GasPass live-monitoring service — Phase 8.5.65, Sergeant 1 (S2F2).

A thin, read-only polling wrapper around the shipped detector
(`detector/gaspass_detector.py`, repo HEAD cf9e2e9). It does NOTHING the
detector does not already do: every chain read goes through
`GasPassDetector.run()` (eth_call / eth_getCode / eth_blockNumber /
eth_getBlockByNumber / eth_getLogs / eth_chainId only). There is no
signer, no private key, no account, and no broadcast code path anywhere
in this file — the service NEVER sends a transaction, NEVER transfers
funds, NEVER calls a recovery function, NEVER trips a breaker, NEVER
unpauses a contract. A grep for `eth_sendTransaction`,
`eth_sendRawTransaction`, `depositTo`, `rebaselineDeposit`,
`resetCircuitBreaker`, `evaluateAndTrip` (as a call, not a name) must
find nothing executable. (Those words appear only in this docstring and
in read-only report field names.)

WHAT IT DOES (one polling run = one detector run + alert derivation):
  * Runs the detector over the configured scan window (default: the
    detector's own 1,000-block window) and derives machine-readable
    ALERTS from the report:
      - FUNDING_BRICKED / FUNDING_HALTED (critical) — the funding
        verdict itself; exit 2.
      - FALLBACK_STORM (warning) — only when storm alerting is enabled
        AND the C4 threshold is reached; exit 4. A storm NEVER changes
        the funding verdict (detector precedence 2 > 4 > 3 > 0).
      - MONITOR_UNKNOWN / MONITOR_STALE (error) — the detector failed
        closed (UNKNOWN / STALE_OR_CHANGED), or the run raised at all;
        exit 3. An error is NEVER reported as healthy.
      - SPEND_RATE_WOULD_TRIP (warning, attention only) — the C4 #7
        spend-rate watch says evaluateAndTrip() WOULD trip. The service
        does NOT call it (read-only); a guardian/operator must act.
      - POSTOP_DRAIN_SIGNALS (warning, attention only) — C4 #6 drain
        signals (StreamDebitFailed / StreamNotFound). They NEVER fold
        into the F2 storm count (8.5.62 decision, delegated judgment).
      - STREAM_CANCELLATIONS (info, attention only) — C4 #5 cancels,
        each "cancel, revoke status unknown".
      - STORM_STARTED / STORM_CLEARED (info) — transitions of the storm
        state tracked in the state file across runs.
  * Appends every alert as one JSON line to the alert log (default:
    `<state-dir>/alerts.jsonl`) and prints a human summary line.
  * Maintains a state file (default `<state-dir>/state.json`): last
    run time, last block, storm_active, storm_since, last verdict,
    last exit code, consecutive errors. Written atomically. A state
    file that exists but cannot be parsed is CORRUPT: the corrupt
    bytes are preserved (`<state-file>.corrupt.<ts>.<pid>`), a
    MONITOR_STATE_CORRUPT alert is emitted, and the run
    conservatively assumes a storm was active until a clean run
    clears it — storm tracking is NEVER silently reset (8.5.66 B-05).
    A missing state file is a fresh start, not corruption.
  * Optionally POSTs each alert to a webhook URL (env/config only;
    default OFF; a webhook failure is logged and never fatal).

MODES:
  * --once: a single run; exit code = detector exit code (0 healthy,
    2 bricked/halted, 3 unknown/stale/error, 4 storm, 1 usage error).
    Suitable for cron.
  * --daemon: loop forever (poll interval from config, default 60 s),
    handling SIGINT/SIGTERM gracefully. A failed run logs a
    MONITOR_ERROR alert and retries after the poll interval — the
    daemon NEVER exits on a chain error and NEVER reports healthy on
    a failed run.

DEFAULTS (C4, 8.5.62 — delegated judgment, NOT an owner YES):
  * Storm alerting ON by default since Candidate B (F2 fix;
    --no-storm-alert opts out), threshold 10 signals/window.
    Cursor pipeline mode: --cursor (see detector/monitor/README.md).
  * --cancel-watch OFF, --postop-revert-watch OFF, --uoe-monitor OFF.
  * Chain 688689 (Pharos Atlantic Testnet); RPC default
    http://127.0.0.1:8557 (local Anvil rehearsal endpoint). For live
    Atlantic monitoring the operator sets rpc_url explicitly.
  * Enabling any of the above is an OPERATOR decision; this file
    changes no shipped detector default.

CONFIG PRECEDENCE: CLI flags > environment (GASPASS_MONITOR_*) >
config file (--config JSON) > built-in defaults. A config file is
optional; the service runs with defaults + --paymaster alone.

FAIL-CLOSED: any exception in a run (RPC down, malformed response,
wrong address, chain mismatch, detector bug) produces a MONITOR_ERROR
alert and exit 3 (--once) or a logged error + retry (--daemon). The
service never prints HEALTHY for a run that did not complete.

LIVE-ONLY REMAINDER (what this service cannot prove without a live
deployment): see S1_Live_Service_Report.md §6. In short: live
PostOpRevertReason decoding is INCONCLUSIVE until real live logs are
observed; the storm-threshold calibration (10 signals ≈ 5 episodes)
is rehearsal evidence, not live evidence; webhook delivery and
operator response have no live proof.

Standard library only. No web3, no requests.
"""

from __future__ import annotations

import argparse
import datetime
import importlib.util
import json
import math
import os
import re
import signal
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

# ---------------------------------------------------------------------------
# Defaults (C4 thresholds — see module docstring; delegated judgment)
# ---------------------------------------------------------------------------
DEFAULT_RPC_URL = "http://127.0.0.1:8557"
DEFAULT_CHAIN_ID = 688689
DEFAULT_POLL_SECONDS = 60
DEFAULT_STORM_MAX_EVENTS = 10
# Relative to this file (detector/monitor/ -> detector/), so the service
# works from any checkout/worktree, not one operator's home directory.
DEFAULT_DETECTOR_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# The RPC methods the service (via the detector) is allowed to issue.
# Anything else — above all any send — is a bug, and the test suite
# asserts the issued set stays inside this list.
READ_ONLY_METHODS = frozenset({
    "eth_chainId", "eth_blockNumber", "eth_getBlockByNumber",
    "eth_getCode", "eth_call", "eth_getLogs", "net_version",
})

EXIT_HEALTHY = 0
EXIT_USAGE = 1
EXIT_BRICKED_HALTED = 2
EXIT_UNKNOWN_STALE = 3
EXIT_STORM = 4

_ENV_PREFIX = "GASPASS_MONITOR_"


def _redact_url_host(url) -> str:
    """Host-only form of a URL for logs / --print-config.

    Bug-hunt 2026-12-16 10:30: rpc_url paths commonly carry an API
    key (e.g. /v2/<key>); printing the full URL in the daemon log
    and --print-config leaked it into log files. Scheme + host
    (+port) is enough to identify the endpoint.
    """
    try:
        parts = urllib.parse.urlsplit(url or "")
    except (ValueError, AttributeError):
        return "<redacted>"
    if not parts.hostname:
        return "<redacted>"
    host = parts.hostname
    try:
        port = parts.port
    except ValueError:
        return "<redacted>"
    if port:
        host = f"{host}:{port}"
    return f"{parts.scheme}://{host}/…" if parts.scheme else f"{host}/…"


# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
def _parse_bool(value, what: str) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        low = value.strip().lower()
        if low in ("1", "true", "yes", "on"):
            return True
        if low in ("0", "false", "no", "off"):
            return False
    raise ValueError(f"{what}: not a boolean: {value!r}")


def _parse_int(value, what: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        if isinstance(value, str):
            try:
                return int(value, 0)
            except ValueError:
                pass
        raise ValueError(f"{what}: not an int: {value!r}")
    return value


# config key -> (env suffix, kind) ; kind in {"str","int","bool"}
_CONFIG_SPEC = {
    "rpc_url": ("RPC_URL", "str"),
    "paymaster": ("PAYMASTER", "str"),
    "chain_id": ("CHAIN_ID", "int"),
    "poll_seconds": ("POLL_SECONDS", "int"),
    "storm_alert": ("STORM_ALERT", "bool"),
    "storm_max_events": ("STORM_MAX_EVENTS", "int"),
    "cancel_watch": ("CANCEL_WATCH", "bool"),
    "postop_revert_watch": ("POSTOP_REVERT_WATCH", "bool"),
    "uoe_monitor": ("UOE_MONITOR", "bool"),
    "pinned_stream_id": ("PINNED_STREAM_ID", "str"),
    "alert_log": ("ALERT_LOG", "str"),
    "state_file": ("STATE_FILE", "str"),
    "webhook_url": ("WEBHOOK_URL", "str"),
    "detector_dir": ("DETECTOR_DIR", "str"),
    "from_block": ("FROM_BLOCK", "int"),
    "to_block": ("TO_BLOCK", "int"),
    "max_block_age_seconds": ("MAX_BLOCK_AGE_SECONDS", "int"),
    "state_dir": ("STATE_DIR", "str"),
    # Candidate B cursor pipeline.
    "cursor_mode": ("CURSOR_MODE", "bool"),
    "confirmations": ("CONFIRMATIONS", "int"),
    "rewind_blocks": ("REWIND_BLOCKS", "int"),
    "max_log_span": ("MAX_LOG_SPAN", "int"),
    "start_block": ("START_BLOCK", "int"),
    "funding_reminder_cooldown_seconds":
        ("FUNDING_REMINDER_COOLDOWN_SECONDS", "int"),
    "alert_ring_size": ("ALERT_RING_SIZE", "int"),
    "max_scan_blocks_per_poll": ("MAX_SCAN_BLOCKS_PER_POLL", "int"),
    "observable_watch": ("OBSERVABLE_WATCH", "bool"),
}


def _coerce(key: str, value):
    kind = _CONFIG_SPEC[key][1]
    if value is None:
        return None
    if kind == "bool":
        return _parse_bool(value, key)
    if kind == "int":
        return _parse_int(value, key)
    if not isinstance(value, str):
        raise ValueError(f"{key}: not a string: {value!r}")
    return value


def load_config_file(path: str) -> dict:
    with open(path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict):
        raise ValueError(f"config file {path}: top level must be a JSON object")
    out = {}
    for key, value in data.items():
        if key not in _CONFIG_SPEC:
            raise ValueError(f"config file {path}: unknown key {key!r}")
        # Bug-hunt 2026-12-16 10:30: an explicit JSON null used to
        # flow into the numeric validators and crash with TypeError
        # (e.g. storm_max_events: null -> None < 1). Null means
        # "not set": keep the default (or, for paymaster, the
        # required-key usage error below).
        if value is None:
            continue
        out[key] = _coerce(key, value)
    return out


def build_config(cli: argparse.Namespace) -> dict:
    """CLI > env > config file > defaults. Raises ValueError on bad input."""
    cfg: dict = {
        "rpc_url": DEFAULT_RPC_URL,
        "paymaster": None,
        "chain_id": DEFAULT_CHAIN_ID,
        "poll_seconds": DEFAULT_POLL_SECONDS,
        "storm_alert": True,
        "storm_max_events": DEFAULT_STORM_MAX_EVENTS,
        "cancel_watch": False,
        "postop_revert_watch": False,
        "uoe_monitor": False,
        "pinned_stream_id": None,
        "alert_log": None,
        "state_file": None,
        "webhook_url": None,
        "detector_dir": DEFAULT_DETECTOR_DIR,
        "from_block": None,
        "to_block": None,
        "max_block_age_seconds": None,
        "state_dir": None,
        "cursor_mode": False,
        "confirmations": 2,
        "rewind_blocks": 64,
        "max_log_span": 999,
        "start_block": None,
        "funding_reminder_cooldown_seconds": 3600,
        "alert_ring_size": 4096,
        "max_scan_blocks_per_poll": 10000,
        "observable_watch": True,
    }
    if cli.config:
        cfg.update(load_config_file(cli.config))
    for key, (suffix, _kind) in _CONFIG_SPEC.items():
        env_name = _ENV_PREFIX + suffix
        if env_name in os.environ:
            cfg[key] = _coerce(key, os.environ[env_name])
    # CLI flags (only those the user actually passed).
    cli_map = {
        "rpc_url": cli.rpc_url,
        "paymaster": cli.paymaster,
        "chain_id": cli.chain_id,
        "poll_seconds": cli.poll_seconds,
        "storm_alert": cli.storm_alert,
        "storm_max_events": cli.storm_max_events,
        "cancel_watch": cli.cancel_watch,
        "postop_revert_watch": cli.postop_revert_watch,
        "uoe_monitor": cli.uoe_monitor,
        "pinned_stream_id": cli.pinned_stream_id,
        "alert_log": cli.alert_log,
        "state_file": cli.state_file,
        "webhook_url": cli.webhook_url,
        "detector_dir": cli.detector_dir,
        "from_block": cli.from_block,
        "to_block": cli.to_block,
        "max_block_age_seconds": cli.max_block_age_seconds,
        "state_dir": cli.state_dir,
        "cursor_mode": getattr(cli, "cursor_mode", None),
        "confirmations": getattr(cli, "confirmations", None),
        "rewind_blocks": getattr(cli, "rewind_blocks", None),
        "max_log_span": getattr(cli, "max_log_span", None),
        "start_block": getattr(cli, "start_block", None),
        "funding_reminder_cooldown_seconds": getattr(
            cli, "funding_reminder_cooldown_seconds", None),
        "alert_ring_size": getattr(cli, "alert_ring_size", None),
        "max_scan_blocks_per_poll": getattr(
            cli, "max_scan_blocks_per_poll", None),
        "observable_watch": getattr(cli, "observable_watch", None),
    }
    for key, value in cli_map.items():
        if value is not None:
            cfg[key] = value
    # --storm-alert / --no-storm-alert are a mutually exclusive pair;
    # argparse stores the choice in storm_alert (True/False/None).
    if cfg["paymaster"] is None:
        raise ValueError("paymaster is required (--paymaster, "
                         "GASPASS_MONITOR_PAYMASTER, or config file)")
    import re as _re
    if not isinstance(cfg["paymaster"], str) or not _re.fullmatch(
            r"0x[0-9a-fA-F]{40}", cfg["paymaster"]):
        raise ValueError(f"paymaster: not a 20-byte 0x address: {cfg['paymaster']!r}")
    # DAY1-S2 config validation: every numeric bound and URL scheme is
    # checked here so a bad value fails at startup (usage error), not
    # mid-poll as a crash, a silent empty scan, or a non-http fetch.
    # bool is an int subclass: chain_id=True used to pass as chain 1
    # (bug-hunt 2026-12-16) — reject it like every other numeric
    # validator in this file already does.
    if isinstance(cfg["chain_id"], bool) \
            or not isinstance(cfg["chain_id"], int) or cfg["chain_id"] <= 0:
        raise ValueError(f"chain_id must be a positive int, got {cfg['chain_id']!r}")
    for _key in ("rpc_url", "webhook_url"):
        _url = cfg.get(_key)
        if _url is not None:
            _parts = urllib.parse.urlsplit(_url)
            if _parts.scheme not in ("http", "https") or not _parts.hostname:
                raise ValueError(f"{_key}: must be an http(s) URL with a host")
            if _parts.username or _parts.password:
                raise ValueError(f"{_key}: embedded credentials are not accepted")
    for _key, _min in (("from_block", 0), ("to_block", 0),
                       ("start_block", 0), ("max_scan_blocks_per_poll", 1),
                       ("alert_ring_size", 1),
                       ("funding_reminder_cooldown_seconds", 0)):
        _v = cfg.get(_key)
        if _v is not None and _v < _min:
            raise ValueError(f"{_key} must be >= {_min}, got {_v!r}")
    if cfg.get("max_block_age_seconds") is not None \
            and cfg["max_block_age_seconds"] <= 0:
        raise ValueError("max_block_age_seconds must be > 0")
    if cfg.get("pinned_stream_id") is not None and not _re.fullmatch(
            r"0x[0-9a-fA-F]{64}", cfg["pinned_stream_id"] or ""):
        raise ValueError("pinned_stream_id: not a 32-byte 0x value")
    if cfg["storm_max_events"] < 1:
        raise ValueError(f"storm_max_events must be >= 1, got {cfg['storm_max_events']!r}")
    if cfg.get("confirmations") is not None and cfg["confirmations"] < 0:
        raise ValueError("confirmations must be >= 0")
    if cfg.get("rewind_blocks") is not None and cfg["rewind_blocks"] < 0:
        raise ValueError("rewind_blocks must be >= 0")
    if cfg.get("max_log_span") is not None and cfg["max_log_span"] < 0:
        raise ValueError("max_log_span must be >= 0")
    if cfg["poll_seconds"] < 1:
        raise ValueError(f"poll_seconds must be >= 1, got {cfg['poll_seconds']!r}")
    # Phase 8.5.66 (S2, B-06): an inverted block range must fail at
    # validation. The detector's _split_range returns [] for
    # from_block > to_block, so without this the event window is never
    # scanned yet the run can exit HEALTHY on an empty window. Either
    # bound alone is fine (None = the detector default window); only an
    # inverted pair is rejected. from == to is accepted (a one-block
    # window — the detector decides what it scans).
    if (cfg["from_block"] is not None and cfg["to_block"] is not None
            and cfg["from_block"] > cfg["to_block"]):
        raise ValueError(f"from_block ({cfg['from_block']}) > to_block "
                         f"({cfg['to_block']}): inverted block range")
    # State dir defaults: alert log + state file live together unless
    # the operator pins either path explicitly.
    # XDG state home (or ~/.local/state) — never a phase working dir.
    _xdg_state = os.environ.get("XDG_STATE_HOME") or os.path.join(
        os.path.expanduser("~"), ".local", "state")
    state_dir = cfg["state_dir"] or os.path.join(_xdg_state, "gaspass-monitor")
    cfg["state_dir"] = state_dir
    if cfg["alert_log"] is None:
        cfg["alert_log"] = os.path.join(state_dir, "alerts.jsonl")
    if cfg["state_file"] is None:
        cfg["state_file"] = os.path.join(state_dir, "state.json")
    return cfg


# ---------------------------------------------------------------------------
# Detector loading (stdlib importlib; the detector dir is operator config)
# ---------------------------------------------------------------------------
def load_detector_module(detector_dir: str):
    path = os.path.join(detector_dir, "gaspass_detector.py")
    if not os.path.isfile(path):
        raise ValueError(f"detector not found at {path} "
                         f"(set --detector-dir / GASPASS_MONITOR_DETECTOR_DIR)")
    # The detector imports its sibling keccak module by plain name, so
    # its directory must be on sys.path while it loads.
    if detector_dir not in sys.path:
        sys.path.insert(0, detector_dir)
    spec = importlib.util.spec_from_file_location("gaspass_detector", path)
    if spec is None or spec.loader is None:
        raise ValueError(f"cannot load detector module from {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# ---------------------------------------------------------------------------
# State + alert log (local files only)
# ---------------------------------------------------------------------------
def _utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


_ALERT_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]")


def sanitize_alert_message(value, limit=1000) -> str:
    """R7: alert messages embed detector/RPC reason text (untrusted).
    Control characters/newlines in it would forge extra log lines in
    alerts.jsonl consumers and terminal output; strip + cap. The
    structured fields are untouched."""
    if not isinstance(value, str):
        return "" if value is None else str(value)[:limit]
    return _ALERT_CONTROL.sub(" ", value)[:limit]


def safe_nonneg_int(value, default=0) -> int:
    """State-file counters are untrusted-shaped: a valid-JSON state
    with consecutive_errors="x" previously crashed int() mid-run."""
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        return default
    return value


def alert_cooldown_seconds(cfg) -> float:
    """Reminder cooldown from cfg, finite and bounded. Direct cfg
    dicts bypass build_config validation; NaN/inf here would either
    spam every poll or suppress reminders forever."""
    try:
        v = float(cfg.get("funding_reminder_cooldown_seconds", 3600))
    except (TypeError, ValueError):
        return 3600.0
    if not math.isfinite(v):
        return 3600.0
    return min(7 * 86400.0, max(0.0, v))


def _ensure_parent(path: str) -> None:
    parent = os.path.dirname(os.path.abspath(path))
    os.makedirs(parent, exist_ok=True)


def read_state(path: str) -> dict:
    """Read the state file. A MISSING file is a fresh start ({}).
    A file that exists but cannot be parsed as a JSON object is
    CORRUPT and raises StateFileCorrupt — it must never silently
    reset storm tracking (Phase 8.5.66 S2, B-05)."""
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as exc:
        raise StateFileCorrupt(f"state file {path}: unreadable/corrupt: {exc}") from exc
    if not isinstance(data, dict):
        raise StateFileCorrupt(
            f"state file {path}: top level is not a JSON object: {type(data).__name__}")
    return data


class StateFileCorrupt(Exception):
    """The state file exists but cannot be parsed as a JSON object
    (corrupt JSON, wrong top-level type, or unreadable). Raised by
    read_state; run_once handles it fail-closed (backup + alert +
    conservative storm assumption) instead of silently resetting."""


def _backup_corrupt_state(path: str) -> str | None:
    """Preserve the corrupt state file's bytes for forensics.
    Returns the backup path, or None if the backup could not be
    written (the caller logs that; the run still fails closed via
    the MONITOR_STATE_CORRUPT alert)."""
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S")
    backup = f"{path}.corrupt.{stamp}.{os.getpid()}"
    try:
        with open(path, "rb") as src, open(backup, "wb") as dst:
            dst.write(src.read())
        return backup
    except OSError:
        return None


def write_state(path: str, state: dict) -> None:
    _ensure_parent(path)
    tmp = f"{path}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(state, fh, indent=2, default=str)
        fh.write("\n")
        fh.flush()
        os.fsync(fh.fileno())  # cursor must survive a crash, not just rename
    os.replace(tmp, path)


def append_alert(alert_log: str, alert: dict) -> None:
    _ensure_parent(alert_log)
    with open(alert_log, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(alert, default=str) + "\n")


def post_webhook(url: str, alert: dict, timeout: float = 10.0) -> None:
    """Best-effort alert delivery. Any failure is raised to the caller,
    which logs it and never lets it change the run's verdict."""
    body = json.dumps(alert, default=str).encode()
    req = urllib.request.Request(
        url, data=body, headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        resp.read(65536)  # bounded: webhook body is never trusted


# ---------------------------------------------------------------------------
# One polling run
# ---------------------------------------------------------------------------
class Monitor:
    def __init__(self, cfg: dict, detector_module, now_fn=None,
                 transport=None):
        self.cfg = cfg
        self.detector_module = detector_module
        self.now_fn = now_fn or time.time
        self.transport = transport
        self._stop = False
        self._pipeline = None
        self._alert_dedupe: dict = {}

    def _get_pipeline(self):
        if self._pipeline is None:
            here = os.path.dirname(os.path.abspath(__file__))
            if here not in sys.path:
                sys.path.insert(0, here)
            import gaspass_pipeline
            self._pipeline = gaspass_pipeline.CursorPipeline(
                self.cfg, self.detector_module,
                transport=self.transport, now_fn=self.now_fn)
        return self._pipeline

    def run_cursor_once(self, out=None) -> dict:
        """One cursor-pipeline poll (Candidate B)."""
        return self._get_pipeline().poll_once(out=out)

    def stop(self):
        self._stop = True
        if self._pipeline is not None:
            self._pipeline.stop()

    # -- alert plumbing -------------------------------------------------
    def _emit(self, alert: dict, out) -> None:
        if "message" in alert:
            alert["message"] = sanitize_alert_message(alert["message"])
        alert.setdefault("ts", _utc_now())
        alert.setdefault("paymaster", self.cfg["paymaster"])
        alert.setdefault("chain_id", self.cfg["chain_id"])
        try:
            append_alert(self.cfg["alert_log"], alert)
        except OSError as exc:
            print(f"[MONITOR] WARNING: could not append to alert log "
                  f"{self.cfg['alert_log']}: {exc}", file=sys.stderr)
        webhook = self.cfg.get("webhook_url")
        if webhook:
            try:
                post_webhook(webhook, alert)
            except Exception as exc:  # noqa: BLE001 — delivery is best-effort
                print(f"[MONITOR] WARNING: webhook POST failed: {exc}",
                      file=sys.stderr)
        print(f"[MONITOR] {alert['type']} severity={alert['severity']} "
              f"{alert.get('message', '')}", file=out)

    def _emit_deduped(self, alert: dict, out, alerts: list,
                      key: str) -> bool:
        """R7 alert dedupe for the legacy snapshot monitor: it
        rescans a window every poll and previously re-emitted (and
        re-webhooked) the identical FUNDING/STORM/UNKNOWN/attention
        alert every poll forever. First occurrence always emits;
        repeats emit only after the reminder cooldown. Exit codes
        and state tracking are unaffected — only the alert stream
        is deduped. A last-emit epoch in the future (clock skew /
        tampered state) never suppresses: it re-emits and resets."""
        now = float(self.now_fn())
        last = self._alert_dedupe.get(key)
        cooldown = alert_cooldown_seconds(self.cfg)
        if last is not None and 0 <= now - last < cooldown:
            print(f"[MONITOR] alert suppressed (dedupe cooldown "
                  f"{cooldown:.0f}s): {alert['type']}", file=out)
            return False
        self._emit(alert, out)
        alerts.append(alert)
        self._alert_dedupe[key] = now
        if len(self._alert_dedupe) > 64:
            for old in sorted(self._alert_dedupe,
                              key=self._alert_dedupe.get)[:-64]:
                del self._alert_dedupe[old]
        return True

    # -- the run --------------------------------------------------------
    def run_once(self, out=None) -> dict:
        """One polling run. Returns {exit_code, report, alerts, error}.

        exit_code follows the detector: 0 healthy, 2 bricked/halted,
        3 unknown/stale/error, 4 storm. A run that raises at all is
        exit 3 with a MONITOR_ERROR alert — never healthy."""
        out = out if out is not None else sys.stdout
        cfg = self.cfg
        alerts: list = []
        # Phase 8.5.66 (S2, B-05): a corrupt state file must NEVER
        # silently reset storm tracking. Preserve the corrupt bytes,
        # alert the operator, and conservatively assume a storm WAS
        # active — a clean run then clears it (STORM_CLEARED), a storm
        # run continues it (no spurious STORM_STARTED). The prior error
        # count is unrecoverable; the alert says so.
        state: dict = {}
        state_corrupt = False
        try:
            state = read_state(cfg["state_file"])
        except StateFileCorrupt as exc:
            state_corrupt = True
            backup = _backup_corrupt_state(cfg["state_file"])
            alert = {
                "type": "MONITOR_STATE_CORRUPT",
                "severity": "error",
                "message": f"{exc} — storm/error tracking lost; "
                           f"corrupt file preserved at {backup or '(backup failed)'}; "
                           f"conservatively assuming a storm was active "
                           f"until a clean run clears it",
                "backup": backup,
            }
            self._emit(alert, out)
            alerts.append(alert)
        was_storm = True if state_corrupt else bool(state.get("storm_active"))
        _dd = state.get("alert_dedupe")
        self._alert_dedupe = {
            k: float(v) for k, v in _dd.items()
            if isinstance(k, str) and isinstance(v, (int, float))
            and not isinstance(v, bool) and math.isfinite(v)
        } if isinstance(_dd, dict) else {}
        report = None
        error = None
        exit_code = EXIT_UNKNOWN_STALE
        try:
            detector = self.detector_module.GasPassDetector(
                rpc_url=cfg["rpc_url"],
                paymaster=cfg["paymaster"],
                chain_id=cfg["chain_id"],
                max_block_age_seconds=(cfg["max_block_age_seconds"]
                                       if cfg.get("max_block_age_seconds") is not None else 300),
                storm_alert=cfg["storm_alert"],
                storm_max_events=cfg["storm_max_events"],
                uoe_monitor=cfg["uoe_monitor"],
                pinned_stream_id=cfg["pinned_stream_id"],
                cancel_watch=cfg["cancel_watch"],
                post_op_revert_watch=cfg["postop_revert_watch"],
                # Explicit 0 is a real span (one block per query);
                # `or 999` silently widened it (bug-hunt 10:30).
                max_log_span=(cfg["max_log_span"]
                              if cfg.get("max_log_span") is not None else 999),
            )
            report = detector.run(from_block=cfg["from_block"],
                                  to_block=cfg["to_block"])
        except Exception as exc:  # noqa: BLE001 — fail-closed, any cause
            error = f"{type(exc).__name__}: {exc}"
            alert = {
                "type": "MONITOR_ERROR",
                "severity": "error",
                "message": f"detector run raised {error} — fail-closed to "
                           f"UNKNOWN (never healthy)",
                "error": error,
            }
            self._emit_deduped(
                alert, out, alerts,
                f"monitor_error:{type(exc).__name__}")
            new_state = dict(state)
            new_state.update({
                "last_run_utc": _utc_now(),
                "last_verdict": "UNKNOWN",
                "last_exit": EXIT_UNKNOWN_STALE,
                "consecutive_errors":
                    safe_nonneg_int(state.get("consecutive_errors")) + 1,
                "alert_dedupe": self._alert_dedupe,
            })
            try:
                write_state(cfg["state_file"], new_state)
            except OSError as exc2:
                print(f"[MONITOR] WARNING: could not write state file "
                      f"{cfg['state_file']}: {exc2}", file=sys.stderr)
            return {"exit_code": EXIT_UNKNOWN_STALE, "report": None,
                    "alerts": alerts, "error": error}

        verdict = report.get("verdict")
        storm = report.get("storm") or {}
        storm_detected = bool(storm.get("detected"))
        block = report.get("latestBlock", report.get("pinnedBlock"))

        # 1. Funding verdict — the detector's precedence (2 > 4 > 3 > 0).
        if verdict in ("BRICKED_SURPLUS", "HALTED_SHORTFALL"):
            alert = {
                "type": f"FUNDING_{verdict}",
                "severity": "critical",
                "message": f"funding verdict {verdict} at block {block}: "
                           f"{'; '.join(report.get('reasons', [])[:2])}",
                "verdict": verdict,
                "block": block,
            }
            self._emit_deduped(alert, out, alerts, f"funding:{verdict}")
            exit_code = EXIT_BRICKED_HALTED
        elif storm_detected:
            alert = dict(storm.get("alert") or {})
            alert["type"] = "FALLBACK_STORM"
            alert["severity"] = "warning"
            alert.setdefault("message", f"{storm.get('count')} fallback "
                             f"signals >= threshold {storm.get('threshold')}")
            alert["block"] = block
            self._emit_deduped(alert, out, alerts, "fallback_storm")
            exit_code = EXIT_STORM
        elif verdict == "HEALTHY":
            exit_code = EXIT_HEALTHY
        else:
            alert = {
                "type": "MONITOR_UNKNOWN" if verdict == "UNKNOWN" else "MONITOR_STALE",
                "severity": "error",
                "message": f"detector verdict {verdict} at block {block} — "
                           f"fail-closed (never healthy): "
                           f"{'; '.join(report.get('reasons', [])[:2])}",
                "verdict": verdict,
                "block": block,
            }
            self._emit_deduped(alert, out, alerts, "monitor_unknown_stale")
            exit_code = EXIT_UNKNOWN_STALE

        # 2. Storm transitions (tracked across runs in the state file).
        # A storm that was active and is now below threshold clears;
        # a newly detected storm starts. (When funding verdict 2 masks
        # the storm exit, the storm is still recorded here.)
        if storm_detected and not was_storm:
            alert = {
                "type": "STORM_STARTED",
                "severity": "warning",
                "message": f"fallback storm started: {storm.get('count')} "
                           f"signals >= threshold {storm.get('threshold')} "
                           f"in blocks {storm.get('window')}",
                "count": storm.get("count"),
                "threshold": storm.get("threshold"),
                "window": storm.get("window"),
                "block": block,
            }
            self._emit(alert, out)
            alerts.append(alert)
        elif not storm_detected and was_storm and verdict == "HEALTHY":
            # Bug-hunt 2026-12-16 10:30: only a HEALTHY clean run
            # clears a storm. An UNKNOWN/STALE (or bricked/halted)
            # run did not prove the storm ended — clearing there
            # dropped storm_active and the next storm re-alerted as
            # a fresh STORM_STARTED.
            alert = {
                "type": "STORM_CLEARED",
                "severity": "info",
                "message": f"fallback storm cleared: {storm.get('count')} "
                           f"signals < threshold {storm.get('threshold')} "
                           f"(was active since "
                           f"{state.get('storm_since_utc') or 'unknown — state file was corrupt'})",
                "count": storm.get("count"),
                "threshold": storm.get("threshold"),
                "block": block,
            }
            self._emit(alert, out)
            alerts.append(alert)

        # 3. Attention-only findings (never change the exit code).
        watch = report.get("spendRateWatch") or {}
        if watch.get("configured") and watch.get("wouldTrip"):
            alert = {
                "type": "SPEND_RATE_WOULD_TRIP",
                "severity": "warning",
                "message": f"spend-rate watch: {watch.get('spendRateWeiPerSecond')} "
                           f"wei/s over {watch.get('window')}s exceeds threshold "
                           f"{watch.get('threshold')} wei/s — evaluateAndTrip() "
                           f"would trip (breaker currently "
                           f"{'TRIPPED' if watch.get('breakerTripped') else 'not tripped'}). "
                           f"The service does NOT call evaluateAndTrip "
                           f"(read-only); a guardian/operator must act.",
                "block": block,
            }
            self._emit_deduped(alert, out, alerts, "spend_rate_would_trip")
        postop = report.get("postOpReverts") or {}
        if postop.get("scanned"):
            n_drain = len(postop.get("streamDebitFailed") or []) + \
                len(postop.get("streamNotFound") or [])
            n_other = len(postop.get("other") or [])
            if n_drain or n_other:
                alert = {
                    "type": "POSTOP_DRAIN_SIGNALS",
                    "severity": "warning",
                    "message": f"{n_drain} drain signal(s) "
                               f"({len(postop.get('streamDebitFailed') or [])} "
                               f"StreamDebitFailed, "
                               f"{len(postop.get('streamNotFound') or [])} "
                               f"StreamNotFound) + {n_other} other postOp "
                               f"revert(s) for this paymaster — attention "
                               f"only; storm count unchanged "
                               f"({storm.get('count')}).",
                    "streamDebitFailed": len(postop.get("streamDebitFailed") or []),
                    "streamNotFound": len(postop.get("streamNotFound") or []),
                    "other": n_other,
                    "stormCount": storm.get("count"),
                    "block": block,
                }
                self._emit_deduped(
                    alert, out, alerts,
                    f"postop_drain:{n_drain}:{n_other}")
        canc = report.get("streamCancellations") or {}
        if canc.get("scanned") and canc.get("count"):
            alert = {
                "type": "STREAM_CANCELLATIONS",
                "severity": "info",
                "message": f"{canc['count']} StreamCancelled event(s) — each "
                           f"treated as 'cancel, revoke status unknown'; "
                           f"attention only.",
                "count": canc["count"],
                "block": block,
            }
            self._emit_deduped(
                alert, out, alerts,
                f"stream_cancellations:{canc['count']}")

        # 4. Human summary + state update.
        print(f"[MONITOR] run verdict={verdict} "
              f"storm={storm.get('count')}/{storm.get('threshold')} "
              f"alerting={'ON' if storm.get('enabled') else 'OFF'} "
              f"detected={storm_detected} exit={exit_code}", file=out)
        new_state = dict(state)
        failed_run = verdict in ("UNKNOWN", "STALE_OR_CHANGED")
        new_state.update({
            "last_run_utc": _utc_now(),
            "last_block": block,
            "last_verdict": verdict,
            "last_exit": exit_code,
            "storm_active": storm_detected or (was_storm and verdict != "HEALTHY"),
            "storm_count": storm.get("count"),
            # A fail-closed run (UNKNOWN/STALE) is a failed run: the
            # counter grows until a clean run resets it. A real finding
            # (HEALTHY/BRICKED/HALTED/storm) is a successful run.
            "consecutive_errors": (
                safe_nonneg_int(state.get("consecutive_errors")) + 1
                if failed_run else 0),
            "alert_dedupe": self._alert_dedupe,
        })
        if storm_detected and not was_storm:
            new_state["storm_since_utc"] = _utc_now()
        if not storm_detected and was_storm and verdict == "HEALTHY":
            new_state.pop("storm_since_utc", None)
        try:
            write_state(cfg["state_file"], new_state)
        except OSError as exc:
            print(f"[MONITOR] WARNING: could not write state file "
                  f"{cfg['state_file']}: {exc}", file=sys.stderr)
        return {"exit_code": exit_code, "report": report,
                "alerts": alerts, "error": None}

    def run_daemon(self, out=None) -> int:
        """Loop run_once() until SIGINT/SIGTERM. Returns 0 on clean stop.

        A failed run never stops the daemon: it logs a MONITOR_ERROR
        alert and retries after the poll interval."""
        out = out if out is not None else sys.stdout
        print(f"[MONITOR] daemon started: rpc={_redact_url_host(self.cfg.get('rpc_url'))} "
              f"paymaster={self.cfg['paymaster']} "
              f"poll={self.cfg['poll_seconds']}s "
              f"storm_alert={'ON' if self.cfg['storm_alert'] else 'OFF'}",
              file=out)
        if self.cfg.get("cursor_mode"):
            return self._get_pipeline().run_daemon(out=out)
        while not self._stop:
            delay = self.cfg["poll_seconds"]
            try:
                result = self.run_once(out=out)
                errors = 0
                try:
                    errors = safe_nonneg_int(read_state(
                        self.cfg["state_file"]).get(
                            "consecutive_errors"))
                except Exception:
                    errors = 0
                if errors > 0:
                    here = os.path.dirname(os.path.abspath(__file__))
                    if here not in sys.path:
                        sys.path.insert(0, here)
                    import gaspass_pipeline
                    delay = max(delay, gaspass_pipeline.backoff_delay(
                        errors))
            except Exception as exc:  # noqa: BLE001 — daemon never dies on a run
                print(f"[MONITOR] ERROR: unexpected failure outside the "
                      f"run itself: {type(exc).__name__}: {exc} — "
                      f"continuing (fail-closed: nothing reported healthy)",
                      file=sys.stderr)
            deadline = time.time() + delay
            while time.time() < deadline and not self._stop:
                time.sleep(min(0.5, deadline - time.time()))
        print("[MONITOR] daemon stopped", file=out)
        return 0


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="GasPass live-monitoring service (Phase 8.5.65 S1). "
                    "Read-only polling wrapper around the shipped detector. "
                    "Never transacts."
    )
    p.add_argument("--config", default=None,
                   help="JSON config file (optional)")
    p.add_argument("--rpc-url", default=None)
    p.add_argument("--paymaster", default=None,
                   help="Paymaster address (0x...) — required")
    p.add_argument("--chain-id", type=int, default=None)
    p.add_argument("--poll-seconds", type=int, default=None,
                   help="Daemon poll interval in seconds (default 60)")
    storm = p.add_mutually_exclusive_group()
    storm.add_argument("--storm-alert", dest="storm_alert",
                       action="store_true", default=None,
                       help="Fallback-storm alerting: exit 4 + alert "
                            "when signals >= --storm-max-events (default ON)")
    storm.add_argument("--no-storm-alert", dest="storm_alert",
                       action="store_false", default=None)
    p.add_argument("--storm-max-events", type=int, default=None,
                   help="Storm threshold in fallback signals per scan window "
                        f"(default {DEFAULT_STORM_MAX_EVENTS}, min 1)")
    p.add_argument("--cancel-watch", action="store_true", default=None,
                   help="Enable the StreamCancelled watch (default OFF)")
    p.add_argument("--postop-revert-watch", action="store_true", default=None,
                   help="Enable the postOp-revert drain watch (default OFF)")
    p.add_argument("--uoe-monitor", action="store_true", default=None,
                   help="Enable the UserOperationEvent monitor (default OFF)")
    p.add_argument("--pinned-stream-id", default=None)
    p.add_argument("--alert-log", default=None)
    p.add_argument("--state-file", default=None)
    p.add_argument("--state-dir", default=None)
    p.add_argument("--webhook-url", default=None,
                   help="Optional webhook URL to POST each alert to (default OFF)")
    p.add_argument("--detector-dir", default=None)
    p.add_argument("--from-block", type=int, default=None)
    p.add_argument("--to-block", type=int, default=None)
    p.add_argument("--max-block-age-seconds", type=int, default=None)
    p.add_argument("--cursor", dest="cursor_mode", action="store_true",
                   default=None,
                   help="Cursor pipeline mode (Candidate B): persistent "
                        "cursor, alert-once dedupe, reorg rewind, "
                        "backoff, provenance. Default OFF (legacy "
                        "snapshot polling)")
    p.add_argument("--confirmations", type=int, default=None,
                   help="Cursor mode: scan up to head-N (default 2)")
    p.add_argument("--rewind-blocks", type=int, default=None,
                   help="Cursor mode: max reorg rewind (default 64)")
    p.add_argument("--max-log-span", type=int, default=None,
                   help="Max eth_getLogs span per request (default 999; "
                        "9 for a 10-blocks-per-query provider cap)")
    p.add_argument("--start-block", type=int, default=None,
                   help="Cursor mode: first block to scan when no "
                        "cursor exists / after corrupt state")
    p.add_argument("--funding-reminder-cooldown-seconds", type=int,
                   default=None,
                   help="Cursor mode: funding/storm/unknown reminder "
                        "cooldown (default 3600)")
    p.add_argument("--alert-ring-size", type=int, default=None)
    p.add_argument("--max-scan-blocks-per-poll", type=int, default=None)
    obs = p.add_mutually_exclusive_group()
    obs.add_argument("--observable-watch", dest="observable_watch",
                     action="store_true", default=None,
                     help="Cursor mode: defender/registry observable "
                          "events (default ON in cursor mode)")
    obs.add_argument("--no-observable-watch", dest="observable_watch",
                     action="store_false", default=None)
    p.add_argument("--once", action="store_true",
                   help="Run once and exit (cron mode; default if --daemon "
                        "is not given and stdin is not a TTY — see below)")
    p.add_argument("--daemon", action="store_true",
                   help="Poll forever until SIGINT/SIGTERM")
    p.add_argument("--json", action="store_true",
                   help="With --once: print the full detector report as JSON "
                        "on stdout (alerts still go to the alert log)")
    p.add_argument("--report-out", default=None,
                   help="With --once: write the full detector report JSON here")
    p.add_argument("--print-config", action="store_true",
                   help="Print the effective config as JSON and exit (no run)")
    return p


def main(argv=None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        cfg = build_config(args)
    except ValueError as exc:
        print(f"usage error: {exc}", file=sys.stderr)
        return EXIT_USAGE
    if args.print_config:
        shown = dict(cfg)
        for _key in ("rpc_url", "webhook_url"):
            if shown.get(_key):
                shown[_key] = _redact_url_host(shown[_key])
        print(json.dumps(shown, indent=2, default=str))
        return 0
    try:
        detector_module = load_detector_module(cfg["detector_dir"])
    except (ValueError, ImportError, RuntimeError) as exc:
        print(f"usage error: {exc}", file=sys.stderr)
        return EXIT_USAGE
    monitor = Monitor(cfg, detector_module)
    if args.daemon:
        def _handle(_signum, _frame):
            monitor.stop()
        signal.signal(signal.SIGINT, _handle)
        signal.signal(signal.SIGTERM, _handle)
        return monitor.run_daemon()
    # --once (also the default when --daemon is not given).
    result = monitor.run_cursor_once() if cfg.get("cursor_mode") \
        else monitor.run_once()
    if args.report_out and result["report"] is not None:
        try:
            _ensure_parent(args.report_out)
            with open(args.report_out, "w", encoding="utf-8") as fh:
                json.dump(result["report"], fh, indent=2, default=str)
        except OSError as exc:
            print(f"[MONITOR] WARNING: could not write report to "
                  f"{args.report_out}: {exc}", file=sys.stderr)
    if args.json and result["report"] is not None:
        print(json.dumps(result["report"], indent=2, default=str))
    return result["exit_code"]


if __name__ == "__main__":
    sys.exit(main())
