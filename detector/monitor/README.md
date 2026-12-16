# GasPass monitor — snapshot polling + cursor pipeline

Read-only monitoring for the GasPass paymaster. Two modes share one
config, one alert log (`alerts.jsonl`), one state file (`state.json`),
and the detector (`detector/gaspass_detector.py`) for every chain read
and verdict. Neither mode transacts: no signer, no key, no broadcast
path; only `eth_chainId` / `eth_blockNumber` / `eth_getBlockByNumber` /
`eth_getCode` / `eth_call` / `eth_getLogs`.

## Legacy snapshot mode (default)

```bash
python3 detector/monitor/gaspass_monitor.py --once \
  --rpc-url <RPC_URL> --paymaster 0x<paymaster>
python3 detector/monitor/gaspass_monitor.py --daemon --poll-seconds 60 \
  --rpc-url <RPC_URL> --paymaster 0x<paymaster>
```

Each poll rescans the detector's window (default 1,000 blocks) and
derives alerts (funding verdict, fallback storm, UNKNOWN/STALE,
spend-rate would-trip, postOp drain signals, stream cancellations,
storm transitions). Storm alerting is **ON by default** since
Candidate B (F2 fix: a fallback storm exits 4); `--no-storm-alert`
restores the old exit-0 behaviour. Alert dedupe (R7): funding,
fallback-storm, UNKNOWN/STALE, monitor-error and attention alerts
emit on first occurrence and then only as reminders after the
`--funding-reminder-cooldown-seconds` cooldown (default 3,600;
dedupe epochs persist in the state file; exit codes are unaffected).
Known limits of this mode: the fixed window can miss events that
fall between windows; there is no reorg handling. Use cursor mode
for a real daemon.

## Cursor pipeline mode (Candidate B, `--cursor`)

```bash
python3 detector/monitor/gaspass_monitor.py --cursor --daemon \
  --rpc-url <RPC_URL> --paymaster 0x<paymaster> \
  --start-block <first block to scan>   # first run / after corrupt state
```

- **Persistent cursor.** State carries `cursor_block` +
  `cursor_block_hash`. Each poll scans `[cursor+1, head-confirmations]`
  (confirmations default 2, `--confirmations`), capped per poll
  (`--max-scan-blocks-per-poll`, default 10,000) so a long outage
  catches up over several polls. The cursor advances only after the
  full range scans successfully; a failure emits `MONITOR_UNKNOWN`,
  leaves the cursor unchanged, and rescans the same range next poll —
  a gap is never skipped.
- **Alert-once dedupe.** Events alert once per `(blockHash, logIndex)`,
  remembered in a bounded ring in state (`--alert-ring-size`, default
  4,096). Funding verdict alerts are transition-only with a reminder
  cooldown (`--funding-reminder-cooldown-seconds`, default 3,600);
  `FUNDING_RECOVERED` fires on the way back. Storm `STORM_STARTED` /
  `STORM_CLEARED` transitions use a rolling 1,000-block signal count.
- **Reorg awareness.** The cursor hash is checked every poll. On
  mismatch the pipeline searches for a common ancestor within
  `--rewind-blocks` (default 64) using stored block hashes, emits
  `ALERT_RETRACTED` for alerts above the ancestor, rewinds, and
  rescans in the same poll. No ancestor within the bound →
  `REORG_BEYOND_BOUND`, fail-closed UNKNOWN, cursor unchanged,
  operator action required. Removed-flag logs retract a previously
  alerted event and are never alerted as new.
- **Backoff.** After a failed poll the daemon sleeps exponentially
  (5s doubling, 300s cap, +jitter) driven by `consecutive_errors`;
  HTTP 429 `Retry-After` is respected as a floor.
- **Provider log caps.** `--max-log-span` caps the `eth_getLogs` span
  (`toBlock-fromBlock`) per request: default 999 (unchanged
  behaviour); use `9` for a 10-blocks-per-query provider (e.g.
  Alchemy Free). On a range error the span halves adaptively
  (bounded) and the learned span persists in state
  (`learned_max_log_span`).
- **Observable events.** Beyond fallback/`SpendSettled`, the pipeline
  alerts once per attention-only event: paymaster
  `SpendSettledAfterRevoke`, `*RecordFailed` family, `Paused` /
  `Unpaused`; defender `CircuitBreakerTripped` / `CircuitBreakerReset`
  / `GlobalPaused` / `GlobalUnpaused`; registry `PolicyPaused` /
  `PolicyRevoked` / `QuotaEngineConsumeFailed`
  (`--no-observable-watch` disables the defender/registry scans).
  Foreign-policy events are filtered out (F6). Observable events
  never change the funding verdict or the storm count.
- **Provenance.** Every alert carries `chainId`, `blockNumber`,
  `blockHash`, `txHash`, `logIndex`, `emitter`, `topic0`,
  `cursor_range`, and `rpc_host` (host only — never credentials,
  path, or query).
- **Corrupt state fails closed.** The corrupt file is preserved,
  `MONITOR_STATE_CORRUPT` is emitted, and polls return UNKNOWN until
  the operator sets `--start-block`; the cursor is never silently
  reset to head (that would skip an unscanned gap).

Exit codes (both modes): `0` healthy, `2` bricked/halted, `3`
unknown/stale/error, `4` storm, `1` usage error. Precedence
2 > 4 > 3 > 0.

## Honest limits

- The dashboard does **not** consume this pipeline yet — the hosted
  demo's live adapter reads the chain directly. The dashboard's
  detector feed is a separate bounded browser-local scan (Sponsor
  Intelligence screen, UNKNOWN on failure); the monitor snapshot
  card there remains a dated record (see `docs/LIMITATIONS.md`
  #7). This daemon core is proven by fake-transport tests plus a
  short live read-only soak; it is not a hosted service and has no
  uptime claim.
- Hash tracking costs up to `rewind_blocks` extra
  `eth_getBlockByNumber` calls on a poll whose range exceeds the
  rewind bound (a normal poll range is far smaller).
- A malformed log inside the scan range blocks cursor advance
  (fail-closed) until the range scans clean or the operator
  intervenes — by design, never a silent skip.

## Tests

```bash
python3 -m unittest discover -s detector/monitor/tests   # 76 tests
python3 -m unittest discover -s detector/tests           # 397 tests
python3 -m unittest discover -s detector/tests_adversarial
# 83/85 — F3 (unshipped fallback events) and F7 (floor/trunc) remain
# documented expected-fail findings; F2/F4/F6 are fixed.
```
