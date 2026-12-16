# GasPass Detector — Phase 8.5.25, Sergeant 1

Read-only monitoring for the GasPass paymaster. It reads state, classifies
the funding gap, watches the fallback events, and (for a halted unit)
computes a recovery top-up verified by two independent paths. It never
transacts.

## What it never does

- No `eth_sendTransaction` / `eth_sendRawTransaction` anywhere in
  `detector/`. No signer, no private key, no account, no broadcast code.
- It never calls `depositTo`, `rebaselineDeposit`, `resetCircuitBreaker`,
  `pause`/`unpause`, or any other state-changing function. The recovery
  steps it prints are instructions for a human operator using
  `scripts/RecoverFromHalt.s.sol` (8.5.23 S2F1) — the detector itself
  executes none of them.
- On any doubt it reports `UNKNOWN` or `STALE_OR_CHANGED`, never "safe".

The test harness (`tests/test_detector.py`) deploys mock contracts on a
local anvil with anvil's public default test key — that key is test-only,
holds no real funds, and is never used by the detector itself.

## What it watches

Funding gap `SHORT_obs = E_p - D_live` against the shipped two-sided band
`[-delta, H_halt]` (delta and H_halt read from the paymaster, never
hard-coded), plus these events (R2-10 combined rule, C2/C4/C5/C6):

- `StreamPausedFallbackToBase(bytes32,uint256)` — shipped (D2-P, 8.5.18)
- `StreamStipendExhaustionFallbackToBase(bytes32,uint256)` — prototype (8.5.23/8.5.24)
- `StreamDebitUnverifiedFallbackToBase(bytes32,uint256)` — prototype (8.5.24)
- `StreamCancelledFallbackToBase(bytes32,uint256)` — D2-C, merged 8.5.58/8.5.59 (delegated adoption, not an owner YES)
- `StreamSpenderRevokedFallbackToBase(bytes32,uint256)` — D2-R, merged 8.5.58/8.5.59 (delegated adoption, not an owner YES)
- `StreamControllerPinMismatchFallbackToBase(bytes32,uint256)` — pin-mismatch fallback, merged 8.5.58/8.5.59 (delegated adoption, not an owner YES; keyed by the coordinator in 8.5.60, D-DEP9)
- `SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)`
  with `streamPortion == 0` (base-only settlement)

Topic0 values are computed at import with the in-repo pure-Python keccak
and cross-checked against `cast keccak` outputs; a mismatch refuses to run.

## Run it

Requires Python 3.8+ (standard library only) and a JSON-RPC URL.

```bash
# Atlantic testnet (chain id 688689, the default)
python3 detector/gaspass_detector.py \
  --rpc-url <RPC_URL> --paymaster 0x<paymaster> [--json]

# Local anvil (chain id 31337)
python3 detector/gaspass_detector.py \
  --rpc-url http://127.0.0.1:8545 --paymaster 0x<mock> --chain-id 31337
```

Optional pinning (a mismatch fails closed to UNKNOWN):

- `--policy 0x…` — expected `boundPolicyId`
- `--expect-entrypoint 0x…`, `--expect-defender 0x…`
- `--from-block N --to-block M` — event scan window (default: latest-999..latest, i.e. 1,000 blocks inclusive)
- `--max-block-age N` — max pinned-block age in seconds (default 300)

## Scan windows (Task D, 8.5.29 — D5-OBS-1 fix)

The public RPC rejects an `eth_getLogs` window spanning more than 999
blocks (1,000 blocks inclusive) with `-32602`. The detector therefore
never issues a request with `toBlock - fromBlock > 999`: the default
window is 1,000 blocks inclusive (span 999), and any wider requested
range is split into contiguous, non-overlapping chunks of span ≤ 999.
Chunks are merged in block order and re-delivered logs are deduplicated
by on-chain identity (`blockNumber`, `logIndex`) — but only when the log
carries a `logIndex`; entries without on-chain identity are never
collapsed (pinned fail-loud rule: byte-identical logs count as separate
signals). A transport error or a non-list response in any chunk fails
the whole run to UNKNOWN, never to a partial scan reported as complete.

## UserOperationEvent monitor (Task D, 8.5.29 — separate, default OFF)

`--uoe-monitor` adds a separate scan of `UserOperationEvent` at the
EntryPoint (the entryPoint identified from the paymaster, or
`--uoe-entrypoint` to pin one), in the same window, paginated the same
way (+1 `eth_getLogs` per 1,000-block window). Findings are diagnostics
only: they never reclassify a verdict, never count as F2 storm signals,
and have no alert class and no exit code of their own. Malformed UOE
logs follow the D4 rule (recorded, `attention`, HEALTHY demoted to
UNKNOWN, already-unsafe verdicts stand). A failed UOE scan fails the
run to UNKNOWN. **Live decoding stays INCONCLUSIVE**: 0 live
`UserOperationEvent` logs were observed in 4,500 cumulative blocks
(8.5.27 + 8.5.28) — the monitor is design + fixture/local-emission
evidence only until actual live logs are observed. F2 storm alerting
is ON by default since Candidate B (a storm exits 4;
`--no-storm-alert` opts out). See `detector/monitor/README.md` for
the cursor pipeline daemon (`--cursor`).

Exit codes: `0` HEALTHY, `2` BRICKED_SURPLUS or HALTED_SHORTFALL,
`3` UNKNOWN or STALE_OR_CHANGED, `4` fallback storm (storm alerting
on), `1` usage error.

## Verdicts

| Verdict | Meaning |
|---|---|
| `HEALTHY` | `SHORT_obs` inside `[-delta, H_halt]` at both snapshots |
| `BRICKED_SURPLUS` | `SHORT_obs < -delta` — F-S1-1 brick, permanent for this unit; no top-up is offered (redeploy path only) |
| `HALTED_SHORTFALL` | `SHORT_obs > H_halt` — recovery amounts printed only if dual-path verified |
| `STALE_OR_CHANGED` | block too old, or classification changed between reads, or S0 moved while a recovery was being computed |
| `UNKNOWN` | RPC error, wrong address, chain mismatch, malformed response, or `shortObserved()` disagreeing with `E_p - D_live` |

Fallback / base-only events set `attention: true` in JSON output but do
not by themselves change the funding verdict — they are designed
fail-open tripwires to investigate, not automatic UNSAFE signals.

## Recovery amounts (halted units only)

Two independent paths must agree exactly, or the amount is reported
UNVERIFIED and never as safe:

- Path A derives the top-up from the landing (RecoveryPlan direction).
- Path B derives the landing from the top-up window and re-checks window
  membership plus the margin gate from scratch.

Low-end (default, paused recovery): `T = S0 - H_halt + 0.001 ether`,
landing `0.059 ether`, stacking headroom `0.060 ether`.
Mid-window (only if the unit might unpause before rebaseline):
landing `0.0295 ether`, headroom `0.0305 ether`.
Safe wait before re-running: `max(120 s, defender spendRateWindow)` when
the window is readable, else 120 s. The window is the [S0 - H_halt,
S0 + delta] band (width 0.061 ether).

## Tests

```bash
# Forge (Solidity dual-path cross-check + boundaries + malformed handling)
forge test --match-path tests/detector/DetectorVerify.t.sol

# Python (fake-transport unit tests + anvil integration tests)
python3 detector/tests/test_detector.py -v
python3 -m unittest discover -s detector/tests   # full detector suite
```

See `detector/monitor/README.md` for the monitor daemon (snapshot +
cursor pipeline modes) and its test commands.
