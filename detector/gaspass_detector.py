#!/usr/bin/env python3
"""GasPass detector — Phase 8.5.25, Sergeant 1 (Detector Implementation).

READ-ONLY. This detector NEVER sends a transaction, NEVER transfers funds,
NEVER calls a recovery function, NEVER resets a defender, NEVER unpauses a
contract. It performs only `eth_call` (view reads), `eth_getCode`,
`eth_blockNumber`, `eth_getBlockByNumber`, `eth_getLogs` and `eth_chainId`
JSON-RPC calls, and prints a verdict. There is no signer, no private key,
no account, and no broadcast code path anywhere in this file — a grep for
`eth_sendTransaction`, `eth_sendRawTransaction`, `depositTo`,
`rebaselineDeposit`, `resetCircuitBreaker`, `unpause` (as a call, not a
name) must find nothing executable. (The word `unpause` appears only in
this docstring.)

CANDIDATE B (2026-12-11) — live sponsorship event monitor core:
storm alerting is ON by default (F2 fix; --no-storm-alert opts out),
SpendSettledAfterRevoke + the paymaster observable family
(*RecordFailed, Paused/Unpaused) are watched attention-only (F4),
foreign-policy SpendSettled/observable events are filtered from
attention/storm counts (F6), eth_getLogs span is configurable
(--max-log-span, default 999; 9 for a 10-blocks-per-query cap),
removed-flag logs are partitioned out of live counts, decoded
records carry provenance (blockHash/logIndex/emitter/removed), and
HTTP 429 raises RateLimitedError with Retry-After. The persistent
cursor daemon lives in detector/monitor/gaspass_pipeline.py.
Historical phase notes below describe the defaults of their time.

WHAT IT WATCHES (the 8.5.24 detector precondition — no monitor existed):
  * Fallback events (R2-10 combined rule, C2/C4/C5/C6):
      StreamPausedFallbackToBase(bytes32,uint256)
      StreamStipendExhaustionFallbackToBase(bytes32,uint256)
      StreamDebitUnverifiedFallbackToBase(bytes32,uint256)
  * D2 fallback events (8.5.60, C4 item #1 — the two D2 topics the
    8.5.50 gate-4 table found absent, plus the pin-mismatch fallback
    (D-DEP9, coordinator); names + signatures confirmed against the
    merged tree's GasPassPaymasterLib.sol:463/:474/:1057 and
    sdk/src/abis.generated.ts, topic0s cross-checked against cast):
      StreamCancelledFallbackToBase(bytes32,uint256)
      StreamSpenderRevokedFallbackToBase(bytes32,uint256)
      StreamControllerPinMismatchFallbackToBase(bytes32,uint256)
  * SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)
    with streamPortion == 0 (base-only settlement).
  * The F-S1-1 funding gap SHORT_obs = E_p - D_live against the shipped
    two-sided band [-delta, H_halt], delta and H_halt READ from the
    paymaster itself, never hard-coded.

C4 (8.5.60) — THE FIVE MISSING ITEMS from the 8.5.50 gate-4 table
(7 restated items; #2 S3F2 key is DONE in isolation and #4 rate-based
alerting EXISTS as --storm-alert needing owner approval only, so those
two are NOT missing here). The C4 restatement itself and the alerting
thresholds are NOT owner-approved — recorded as open; nothing below
approves them. F2 stays OFF by default throughout.
  * #1 D2 fallback topics (above): the two D2 events join the fallback
    scan, the fallback count and the storm breakdown, decoded exactly
    like the three shipped fallback events (same layout).
  * #3 Pinned-stream-id correlation (--pinned-stream-id): when the
    operator pins a stream id (config, never hardcoded — the RIG pin
    is REHEARSAL-ONLY), fallback events (which carry streamId) are
    partitioned into matched / other-stream, and base-only
    SpendSettleds are resolved to a stream id via the paymaster's
    streamOf(policyId, user) view at the pinned block and partitioned
    the same way. Observability only: no verdict, no storm-count, no
    exit-code change. Without a pin, correlation is off and the run
    is exactly the pre-8.5.60 run.
  * #5 S4F8 cancel treatment (--cancel-watch, OFF by default): scans
    the stream controller for StreamCancelled and records each as
    "cancel, revoke status unknown" — cancelling a stream and revoking
    its spender are separate owner actions (cancelStream vs
    setSpender), so the event carries no revoke information and the
    detector does not infer one. Findings are attention + reasons
    only: never a verdict change, never a storm signal.
  * #6 postOp-revert watches (--postop-revert-watch, OFF by default):
    scans the EntryPoint for PostOpRevertReason logs for this
    paymaster and classifies the ABI-encoded reason by error
    selector: StreamDebitFailed / StreamNotFound are drain signals
    (S4F1/S4F5); anything else is recorded as "other" with its
    selector. The two errors are NOT events — they cannot be watched
    via eth_getLogs directly; the PostOpRevertReason event is the
    on-chain observable of a postOp revert. Findings are attention +
    reasons only: never a verdict change, never a storm signal (the
    F2 storm composition is unchanged; folding drain signals into it
    needs an owner threshold decision). LIVE DECODING STAYS
    INCONCLUSIVE until actual live PostOpRevertReason logs are
    observed (same honesty rule as the UOE monitor).
  * #7 spend-rate / evaluateAndTrip watch (always on, read-only): reads
    spendRateThreshold, spendRateWindow, isCircuitBreakerTripped and
    getSpendRate(window) from the defender at the pinned block and
    reports whether getSpendRate(window) > spendRateThreshold — i.e.
    whether evaluateAndTrip() WOULD trip. Only when a threshold is
    configured (threshold != 0 and window != 0); otherwise the watch
    reports configured=False. The detector NEVER calls
    evaluateAndTrip() itself (read-only: tripping is a guardian /
    operator action). A would-trip state is attention + a reason,
    never a verdict change. An unreadable rate with a configured
    threshold is attention (the trip condition cannot be checked);
    an unreadable config is reported as not-configured, never fatal.

COVERAGE (the 7 items from the task):
  1. Paymaster/policy identification — code check + boundPolicyId +
     entryPoint / defender / streamController / registry reads, with
     optional expected-value pinning.
  2. Fresh on-chain state reads — all reads are pinned to ONE block
     number (eth_call with an explicit block tag); the block timestamp
     is checked against wall-clock age; a second latest-block snapshot
     is taken and compared.
  3. Surplus / halt thresholds — SHORT_obs is taken from the paymaster
     AND independently recomputed as expectedDeposit() - getDeposit();
     the two must agree exactly. Classification mirrors
     _checkFundingLedger at prefund 0 (boundaries inclusive healthy).
  4. Recovery amount, dual-path verified — path A derives the top-up
     from the landing (T = S0 - (H - eps)); path B derives the landing
     from the top-up and re-checks the window [S0 - H, S0 + delta]
     independently. The two paths must agree EXACTLY or the amount is
     reported UNVERIFIED, never as safe. Low-end (default) and
     mid-window plans, consistent with RecoveryPlan.sol (8.5.23 S2F1).
     Safe wait = max(120 s, defender spendRateWindow) when readable.
  5. Stale / inconsistent state — a state change between the pinned
     snapshot and the latest snapshot that moves the CLASSIFICATION, or
     moves S0 while a recovery plan is being computed, is flagged
     STALE_OR_CHANGED, never silently resolved. A SHORT_obs that
     disagrees with E_p - D_live is INCONSISTENT -> UNKNOWN.
  6. Wrong-address / RPC failure — no code at the address, a reverted
     or malformed call, a bad chain id, an RPC error/timeout, or a
     response of the wrong length all fail closed to UNKNOWN.
  7. Fail-closed throughout — every doubt path returns UNKNOWN or
     STALE_OR_CHANGED; the string "safe" is never printed for a
     recovery amount that was not verified by both paths.

EXIT CODES (for cron / alerting): 0 = HEALTHY, 2 = BRICKED or HALTED,
3 = UNKNOWN or STALE_OR_CHANGED, 1 = usage error, 4 = FALLBACK_STORM
(only when --storm-alert is enabled and the storm threshold is reached;
see the F2 note below).

F2 (8.5.26, Sergeant 2) — FALLBACK STORM: in 8.5.25 a fallback storm
exited 0, so exit-code alerting missed it entirely. The detector now
counts fallback SIGNALS in the scan window — one named fallback event
(one of the five FallbackToBase events, C4 item #1: the three shipped
plus the two D2) OR one base-only SpendSettled (streamPortion == 0) is
one signal — and, when --storm-alert is enabled, returns exit 4 with a
machine-readable alert object if the count reaches --storm-max-events
(default 10 signals in the scan window, i.e. ~5 fallback episodes: one
episode normally produces 1 named event + 1 base-only SpendSettled).
The mechanism is OFF by default: without --storm-alert the exit-code
behaviour is byte-for-byte the 8.5.25 behaviour (storm-level counts
still exit 0), and the storm count is reported in the JSON report only
as observability (storm.enabled=false, storm.detected=false).
Enabling it is a POLICY DECISION for the owner — see
PHASE_8_5_26_S2_F2_REPORT.md. Precedence: BRICKED/HALTED (2) beats
STORM (4), so a storm never masks a funding verdict; the storm is
still recorded in the report in that case. The detector is stateless:
a later run below threshold reports detected=false and exits 0 — that
is the recovery/clear signal.

S3F2 (8.5.32, Sergeant 3) — BASE-ONLY SETTLE KEYING: the storm count
already keyed on base-only SpendSettleds (streamPortion == 0) since
8.5.26, so a zero-accrued revoke was never fully invisible — it scored
1 storm signal and raised attention. What was missing was the EPISODE:
a lone base-only SpendSettled (zero named fallback events in the
window) is the exact S2P4 signature — revoke + zero-accrued stream
settles base-only, `spendFromStream` never called, zero fallback events
(forge proof: S2P4, settled charge 628,225,000,000,000 wei, 0 revoke /
0 cancel / 0 pause events). The detector now records every base-only
SpendSettled as a named episode in `eventScan.baseOnlySettlements`
(userOpHash, block, settledCost, portions) and counts lone ones
separately (`eventScan.loneBaseOnlySettlements`) with a dedicated
reason. Observability only: no verdict, storm-count, or exit-code
change. NOTE (open, F4): the detector still does not watch the
`SpendSettledAfterRevoke` event itself — a revoke WITH accrued quota
emits it (S2P3: exactly 1 revoke event) but the detector keys on the
accompanying base-only SpendSettled, not on the revoke event; watching
the revoke event would need a fifth scan topic and is out of scope.

D4 (8.5.28, Sergeant 4) — FAIL-CLOSED MALFORMED-LOG SEMANTICS (owner
decision D4): a malformed log entry can no longer leave the run
HEALTHY. Malformed/incomplete event data, an unknown event signature,
a missing required indexed field, or any decoder exception lands the
entry in eventScan.malformedLogs with an explicit diagnostic naming
what was malformed — and, when the funding verdict would otherwise be
HEALTHY, the run verdict becomes UNKNOWN (exit 3). An already-unsafe
funding verdict (BRICKED/HALTED) or STALE_OR_CHANGED stands: it
derives from the independently cross-checked eth_call reads, not from
the logs, and demoting it would mask a known-bad state. Malformed
logs still never count as storm signals (F2 rule, unchanged).
Precedence: BRICKED/HALTED (2) > STORM (4, when enabled and
detected) > UNKNOWN/STALE (3) > HEALTHY (0); a malformed log demotes
HEALTHY to UNKNOWN but never promotes anything to HEALTHY.

Task D (8.5.29, Sergeant 4) — DETECTOR REFINEMENTS, on the verified
8.5.29 Task C combined candidate (Keccak fix + D4 semantics):
  * D5-OBS-1 FIX: the old default scan window spanned 1,001 blocks
    (latest-1000 .. latest), which the public RPC rejects with -32602
    (its corrected cap is a span of <= 999 blocks, i.e. <= 1,000 blocks
    inclusive, proven twice in 8.5.27). The default window is now
    latest-999 .. latest (1,000 blocks inclusive), and EVERY
    eth_getLogs the detector issues is split into chunks of span
    <= 999 by _split_range — a wider requested range is paginated,
    never sent as one oversized request.
  * PAGINATION: _fetch_logs_paginated tiles the requested range with
    no gaps, deduplicates re-delivered logs by on-chain identity
    (blockNumber, logIndex), and returns logs in block order even if
    a page arrives out of order. Dedup applies ONLY when the entry
    carries a logIndex (a real RPC log always does); entries without
    on-chain identity are never collapsed, preserving the pinned
    fail-loud rule (8.5.26 S4: byte-identical logs count as separate
    signals). A transport error or a non-list response in ANY chunk
    fails the whole fetch (fail-closed: a partial scan is a silent
    gap, never reported as complete).
  * UOE MONITOR (8.5.28 S5 gap analysis, integrated as a SEPARATE,
    DEFAULT-OFF capability): scan_uoe watches UserOperationEvent at
    the EntryPoint (the identified entryPoint from the paymaster when
    the run supplies one, else the live EntryPoint constant), with a
    strict decoder, window splitting, and a reconcile step that joins
    decoded UOEs to decoded SpendSettleds on userOpHash and emits
    SETTLED_UOE_DIVERGENCE diagnostics only. HARD RULES (gap
    analysis section 3b): UOE findings NEVER reclassify a verdict,
    NEVER count as F2 storm signals, and have NO alert class and NO
    exit code of their own — a UOE-based alert would need its own
    owner decision. Malformed UOE logs follow the D4 rule (recorded,
    attention, HEALTHY demoted to UNKNOWN, already-unsafe verdicts
    stand). A failed UOE scan (slow/down RPC) fails the run to
    UNKNOWN, like the fallback scan. LIVE DECODING STAYS
    INCONCLUSIVE: 0 live UserOperationEvent logs were observed in
    4,500 cumulative blocks (8.5.27 + 8.5.28); the monitor is design
    + fixture/local-emission evidence only until actual live logs are
    observed. It is OFF unless --uoe-monitor is passed.
  * F2 stays OFF by default (owner decision 1); no storm-gating code
    or default was changed. The B-vs-A precedence question stays
    OPEN; Semantics B remains as implemented.

Standard library only. No web3, no eth-account, no requests.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

try:  # script run: detector/ is on sys.path
    from keccak import keccak_256
except ImportError:  # package import: detector.gaspass_detector
    from .keccak import keccak_256

# ---------------------------------------------------------------------------
# Constants (measured / decided values from prior phases — NOT chain reads)
# ---------------------------------------------------------------------------
# F-S1-1 owner decision (a), 8.5.22/8.5.23: safe wait after a halt trip.
SAFE_WAIT_SECONDS = 120
# RecoveryPlan.sol: low-end cover epsilon and post-top-up margin.
LOW_END_EPSILON_WEI = 10 ** 15          # 0.001 ether
RECOVERY_MARGIN_WEI = 5 * 10 ** 14      # 0.0005 ether
# Atlantic testnet chain id (network reference only; overridable for tests).
DEFAULT_CHAIN_ID = 688689
# A block older than this is treated as stale (the RPC is behind).
DEFAULT_MAX_BLOCK_AGE_SECONDS = 300
# F2 (8.5.26): default storm threshold — max fallback signals per scan
# window before a storm is declared (when --storm-alert is enabled).
# Measured (fake transport AND real anvil, see PHASE_8_5_26_S2_F2_REPORT.md
# §1): honest traffic = 0 signals, one fallback episode = 2 signals
# (1 named event + 1 base-only SpendSettled), 5 episodes = 10 signals,
# 25 episodes = 50 signals. Default 10 therefore fires at ~5 episodes in
# one window and stays silent for 1-4 episodes of ordinary failover noise.
DEFAULT_STORM_MAX_EVENTS = 10
# Task D (8.5.29) — D5-OBS-1 fix. The public RPC rejects an eth_getLogs
# window whose span exceeds 999 blocks (1,000 blocks inclusive) with
# -32602 (8.5.27 §4c, proven twice: a 1,000-block window succeeds, a
# 1,001-block window fails). Every eth_getLogs the detector issues must
# satisfy toBlock - fromBlock <= MAX_LOG_SPAN. The old default window
# (latest-1000 .. latest, span 1000, 1,001 blocks inclusive) violated
# this and was rejected — the live scan path was non-functional with
# default arguments (fail-closed to UNKNOWN, but useless). The default
# window is now DEFAULT_SCAN_BLOCKS blocks inclusive (span 999).
MAX_LOG_SPAN = 999
DEFAULT_SCAN_BLOCKS = 1000

# ---------------------------------------------------------------------------
# Event signatures (canonical). Topic0 values are computed at import time
# with the in-repo pure-Python keccak and CROSS-CHECKED against the
# cast-computed values recorded below (cast 1.10.1, 2026-12-09). If the
# cross-check fails the module refuses to import — a wrong topic0 would
# silently miss every fallback event, which is a fail-OPEN bug.
# ---------------------------------------------------------------------------
EVENT_SIGNATURES = {
    "StreamPausedFallbackToBase":
        "StreamPausedFallbackToBase(bytes32,uint256)",
    "StreamStipendExhaustionFallbackToBase":
        "StreamStipendExhaustionFallbackToBase(bytes32,uint256)",
    "StreamDebitUnverifiedFallbackToBase":
        "StreamDebitUnverifiedFallbackToBase(bytes32,uint256)",
    # C4 item #1 (8.5.60): the two D2 fallback events. Names + signatures
    # confirmed against the merged tree (GasPassPaymasterLib.sol:463/:474
    # and sdk/src/abis.generated.ts:3656/:3713) — NOT guessed. Same
    # (bytes32 indexed streamId, uint256 amount) layout as the three
    # shipped fallback events, so the existing fallback decoder handles
    # them with no special case.
    "StreamCancelledFallbackToBase":
        "StreamCancelledFallbackToBase(bytes32,uint256)",
    "StreamSpenderRevokedFallbackToBase":
        "StreamSpenderRevokedFallbackToBase(bytes32,uint256)",
    # Coordinator (8.5.60, D-DEP9): the third D2/B fallback event.
    # S1/S2 keyed on the first two; the pin-mismatch event was 0 hits
    # (S3 §). Name + signature confirmed against the merged tree
    # (GasPassPaymasterLib.sol:1057, emitted :1084, and
    # sdk/src/abis.generated.ts:3675) — NOT guessed. Same
    # (bytes32 indexed streamId, uint256 amount) layout, so the existing
    # fallback decoder handles it with no special case.
    "StreamControllerPinMismatchFallbackToBase":
        "StreamControllerPinMismatchFallbackToBase(bytes32,uint256)",
    # PostOpMode is an enum -> uint8 in the canonical signature.
    "SpendSettled":
        "SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)",
}
# cast keccak outputs (2026-12-09) — the independent reference.
EXPECTED_TOPICS = {
    "StreamPausedFallbackToBase":
        "0x19d2fa9bc90616c6890bfca29c599457287dcdbb7aeddea3b371c97c354acfd9",
    "StreamStipendExhaustionFallbackToBase":
        "0xde788bd76e4b307bfebe20209183d0595878a81100a53b931c9e2bdb64b55f32",
    "StreamDebitUnverifiedFallbackToBase":
        "0x84caea8bc841d1dad571b43820fc78905e6bc72185c32c766e628c41aad5519e",
    # C4 item #1 (8.5.60): cast 1.10.1, 2026-12-10. The cancelled topic
    # ALSO matches the topic recorded in the lib doc comment
    # (GasPassPaymasterLib.sol:471-472) — two independent sources agree.
    "StreamCancelledFallbackToBase":
        "0x38e50b68fd37be27d22a7f762122656527468c1abb3f1166aab3bb7e065cd6d3",
    "StreamSpenderRevokedFallbackToBase":
        "0xf56351542963c7b756c470cc744224acdd6b5024ba7ac67f91d85fe9aed05908",
    # Coordinator (8.5.60, D-DEP9): cast 1.10.1, 2026-12-10.
    "StreamControllerPinMismatchFallbackToBase":
        "0xbfb6a4769943a8cb75c6b8ed671092dec3f034d1979c853e998f760812e5d897",
    "SpendSettled":
        "0xda6661277ee8dabf7c0b77a3d5444906f8a17687226eb50da9c073ecb8ea6216",
}
# C4 item #1 (8.5.60): the canonical fallback-event name list, in scan
# order. The scan filter, the fallback count and the storm breakdown all
# derive from this ONE tuple so they cannot drift apart again.
FALLBACK_EVENT_NAMES = (
    "StreamPausedFallbackToBase",
    "StreamStipendExhaustionFallbackToBase",
    "StreamDebitUnverifiedFallbackToBase",
    "StreamCancelledFallbackToBase",
    "StreamSpenderRevokedFallbackToBase",
    "StreamControllerPinMismatchFallbackToBase",
)
EVENT_TOPICS = {}
for _name, _sig in EVENT_SIGNATURES.items():
    _topic = "0x" + keccak_256(_sig.encode()).hex()
    if _topic != EXPECTED_TOPICS[_name]:
        raise RuntimeError(
            f"keccak cross-check FAILED for {_name}: computed {_topic}, "
            f"expected {EXPECTED_TOPICS[_name]} (cast). Refusing to run."
        )
    EVENT_TOPICS[_name] = _topic

# D4 (8.5.28): reverse lookup topic0 -> event name. An unknown topic0 is
# a malformed entry with an explicit diagnostic (rule b), never a
# StopIteration with an empty reason and never a decoded event.
TOPIC_TO_NAME = {topic: name for name, topic in EVENT_TOPICS.items()}

# Fallback-event data layout: (bytes32 indexed streamId, uint256 amount).
# SpendSettled data layout (after 3 indexed topics):
#   word0 mode (uint8), word1 actualGasCost, word2 streamPortion,
#   word3 basePortion, word4 postOpGasReserveCost.
SPEND_SETTLED_DATA_WORDS = 5
SPEND_SETTLED_STREAM_PORTION_WORD = 2

# ---------------------------------------------------------------------------
# UserOperationEvent — Task D (8.5.29), from the 8.5.28 S5 gap analysis.
# The topic0 is deliberately NOT added to EVENT_SIGNATURES /
# EXPECTED_TOPICS / EVENT_TOPICS: those three dicts are the fallback-scan
# contract (the filter-pin test asserts the eth_getLogs filter carries
# exactly those six topics), and the UOE scan is a SEPARATE filter
# (address = EntryPoint, topics = [UOE_TOPIC]). The import-time
# keccak-vs-cast cross-check is done here, standalone, for the same
# reason: a wrong topic0 would silently miss every UOE (fail-open).
# Canonical signature (EntryPoint v0.7.0 IEntryPoint.sol):
#   event UserOperationEvent(bytes32 indexed userOpHash,
#     address indexed sender, address indexed paymaster, uint256 nonce,
#     bool success, uint256 actualGasCost, uint256 actualGasUsed)
# Layout: 4 topics (topic0 + userOpHash, sender, paymaster) + 4 data
# words (nonce, success, actualGasCost, actualGasUsed), 128 data bytes.
# ---------------------------------------------------------------------------
UOE_SIGNATURE = ("UserOperationEvent(bytes32,address,address,uint256,"
                 "bool,uint256,uint256)")
UOE_EXPECTED_TOPIC = ("0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f")
UOE_TOPIC = "0x" + keccak_256(UOE_SIGNATURE.encode()).hex()
if UOE_TOPIC != UOE_EXPECTED_TOPIC:
    raise RuntimeError(
        f"keccak cross-check FAILED for UserOperationEvent: computed "
        f"{UOE_TOPIC}, expected {UOE_EXPECTED_TOPIC} (cast 1.10.1). "
        f"Refusing to run."
    )
UOE_DATA_WORDS = 4
# Live EntryPoint v0.7.0 on Pharos Atlantic Testnet (verified 8.5.27 and
# re-verified 8.5.28: eth_getCode = 16,035 bytes, same prefix). Default
# emitter for the UOE monitor when the caller does not pin one; run()
# prefers the identified entryPoint from the paymaster itself.
LIVE_ENTRYPOINT = "0x0000000071727De22E5E9d8BAf0edAc6f37da032"

# ---------------------------------------------------------------------------
# StreamCancelled — C4 item #5 (8.5.60), S4F8.
# Same standalone-topic pattern as UserOperationEvent above: the topic0
# is deliberately NOT added to EVENT_SIGNATURES / EXPECTED_TOPICS /
# EVENT_TOPICS (those three dicts are the paymaster fallback-scan
# contract), because StreamCancelled is emitted by the STREAM
# CONTROLLER, not the paymaster — the cancel scan is a SEPARATE filter
# (address = streamController, topics = [CANCEL_TOPIC]).
# Canonical signature (GasStreamController.sol:141, merged tree):
#   event StreamCancelled(bytes32 indexed streamId, uint256 forfeited);
# Layout: 2 topics (topic0 + streamId) + 1 data word (forfeited).
# ---------------------------------------------------------------------------
CANCEL_SIGNATURE = "StreamCancelled(bytes32,uint256)"
CANCEL_EXPECTED_TOPIC = ("0x867ae8a170f136945a912aac20437ef2990121411607c5ebd943ef777a2abb1e")
CANCEL_TOPIC = "0x" + keccak_256(CANCEL_SIGNATURE.encode()).hex()
if CANCEL_TOPIC != CANCEL_EXPECTED_TOPIC:
    raise RuntimeError(
        f"keccak cross-check FAILED for StreamCancelled: computed "
        f"{CANCEL_TOPIC}, expected {CANCEL_EXPECTED_TOPIC} (cast 1.10.1). "
        f"Refusing to run."
    )
CANCEL_DATA_WORDS = 1

# ---------------------------------------------------------------------------
# PostOpRevertReason — C4 item #6 (8.5.60), S4F1/S4F5.
# Same standalone-topic pattern as UOE: the event is emitted by the
# ENTRYPOINT, not the paymaster — the postOp-revert scan is a SEPARATE
# filter (address = EntryPoint, topics = [POST_OP_REVERT_TOPIC]).
# Canonical signature (EntryPoint v0.7.0, verified against the
# @account-abstraction/contracts 0.7.0 artifact
# sdk/node_modules/@account-abstraction/contracts/artifacts/EntryPoint.json):
#   event PostOpRevertReason(bytes32 indexed userOpHash,
#     address indexed sender, uint256 nonce, bytes revertReason);
# Layout: 3 topics (topic0 + userOpHash + sender) + data words
# (nonce, bytes-offset, bytes-length, revertReason bytes padded).
# NOTE — v0.7 shape, NOT v0.6: v0.6 had (userOpHash, sender, paymaster,
# reason) with paymaster indexed; v0.7 REMOVED the paymaster topic and
# ADDED nonce. There is therefore NO paymaster filter for this event —
# attribution to OUR paymaster is by JOINING to UserOperationEvent on
# userOpHash in the same window (the UOE carries the paymaster as
# topics[3]). A revert with no matching UOE in the window is
# UNATTRIBUTED (window-edge possible), never silently counted as ours.
# The two drain errors are NOT events and cannot be watched via
# eth_getLogs directly — StreamDebitFailed / StreamNotFound are
# identified by the 4-byte error selector at the head of the
# ABI-encoded revertReason bytes:
#   StreamDebitFailed(bytes32,uint256) -> 0x8f91dca7, reason is 68 bytes
#     (selector + 32-byte streamId + 32-byte amount)
#   StreamNotFound(bytes32) -> 0xce6bb620, reason is 36 bytes
#     (selector + 32-byte streamId)
# Selectors below are cast-computed (cast sig, 2026-12-10) and
# cross-checked at import time by the _selector() computation.
# ---------------------------------------------------------------------------
POST_OP_REVERT_SIGNATURE = "PostOpRevertReason(bytes32,address,uint256,bytes)"
POST_OP_REVERT_EXPECTED_TOPIC = ("0xf62676f440ff169a3a9afdbf812e89e7f95975ee8e5c31214ffdef631c5f4792")
POST_OP_REVERT_TOPIC = "0x" + keccak_256(POST_OP_REVERT_SIGNATURE.encode()).hex()
if POST_OP_REVERT_TOPIC != POST_OP_REVERT_EXPECTED_TOPIC:
    raise RuntimeError(
        f"keccak cross-check FAILED for PostOpRevertReason: computed "
        f"{POST_OP_REVERT_TOPIC}, expected {POST_OP_REVERT_EXPECTED_TOPIC} "
        f"(cast 1.10.1, EntryPoint v0.7.0 artifact). Refusing to run."
    )
POST_OP_REVERT_REASON_OFFSET = 64  # bytes param sits after (nonce, offset, length)
STREAM_DEBIT_FAILED_SELECTOR = "0x8f91dca7"   # StreamDebitFailed(bytes32,uint256)
STREAM_NOT_FOUND_SELECTOR = "0xce6bb620"      # StreamNotFound(bytes32)

# ---------------------------------------------------------------------------
# Observable (attention-only) events — Candidate B (2026-12-11).
# Paymaster-emitted names join the main scan filter; defender/registry
# names are scanned separately (scan_observable) because their emitter
# differs. None of these ever change the funding verdict or count as
# F2 storm signals; they set attention and (in the cursor pipeline)
# emit one alert per event. Signatures confirmed against contracts/
# (GasPassPaymaster.sol, GasPassPaymasterLib.sol,
# SelfDefendingController.sol, GasPassRegistry.sol, OpenZeppelin
# Pausable for Paused/Unpaused — non-indexed account). Topic0s are
# keccak-computed at import and cross-checked against cast 1.10.1
# outputs recorded below, same fail-closed rule as the fallback topics.
# Spec: (signature, ((indexed_name, kind), ...), data_kind) where kind
# in {bytes32,address} and data_kind in
# {none,address,string,bytes,amount_bytes} (amount_bytes =
# uint256 amount + dynamic bytes reason).
# ---------------------------------------------------------------------------
OBSERVABLE_EVENT_SPECS = {
    # Paymaster emitter.
    "SpendSettledAfterRevoke": (
        "SpendSettledAfterRevoke(bytes32,address,bytes32,string)",
        (("policyId", "bytes32"), ("user", "address"),
         ("userOpHash", "bytes32")), "string"),
    "SpendRecordFailed": (
        "SpendRecordFailed(bytes32,address,uint256,bytes)",
        (("policyId", "bytes32"), ("user", "address")), "amount_bytes"),
    "StreamDailySpendRecordFailed": (
        "StreamDailySpendRecordFailed(bytes32,address,uint256,bytes)",
        (("policyId", "bytes32"), ("user", "address")), "amount_bytes"),
    "ReservationSettleFailed": (
        "ReservationSettleFailed(bytes32,bytes)",
        (("userOpHash", "bytes32"),), "bytes"),
    "DefenderReportFailed": (
        "DefenderReportFailed(bytes32,address,string)",
        (("policyId", "bytes32"), ("user", "address")), "string"),
    "Paused": ("Paused(address)", (), "address"),
    "Unpaused": ("Unpaused(address)", (), "address"),
    # Defender emitter (SelfDefendingController).
    "CircuitBreakerTripped": (
        "CircuitBreakerTripped(address,string)",
        (("by", "address"),), "string"),
    "CircuitBreakerReset": (
        "CircuitBreakerReset(address)", (("by", "address"),), "none"),
    "GlobalPaused": ("GlobalPaused(address)", (("by", "address"),), "none"),
    "GlobalUnpaused": (
        "GlobalUnpaused(address)", (("by", "address"),), "none"),
    # Registry emitter (GasPassRegistry).
    "PolicyPaused": ("PolicyPaused(bytes32)", (("policyId", "bytes32"),), "none"),
    "PolicyRevoked": (
        "PolicyRevoked(bytes32)", (("policyId", "bytes32"),), "none"),
    "QuotaEngineConsumeFailed": (
        "QuotaEngineConsumeFailed(bytes32,address,uint256,bytes)",
        (("policyId", "bytes32"), ("user", "address")), "amount_bytes"),
}
OBSERVABLE_EXPECTED_TOPICS = {
    "SpendSettledAfterRevoke":
        "0x865f569ad8cb8ced9df5df8c23ed1d6c9b6e9aa8e1ca794770fc0583d6cee55c",
    "SpendRecordFailed":
        "0xf37530758d15b2f5d5c4dfdee2cb72f870ccf47094ef295ee00a5b2778b0fc0e",
    "StreamDailySpendRecordFailed":
        "0x52004014a7a69f4b09d668316e9d12ce49ee94100f11d005829623485958f2c7",
    "ReservationSettleFailed":
        "0xe2c2669c26429235bad0e45195ab88148c5f7867262874b01afab64cc89e5d00",
    "DefenderReportFailed":
        "0x13e06eb831c8ff99b560c4368da04fb95b246d98f5119a8f365a90a45b4314ed",
    "Paused":
        "0x62e78cea01bee320cd4e420270b5ea74000d11b0c9f74754ebdbfc544b05a258",
    "Unpaused":
        "0x5db9ee0a495bf2e6ff9c91a7834c1ba4fdd244a5e8aa4e537bd38aeae4b073aa",
    "CircuitBreakerTripped":
        "0xa7938197d4630917fa523450d6c043caf7458abf26acf25f4cde564aafea80ff",
    "CircuitBreakerReset":
        "0x07663ee3f7c1099057fc9fc555efb675b77fe234386ec977b12f15d5f24fd030",
    "GlobalPaused":
        "0x8bc2b99bfe11bf198e76e281430752d814ff2182396d6077862d811084940095",
    "GlobalUnpaused":
        "0xd8d08497c02438f5a32e37a6f28306a0c754868caf16d03415f3f97cfd0ba4f3",
    "PolicyPaused":
        "0xf409d96c5c351b4aa9d2d38b1ad4e9dc7dd49010cbab1187c9a345ce82e92b32",
    "PolicyRevoked":
        "0xd45436e83f43338af1c71ed2b0f4ea7732056d83af449cfa6ffcac14ac141726",
    "QuotaEngineConsumeFailed":
        "0xd22b70414821a137e8928aacd5392ee410e127dc3b8476897071ada2df6df63b",
}
PAYMASTER_OBSERVABLE_NAMES = (
    "SpendSettledAfterRevoke", "SpendRecordFailed",
    "StreamDailySpendRecordFailed", "ReservationSettleFailed",
    "DefenderReportFailed", "Paused", "Unpaused",
)
DEFENDER_OBSERVABLE_NAMES = (
    "CircuitBreakerTripped", "CircuitBreakerReset",
    "GlobalPaused", "GlobalUnpaused",
)
REGISTRY_OBSERVABLE_NAMES = (
    "PolicyPaused", "PolicyRevoked", "QuotaEngineConsumeFailed",
)
OBSERVABLE_TOPICS = {}
for _name, (_sig, _idx, _dk) in OBSERVABLE_EVENT_SPECS.items():
    _topic = "0x" + keccak_256(_sig.encode()).hex()
    if _topic != OBSERVABLE_EXPECTED_TOPICS[_name]:
        raise RuntimeError(
            f"keccak cross-check FAILED for {_name}: computed {_topic}, "
            f"expected {OBSERVABLE_EXPECTED_TOPICS[_name]} (cast). "
            f"Refusing to run."
        )
    OBSERVABLE_TOPICS[_name] = _topic
OBSERVABLE_TOPIC_TO_NAME = {t: n for n, t in OBSERVABLE_TOPICS.items()}

# ---------------------------------------------------------------------------
# Function selectors (canonical signatures, computed the same way).
# ---------------------------------------------------------------------------
def _selector(sig: str) -> str:
    return "0x" + keccak_256(sig.encode()).hex()[:8]


SELECTORS = {
    "expectedDeposit": _selector("expectedDeposit()"),
    "getDeposit": _selector("getDeposit()"),
    "shortObserved": _selector("shortObserved()"),
    "FUNDING_DELTA": _selector("FUNDING_DELTA()"),
    "FUNDING_HALT_BOUND": _selector("FUNDING_HALT_BOUND()"),
    "boundPolicyId": _selector("boundPolicyId()"),
    "paused": _selector("paused()"),
    "defender": _selector("defender()"),
    "streamController": _selector("streamController()"),
    "entryPoint": _selector("entryPoint()"),
    "registry": _selector("registry()"),
    "spendRateWindow": _selector("spendRateWindow()"),
    # C4 item #7 (8.5.60): defender spend-rate watch — read the
    # threshold, the breaker state and the rate itself. Signatures
    # confirmed against the merged tree's SelfDefendingController.sol
    # (spendRateThreshold :244, getSpendRate :677, isCircuitBreakerTripped
    # :630). Cast cross-check (2026-12-10): spendRateThreshold()
    # 0x31f7585b, getSpendRate(uint256) 0xd266410f,
    # isCircuitBreakerTripped() 0xd8da3b49.
    "spendRateThreshold": _selector("spendRateThreshold()"),
    "getSpendRate": _selector("getSpendRate(uint256)"),
    "isCircuitBreakerTripped": _selector("isCircuitBreakerTripped()"),
    # C4 item #3 (8.5.60): pinned-stream correlation — resolve a
    # SpendSettled's (policyId, user) to its stream id via the paymaster's
    # public streamOf mapping (GasPassPaymaster.sol:836). Cast
    # cross-check (2026-12-10): streamOf(bytes32,address) 0x06158ddc.
    "streamOf": _selector("streamOf(bytes32,address)"),
}

# ---------------------------------------------------------------------------
# Errors — every failure mode is explicit; nothing is swallowed.
# ---------------------------------------------------------------------------
class DetectorError(Exception):
    """Base class; message is reported, verdict becomes UNKNOWN."""


class RpcError(DetectorError):
    pass


class RateLimitedError(RpcError):
    """HTTP 429 from the RPC endpoint. Carries the server-provided
    Retry-After delay in seconds (float) when parseable, else None.
    The cursor pipeline honours it in its backoff; a snapshot run
    still fails closed to UNKNOWN exactly like any RpcError."""

    def __init__(self, message, retry_after=None):
        super().__init__(message)
        self.retry_after = retry_after


class MalformedResponse(DetectorError):
    pass


class WrongAddress(DetectorError):
    pass


class ChainMismatch(DetectorError):
    pass


class StaleState(DetectorError):
    pass


class InconsistentState(DetectorError):
    pass


# ---------------------------------------------------------------------------
# Minimal JSON-RPC client (stdlib only). Single attempt per call: a retry
# could return a DIFFERENT block's state and hide a state change, so a
# failed call fails the whole run (fail-closed) instead of being retried
# into a different snapshot.
# ---------------------------------------------------------------------------
def _validate_rpc_url(url: str) -> str:
    """Reject non-http(s) / credentialed RPC URLs at construction.

    Bug-hunt 2026-12-16: the monitor validates rpc_url (scheme, host,
    embedded credentials) but the detector CLI did not, so
    --rpc-url file:///etc/passwd reached urllib (which happily
    speaks file/ftp) and https://user:pass@host put credentials in
    a value that error paths and logs may echo. Same pattern as
    detector/monitor/gaspass_monitor.py build_config. Raises
    ValueError, which the CLI already maps to usage error (exit 1).
    The URL itself is never echoed in the message.
    """
    if not isinstance(url, str) or not url or url != url.strip() \
            or any(ord(c) < 0x21 or ord(c) == 0x7F for c in url):
        raise ValueError("rpc_url: must be an http(s) URL with a host")
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("rpc_url: must be an http(s) URL with a host")
    if parts.username is not None or parts.password is not None:
        raise ValueError("rpc_url: embedded credentials are not accepted")
    try:
        _ = parts.port  # raises ValueError on an out-of-range port
    except ValueError:
        raise ValueError("rpc_url: invalid port") from None
    return url


class RpcClient:
    def __init__(self, url: str, timeout: float = 15.0, transport=None):
        self.url = _validate_rpc_url(url)
        self.timeout = timeout
        self._transport = transport  # test hook: callable(method, params)

    def call(self, method: str, params):
        if self._transport is not None:
            return self._transport(method, params)
        body = json.dumps(
            {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
        ).encode()
        req = urllib.request.Request(
            self.url, data=body, headers={"Content-Type": "application/json"}
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                # DAY1-S2: bounded read — a malicious/broken RPC must not
                # OOM the monitor with an unbounded response body.
                raw = resp.read(8 * 1024 * 1024 + 1)
                if len(raw) > 8 * 1024 * 1024:
                    raise MalformedResponse(
                        f"RPC response exceeds 8 MiB bound on {method}")
                payload = json.loads(raw.decode())
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                retry_after = None
                raw_ra = None
                try:
                    raw_ra = exc.headers.get("Retry-After") if exc.headers else None
                except Exception:
                    raw_ra = None
                if raw_ra is not None:
                    try:
                        # R2-S1: the header is untrusted. float() accepts
                        # 'inf'/'1e999' and huge values; honoured uncapped
                        # as a backoff floor they blind the daemon for
                        # effectively forever. Finite values are honoured
                        # up to a 1h ceiling; non-finite means unparseable.
                        parsed = float(str(raw_ra).strip())
                        retry_after = (min(3600.0, max(0.0, parsed))
                                       if math.isfinite(parsed) else None)
                    except (TypeError, ValueError):
                        retry_after = None
                raise RateLimitedError(
                    f"RPC rate limited (HTTP 429) on {method}"
                    + (f"; Retry-After {retry_after}s" if retry_after is not None
                       else ""),
                    retry_after=retry_after,
                ) from exc
            raise RpcError(
                f"RPC transport error on {method}: HTTP {exc.code} {exc.reason}"
            ) from exc
        except urllib.error.URLError as exc:
            raise RpcError(f"RPC transport error on {method}: {exc}") from exc
        except (ValueError, UnicodeDecodeError) as exc:
            raise MalformedResponse(f"RPC returned non-JSON on {method}: {exc}") from exc
        # F1 (8.5.26): the JSON envelope itself is untrusted. A null / list /
        # int / string payload makes `"error" in payload` raise TypeError
        # (or `payload["result"]` raise TypeError) instead of failing
        # closed. Require a dict before touching any key.
        if not isinstance(payload, dict):
            raise MalformedResponse(
                f"RPC response is not a JSON object on {method}"
            )
        if "error" in payload:
            # DAY1-S2: error text is untrusted and may echo the request
            # URL (key-bearing path/query) — redact + cap before it can
            # reach alerts/logs.
            _err = " ".join(
                "[url-redacted]" if tok.startswith(("http://", "https://"))
                else tok
                for tok in str(payload["error"]).split())[:300]
            raise RpcError(f"RPC error on {method}: {_err}")
        if "result" not in payload:
            raise MalformedResponse(f"RPC response missing 'result' on {method}")
        return payload["result"]


# ---------------------------------------------------------------------------
# Strict ABI decoding of single-value view returns. Any deviation from the
# exact 32-byte layout is malformed -> UNKNOWN (never a zero default).
# ---------------------------------------------------------------------------
_HEX_DIGITS = frozenset("0123456789abcdefABCDEF")


def _is_hex_digits(text: str) -> bool:
    """True iff every char is a hex digit. bytes.fromhex alone is
    NOT a validator: it silently ignores ASCII whitespace between
    byte pairs, so "ab"*31 + "  " (66 chars, 31 bytes) passed as a
    32-byte topic word and a space-padded address passed config
    validation. Strict decoding rejects whitespace outright."""
    return all(c in _HEX_DIGITS for c in text)


def _require_hex(data, what: str) -> bytes:
    if not isinstance(data, str) or not data.startswith("0x"):
        raise MalformedResponse(f"{what}: not a 0x-hex string: {data!r}")
    hexpart = data[2:]
    if not _is_hex_digits(hexpart):
        raise MalformedResponse(f"{what}: invalid hex: {data!r}")
    # JSON-RPC allows odd-length quantities ("0x1"); pad to even.
    if len(hexpart) % 2:
        hexpart = "0" + hexpart
    try:
        return bytes.fromhex(hexpart)
    except ValueError as exc:
        raise MalformedResponse(f"{what}: invalid hex: {data!r}") from exc


def _is_topic_word(value) -> bool:
    """D4 (8.5.28) rule (c): True iff value is a well-formed 32-byte 0x
    topic word — "0x" + 64 hex chars. Indexed fields are fixed
    32-byte words, so unlike _require_hex there is NO odd-length padding
    and NO short value accepted: a short / non-hex / wrong-length topic
    is a missing or malformed required indexed field, never a value to
    decode (closes the S4-F2 known gap pinned in 8.5.26, where "0x12"
    decoded as a policyId and "0x34" as the user "0x0x34"). The prefix
    and hex digits are case-insensitive (pinned by
    test_topic0_uppercase_hex_decodes: topic0 is matched after
    .lower()); case changes the spelling, never the 32-byte value, so
    it is not a malformation."""
    if not isinstance(value, str) or len(value) != 66 or value[:2].lower() != "0x":
        return False
    return _is_hex_digits(value[2:])


def _decode_word(raw: bytes, what: str) -> bytes:
    if len(raw) != 32:
        raise MalformedResponse(
            f"{what}: expected exactly 32 bytes, got {len(raw)}: 0x{raw.hex()}"
        )
    return raw


def _decode_uint(raw: bytes, what: str) -> int:
    return int.from_bytes(_decode_word(raw, what), "big")


def _decode_int(raw: bytes, what: str) -> int:
    return int.from_bytes(_decode_word(raw, what), "big", signed=True)


def _decode_bool(raw: bytes, what: str) -> bool:
    word = _decode_word(raw, what)
    if word == b"\x00" * 31 + b"\x01":
        return True
    if word == b"\x00" * 32:
        return False
    raise MalformedResponse(f"{what}: bool word is neither 0 nor 1: 0x{word.hex()}")


def _decode_address(raw: bytes, what: str) -> str:
    word = _decode_word(raw, what)
    if word[:12] != b"\x00" * 12:
        raise MalformedResponse(f"{what}: address word has non-zero padding: 0x{word.hex()}")
    return "0x" + word[12:].hex()


def _decode_bytes32(raw: bytes, what: str) -> str:
    return "0x" + _decode_word(raw, what).hex()


def _parse_block_number(value, what: str) -> int:
    raw = _require_hex(value, what)
    if len(raw) > 32:
        raise MalformedResponse(f"{what}: block number too long: {value!r}")
    return int.from_bytes(raw, "big")


def _log_identity(entry, serial):
    """Dedup identity for one log entry (Task D pagination).

    Returns the on-chain identity (blockNumber, logIndex, transactionHash)
    when the entry carries it: two distinct logs never share it, and an
    exact re-delivery (overlapping pages, or a transport returning the
    same log twice) always collapses to one. A real RPC log ALWAYS
    carries blockNumber + logIndex, so real re-delivery is always
    detectable this way.

    When the entry does NOT carry a logIndex, no identity exists to
    dedup on — the detector cannot tell re-delivery from distinct
    events, so the entry is given a UNIQUE serial identity and is
    NEVER collapsed. That preserves the pinned rule (8.5.26 S4,
    test_duplicate_identical_logs_counted_no_dedup): byte-identical
    logs without on-chain identity count as separate signals
    (fail-loud by design), and a malformed entry is recorded once per
    delivery. `serial` is the caller's running delivery counter."""
    if isinstance(entry, dict):
        bn = entry.get("blockNumber")
        li = entry.get("logIndex")
        tx = entry.get("transactionHash")
        if isinstance(bn, str) and isinstance(li, str):
            return ("log", bn.lower(), li.lower(),
                    tx.lower() if isinstance(tx, str) else None)
    return ("noidx", serial)


def _log_order(entry):
    """Sort key for merged pages: (blockNumber, logIndex) as ints.

    A missing or unparseable field sorts first (-1) so the entry is kept
    and ordered deterministically instead of being dropped or crashing
    the sort. Entries that are not objects sort before all objects."""
    if not isinstance(entry, dict):
        return (-1, -1)

    def _num(value):
        if isinstance(value, str) and value.startswith("0x"):
            try:
                return int(value, 16)
            except ValueError:
                return -1
        if isinstance(value, int) and not isinstance(value, bool):
            return value
        return -1

    return (_num(entry.get("blockNumber")), _num(entry.get("logIndex")))


def _decode_user_operation_event(entry):
    """Strictly decode one UserOperationEvent log (Task D; 8.5.28 S5
    gap analysis section 3a, ported from the standalone prototype
    uoe_monitor.py — same rules, same diagnostics, adapted to the
    detector's own strict helpers).

    Raises MalformedResponse on ANY shape violation — never a silent
    mis-decode, never a crash on untrusted input — and on a topic0 that
    is not UserOperationEvent (a non-UOE log under the UOE filter is
    recorded malformed, never dropped, never decoded as a UOE).
    Zero paymaster (0x000...000) is VALID: it means "no paymaster"
    (the 8.5.27 V2 trigger op has exactly that) and must not be
    treated as malformed."""
    if not isinstance(entry, dict):
        raise MalformedResponse(f"UOE log entry is not an object: {entry!r}")
    topics = entry.get("topics")
    if not isinstance(topics, list) or not topics:
        raise MalformedResponse(
            f"UOE log topics is not a non-empty list: {topics!r}"
        )
    if not all(isinstance(t, str) for t in topics):
        raise MalformedResponse("UOE log topics contain a non-string")
    if topics[0].lower() != UOE_TOPIC:
        raise MalformedResponse(
            f"not a UserOperationEvent: topic0 {topics[0]!r} — no UOE "
            f"decoder for this event; log ignored, never treated as SAFE"
        )
    for _i, _t in enumerate(topics):
        if not _is_topic_word(_t):
            raise MalformedResponse(
                f"UOE log topic[{_i}] is not a well-formed 32-byte 0x "
                f"word: {_t!r} — required indexed field malformed or missing"
            )
    data = _require_hex(entry.get("data"), "UOE log data")
    if len(topics) != 4:
        raise MalformedResponse(
            f"UserOperationEvent has {len(topics)} topics, want 4 "
            f"(topic0 + userOpHash + sender + paymaster)"
        )
    if len(data) != 32 * UOE_DATA_WORDS:
        raise MalformedResponse(
            f"UserOperationEvent data is {len(data)} bytes, expected "
            f"{32 * UOE_DATA_WORDS} (4 words: nonce, success, "
            f"actualGasCost, actualGasUsed)"
        )
    words = [
        int.from_bytes(data[i * 32:(i + 1) * 32], "big")
        for i in range(UOE_DATA_WORDS)
    ]
    if words[1] not in (0, 1):
        raise MalformedResponse(
            f"UserOperationEvent success word is {words[1]}, want 0 or 1"
        )
    return {
        "blockNumber": entry.get("blockNumber"),
        "transactionHash": entry.get("transactionHash"),
        "logIndex": entry.get("logIndex"),
        "address": entry.get("address"),
        "blockHash": entry.get("blockHash"),
        "removed": entry.get("removed") is True,
        "userOpHash": topics[1],
        # Strict address decode (non-zero padding rejected), same rule
        # as the SpendSettled user topic (D4 rule (c)).
        "sender": _decode_address(
            bytes.fromhex(topics[2][2:]),
            "UserOperationEvent sender (topics[2])",
        ),
        "paymaster": _decode_address(
            bytes.fromhex(topics[3][2:]),
            "UserOperationEvent paymaster (topics[3])",
        ),
        "nonce": words[0],
        "success": bool(words[1]),
        "actualGasCost": words[2],
        "actualGasUsed": words[3],
    }


def _decode_stream_cancelled(entry):
    """Strictly decode one StreamCancelled log (C4 item #5, 8.5.60, S4F8).

    Same strictness rules as _decode_user_operation_event: raises
    MalformedResponse on ANY shape violation — never a silent mis-decode,
    never a crash on untrusted input — and on a topic0 that is not
    StreamCancelled (a non-cancel log under the cancel filter is
    recorded malformed, never dropped, never decoded as a cancel).
    The forfeited amount is the accrued remainder at cancel time
    (GasStreamController.cancelStream materialises the checkpoint first).
    """
    if not isinstance(entry, dict):
        raise MalformedResponse(f"StreamCancelled log entry is not an object: {entry!r}")
    topics = entry.get("topics")
    if not isinstance(topics, list) or not topics:
        raise MalformedResponse(
            f"StreamCancelled log topics is not a non-empty list: {topics!r}"
        )
    if not all(isinstance(t, str) for t in topics):
        raise MalformedResponse("StreamCancelled log topics contain a non-string")
    if topics[0].lower() != CANCEL_TOPIC:
        raise MalformedResponse(
            f"not a StreamCancelled event: topic0 {topics[0]!r} — no "
            f"decoder for this event; log ignored, never treated as SAFE"
        )
    for _i, _t in enumerate(topics):
        if not _is_topic_word(_t):
            raise MalformedResponse(
                f"StreamCancelled log topic[{_i}] is not a well-formed "
                f"32-byte 0x word: {_t!r} — required indexed field "
                f"malformed or missing"
            )
    data = _require_hex(entry.get("data"), "StreamCancelled log data")
    if len(topics) != 2:
        raise MalformedResponse(
            f"StreamCancelled has {len(topics)} topics, want 2 "
            f"(topic0 + streamId)"
        )
    if len(data) != 32 * CANCEL_DATA_WORDS:
        raise MalformedResponse(
            f"StreamCancelled log data is {len(data)} bytes, expected "
            f"{32 * CANCEL_DATA_WORDS} (1 word: forfeited)"
        )
    return {
        "blockNumber": entry.get("blockNumber"),
        "transactionHash": entry.get("transactionHash"),
        "logIndex": entry.get("logIndex"),
        "address": entry.get("address"),
        "blockHash": entry.get("blockHash"),
        "removed": entry.get("removed") is True,
        "streamId": topics[1],
        "forfeited": int.from_bytes(data, "big"),
    }


def _decode_post_op_revert(entry):
    """Strictly decode one PostOpRevertReason log (C4 item #6, 8.5.60,
    S4F1/S4F5). EntryPoint v0.7.0 shape: 3 topics (topic0 + userOpHash +
    sender) and data (uint256 nonce, bytes revertReason).

    The revertReason bytes are classified by 4-byte error selector:
      StreamDebitFailed(bytes32,uint256) -> "StreamDebitFailed" with the
        streamId and amount decoded (68-byte reason).
      StreamNotFound(bytes32) -> "StreamNotFound" with the streamId
        decoded (36-byte reason).
      Anything else (including a reason too short to carry a selector)
        -> "other" with the raw selector (or None) recorded.
    A reason whose length does not match its claimed error is "other",
    never force-decoded: a truncated StreamDebitFailed reason is evidence
    of a malformed log or a different error, not a drain signal.
    Raises MalformedResponse on ANY shape violation (see
    _decode_stream_cancelled)."""
    if not isinstance(entry, dict):
        raise MalformedResponse(f"PostOpRevertReason log entry is not an object: {entry!r}")
    topics = entry.get("topics")
    if not isinstance(topics, list) or not topics:
        raise MalformedResponse(
            f"PostOpRevertReason log topics is not a non-empty list: {topics!r}"
        )
    if not all(isinstance(t, str) for t in topics):
        raise MalformedResponse("PostOpRevertReason log topics contain a non-string")
    if topics[0].lower() != POST_OP_REVERT_TOPIC:
        raise MalformedResponse(
            f"not a PostOpRevertReason event: topic0 {topics[0]!r} — no "
            f"decoder for this event; log ignored, never treated as SAFE"
        )
    for _i, _t in enumerate(topics):
        if not _is_topic_word(_t):
            raise MalformedResponse(
                f"PostOpRevertReason log topic[{_i}] is not a well-formed "
                f"32-byte 0x word: {_t!r} — required indexed field "
                f"malformed or missing"
            )
    if len(topics) != 3:
        raise MalformedResponse(
            f"PostOpRevertReason has {len(topics)} topics, want 3 "
            f"(topic0 + userOpHash + sender)"
        )
    data = _require_hex(entry.get("data"), "PostOpRevertReason log data")
    # ABI encoding of (uint256 nonce, bytes revertReason): nonce word,
    # offset word (must be 64), length word, reason bytes padded to 32.
    if len(data) < 96:
        raise MalformedResponse(
            f"PostOpRevertReason log data is {len(data)} bytes, want at "
            f"least 96 (nonce + offset + length)"
        )
    offset = int.from_bytes(data[32:64], "big")
    if offset != POST_OP_REVERT_REASON_OFFSET:
        raise MalformedResponse(
            f"PostOpRevertReason bytes offset is {offset}, want "
            f"{POST_OP_REVERT_REASON_OFFSET}"
        )
    length = int.from_bytes(data[64:96], "big")
    padded = ((length + 31) // 32) * 32
    if len(data) != 96 + padded:
        raise MalformedResponse(
            f"PostOpRevertReason log data is {len(data)} bytes, want "
            f"{96 + padded} for a {length}-byte reason"
        )
    reason = data[96:96 + length]
    error, error_selector, stream_id, amount = "other", None, None, None
    if len(reason) >= 4:
        error_selector = "0x" + reason[:4].hex()
        if (error_selector == STREAM_DEBIT_FAILED_SELECTOR
                and len(reason) == 68):
            error = "StreamDebitFailed"
            stream_id = "0x" + reason[4:36].hex()
            amount = int.from_bytes(reason[36:68], "big")
        elif (error_selector == STREAM_NOT_FOUND_SELECTOR
                and len(reason) == 36):
            error = "StreamNotFound"
            stream_id = "0x" + reason[4:36].hex()
    return {
        "blockNumber": entry.get("blockNumber"),
        "transactionHash": entry.get("transactionHash"),
        "logIndex": entry.get("logIndex"),
        "address": entry.get("address"),
        "blockHash": entry.get("blockHash"),
        "removed": entry.get("removed") is True,
        "userOpHash": topics[1],
        # Strict address decode (non-zero padding rejected), same rule
        # as the SpendSettled user topic (D4 rule (c)).
        "sender": _decode_address(
            bytes.fromhex(topics[2][2:]),
            "PostOpRevertReason sender (topics[2])",
        ),
        "nonce": int.from_bytes(data[0:32], "big"),
        "error": error,
        "errorSelector": error_selector,
        "streamId": stream_id,
        "amount": amount,
        "reasonHex": "0x" + reason.hex(),
    }


def _log_provenance(entry) -> dict:
    """Provenance fields copied verbatim from a raw log entry (additive
    on every decoded record; Candidate B cursor pipeline dedupes and
    retracts on (blockHash, logIndex) and reports these on alerts).
    Missing fields stay None — never invented."""
    if not isinstance(entry, dict):
        return {"logIndex": None, "blockHash": None, "address": None,
                "removed": False}
    return {
        "logIndex": entry.get("logIndex"),
        "blockHash": entry.get("blockHash"),
        "address": entry.get("address"),
        "removed": entry.get("removed") is True,
    }


def _decode_dynamic_tail(data: bytes, offset_word: int, what: str) -> bytes:
    """Strict ABI dynamic bytes/string tail: data[offset_word*32] must
    hold the byte offset of (length word + padded payload), and the
    payload must exactly fill the rest of `data`."""
    head_end = (offset_word + 1) * 32
    if len(data) < head_end:
        raise MalformedResponse(
            f"{what}: data is {len(data)} bytes, want at least {head_end}")
    offset = int.from_bytes(data[offset_word * 32:head_end], "big")
    if offset != head_end:
        raise MalformedResponse(
            f"{what}: dynamic offset is {offset}, want {head_end}")
    if len(data) < head_end + 32:
        raise MalformedResponse(f"{what}: missing dynamic length word")
    length = int.from_bytes(data[head_end:head_end + 32], "big")
    padded = ((length + 31) // 32) * 32
    if len(data) != head_end + 32 + padded:
        raise MalformedResponse(
            f"{what}: data is {len(data)} bytes, want "
            f"{head_end + 32 + padded} for a {length}-byte payload")
    return data[head_end + 32:head_end + 32 + length]


def _decode_observable_event(entry, name: str) -> dict:
    """Strictly decode one observable (attention-only) log by spec.
    Same D4 rules as the other decoders: any shape violation raises
    MalformedResponse — never a silent mis-decode, never a crash."""
    sig, indexed, data_kind = OBSERVABLE_EVENT_SPECS[name]
    if not isinstance(entry, dict):
        raise MalformedResponse(f"{name} log entry is not an object: {entry!r}")
    topics = entry.get("topics")
    if not isinstance(topics, list) or not topics:
        raise MalformedResponse(
            f"{name} log topics is not a non-empty list: {topics!r}")
    if not all(isinstance(t, str) for t in topics):
        raise MalformedResponse(f"{name} log topics contain a non-string")
    if topics[0].lower() != OBSERVABLE_TOPICS[name]:
        raise MalformedResponse(
            f"not a {name}: topic0 {topics[0]!r} — no decoder for this "
            f"event; log ignored, never treated as SAFE")
    for _i, _t in enumerate(topics):
        if not _is_topic_word(_t):
            raise MalformedResponse(
                f"{name} log topic[{_i}] is not a well-formed 32-byte "
                f"0x word: {_t!r} — required indexed field malformed")
    want_topics = 1 + len(indexed)
    if len(topics) != want_topics:
        raise MalformedResponse(
            f"{name} has {len(topics)} topics, want {want_topics} "
            f"(topic0 + {[n for n, _ in indexed]})")
    data = _require_hex(entry.get("data"), f"{name} log data")
    out = {
        "event": name,
        "blockNumber": entry.get("blockNumber"),
        "txHash": entry.get("transactionHash"),
        **_log_provenance(entry),
    }
    for i, (field, kind) in enumerate(indexed):
        raw = bytes.fromhex(topics[1 + i][2:])
        out[field] = (_decode_address(raw, f"{name} {field} (topics[{1+i}])")
                      if kind == "address" else "0x" + raw.hex())
    if data_kind == "none":
        if len(data) != 0:
            raise MalformedResponse(
                f"{name} log data is {len(data)} bytes, expected 0")
    elif data_kind == "address":
        out["account"] = _decode_address(data, f"{name} account (data)")
    elif data_kind == "string":
        payload = _decode_dynamic_tail(data, 0, f"{name} reason")
        try:
            out["reason"] = payload.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise MalformedResponse(
                f"{name} reason is not valid UTF-8: {payload!r}") from exc
    elif data_kind == "bytes":
        payload = _decode_dynamic_tail(data, 0, f"{name} reason")
        out["reasonHex"] = "0x" + payload.hex()
    elif data_kind == "amount_bytes":
        if len(data) < 64:
            raise MalformedResponse(
                f"{name} log data is {len(data)} bytes, want at least 64 "
                f"(amount + offset)")
        out["amount"] = int.from_bytes(data[0:32], "big")
        payload = _decode_dynamic_tail(data, 1, f"{name} reason")
        out["reasonHex"] = "0x" + payload.hex()
    else:  # pragma: no cover - spec table is static
        raise MalformedResponse(f"{name}: unknown data kind {data_kind!r}")
    return out


# ---------------------------------------------------------------------------
# Detector
# ---------------------------------------------------------------------------
class GasPassDetector:
    def __init__(
        self,
        rpc_url: str,
        paymaster: str,
        chain_id: int = DEFAULT_CHAIN_ID,
        expected_policy_id: str | None = None,
        expected_entrypoint: str | None = None,
        expected_defender: str | None = None,
        max_block_age_seconds: int = DEFAULT_MAX_BLOCK_AGE_SECONDS,
        transport=None,
        now_fn=None,
        storm_alert: bool = True,
        storm_max_events: int = DEFAULT_STORM_MAX_EVENTS,
        uoe_monitor: bool = False,
        uoe_entrypoint: str | None = None,
        # C4 (8.5.60): pinned-stream-id correlation (#3) — config, never
        # hardcoded. None means "no correlation" (the pre-8.5.60 run).
        pinned_stream_id: str | None = None,
        # C4 (8.5.60): the two new watches (#5 cancel, #6 postOp-revert)
        # are SEPARATE, DEFAULT-OFF capabilities — the same posture as
        # the UOE monitor (F2 storm alerting, by contrast, is ON by
        # default since Candidate B). Enabling either is
        # a POLICY DECISION for the owner (the C4 restatement is not yet
        # owner-approved); when OFF, run() behaves exactly as the
        # pre-8.5.60 run and issues no extra RPC call for them.
        cancel_watch: bool = False,
        post_op_revert_watch: bool = False,
        # Candidate B: configurable eth_getLogs span cap. Default is
        # MAX_LOG_SPAN (999) — byte-identical chunking to before.
        # Providers with a tighter cap (e.g. Alchemy Free: 10 blocks
        # per query) need max_log_span=9. Span means toBlock-fromBlock.
        max_log_span: int = MAX_LOG_SPAN,
    ):
        self.rpc = RpcClient(rpc_url, transport=transport)
        self.paymaster = self._check_address(paymaster, "paymaster")
        # Bug-hunt 2026-12-16 10:30: chain_id=True used to pass as
        # chain 1 (bool is an int subclass) and a NaN/inf/<=0
        # max_block_age_seconds silently disabled the staleness and
        # future-timestamp checks (every comparison with NaN is
        # False). Bad config is a usage error at init, like the
        # storm/max_log_span validators below.
        if isinstance(chain_id, bool) or not isinstance(chain_id, int) \
                or chain_id <= 0:
            raise ValueError(
                f"chain_id must be a positive int, got {chain_id!r}")
        self.chain_id = chain_id
        if isinstance(max_block_age_seconds, bool) or not isinstance(
                max_block_age_seconds, (int, float)) \
                or not math.isfinite(max_block_age_seconds) \
                or max_block_age_seconds <= 0:
            raise ValueError(
                "max_block_age_seconds must be a finite number > 0, "
                f"got {max_block_age_seconds!r}")
        self.expected_policy_id = (
            self._check_bytes32(expected_policy_id, "expected policy id")
            if expected_policy_id
            else None
        )
        self.expected_entrypoint = (
            self._check_address(expected_entrypoint, "expected entrypoint")
            if expected_entrypoint
            else None
        )
        self.expected_defender = (
            self._check_address(expected_defender, "expected defender")
            if expected_defender
            else None
        )
        self.max_block_age_seconds = max_block_age_seconds
        self.now_fn = now_fn or time.time
        # F2: storm alerting is ON by default since Candidate B
        # (2026-12-11) — a fallback storm exits 4 unless the operator
        # explicitly opts out (--no-storm-alert / storm_alert=False),
        # which restores the pre-Candidate-B exit-0 behaviour. The
        # threshold is validated here so a bad config is a usage error
        # (exit 1 at init), never a silent misconfiguration at scan time.
        # Storm iff signals >= threshold, so the threshold must be >= 1:
        # 0 would declare a storm even with zero signals.
        if isinstance(storm_max_events, bool) or not isinstance(storm_max_events, int):
            raise ValueError(
                f"storm_max_events must be an int >= 1, got {storm_max_events!r}"
            )
        if storm_max_events < 1:
            raise ValueError(
                f"storm_max_events must be >= 1, got {storm_max_events}"
            )
        self.storm_alert = bool(storm_alert)
        self.storm_max_events = storm_max_events
        # Task D (8.5.29): the UOE monitor is a SEPARATE, DEFAULT-OFF
        # capability (8.5.28 S5 gap analysis section 3b). When OFF, run()
        # behaves exactly as the combined candidate (plus the D5-OBS-1
        # window fix). When ON, run() adds one UOE scan per 1,000-block
        # window; its findings are diagnostics only (see scan_uoe).
        # uoe_entrypoint pins the emitter; None means "use the identified
        # entryPoint from the paymaster" in run(), and the live
        # EntryPoint constant in a standalone scan_uoe call.
        self.uoe_monitor = bool(uoe_monitor)
        self.uoe_entrypoint = (
            self._check_address(uoe_entrypoint, "UOE entrypoint")
            if uoe_entrypoint
            else None
        )
        # C4 item #3 (8.5.60): the pinned stream id is operator config.
        # Validated here (bad config is a usage error, raised at init);
        # the RIG pin is REHEARSAL-ONLY and must never be hardcoded.
        self.pinned_stream_id = (
            self._check_bytes32(pinned_stream_id, "pinned stream id")
            if pinned_stream_id
            else None
        )
        # C4 items #5/#6 (8.5.60): default-OFF watches (see __init__).
        self.cancel_watch = bool(cancel_watch)
        self.post_op_revert_watch = bool(post_op_revert_watch)
        if isinstance(max_log_span, bool) or not isinstance(max_log_span, int):
            raise ValueError(
                f"max_log_span must be an int >= 0, got {max_log_span!r}")
        if max_log_span < 0:
            raise ValueError(
                f"max_log_span must be >= 0, got {max_log_span}")
        self.max_log_span = max_log_span

    # -- input validation (bad config is a usage error, raised at init) --
    @staticmethod
    def _check_address(value: str, what: str) -> str:
        if not isinstance(value, str) or not value.startswith("0x") or len(value) != 42:
            raise ValueError(f"{what}: not a 20-byte 0x address: {value!r}")
        if not _is_hex_digits(value[2:]):
            raise ValueError(f"{what}: invalid hex: {value!r}")
        return value.lower()

    @staticmethod
    def _check_bytes32(value: str, what: str) -> str:
        if not isinstance(value, str) or not value.startswith("0x") or len(value) != 66:
            raise ValueError(f"{what}: not a 32-byte 0x value: {value!r}")
        if not _is_hex_digits(value[2:]):
            raise ValueError(f"{what}: invalid hex: {value!r}")
        return value.lower()

    # -- low-level reads --
    def _eth_call(self, selector: str, block_tag: str) -> bytes:
        raw = self.rpc.call(
            "eth_call",
            [{"to": self.paymaster, "data": selector}, block_tag],
        )
        return _require_hex(raw, f"eth_call {selector} @ {block_tag}")

    def _eth_call_at(self, address: str, selector: str, block_tag: str) -> bytes:
        return self._eth_call_data(address, selector, block_tag)

    def _eth_call_data(self, address: str, data: str, block_tag: str) -> bytes:
        """eth_call with full calldata (C4 items #3/#7, 8.5.60): the
        selector alone cannot carry arguments (getSpendRate takes the
        window; streamOf takes policyId + user). `data` is the 0x-hex
        calldata. Returns the strict 0x-hex-checked raw bytes, exactly
        like _eth_call / _eth_call_at."""
        raw = self.rpc.call(
            "eth_call",
            [{"to": address, "data": data}, block_tag],
        )
        return _require_hex(raw, f"eth_call {data[:10]} @ {address} {block_tag}")

    def _get_code(self, address: str, block_tag: str = "latest") -> bytes:
        raw = self.rpc.call("eth_getCode", [address, block_tag])
        return _require_hex(raw, f"eth_getCode {address}")

    # -- (1) identification --
    def identify(self, block_tag: str) -> dict:
        code = self._get_code(self.paymaster, block_tag)
        if len(code) == 0:
            raise WrongAddress(
                f"no contract code at paymaster address {self.paymaster} "
                f"(wrong address, or not yet deployed) — refusing to classify"
            )
        ident = {
            "paymaster": self.paymaster,
            "boundPolicyId": _decode_bytes32(
                self._eth_call(SELECTORS["boundPolicyId"], block_tag), "boundPolicyId()"
            ),
            "paused": _decode_bool(self._eth_call(SELECTORS["paused"], block_tag), "paused()"),
            "entryPoint": _decode_address(
                self._eth_call(SELECTORS["entryPoint"], block_tag), "entryPoint()"
            ),
            "defender": _decode_address(
                self._eth_call(SELECTORS["defender"], block_tag), "defender()"
            ),
            "streamController": _decode_address(
                self._eth_call(SELECTORS["streamController"], block_tag), "streamController()"
            ),
            "registry": _decode_address(
                self._eth_call(SELECTORS["registry"], block_tag), "registry()"
            ),
        }
        if self.expected_policy_id and ident["boundPolicyId"] != self.expected_policy_id:
            raise WrongAddress(
                f"bound policy {ident['boundPolicyId']} != expected "
                f"{self.expected_policy_id} — wrong paymaster for this policy"
            )
        if self.expected_entrypoint and ident["entryPoint"] != self.expected_entrypoint:
            raise WrongAddress(
                f"entryPoint {ident['entryPoint']} != expected {self.expected_entrypoint}"
            )
        if self.expected_defender and ident["defender"] != self.expected_defender:
            raise WrongAddress(
                f"defender {ident['defender']} != expected {self.expected_defender}"
            )
        # The EntryPoint the paymaster points at must itself be a contract;
        # a paymaster bound to an EOA EntryPoint is misconfigured, not safe.
        ep_code = self._get_code(ident["entryPoint"], block_tag)
        if len(ep_code) == 0:
            raise WrongAddress(
                f"paymaster entryPoint {ident['entryPoint']} has no code — "
                f"misconfigured paymaster, refusing to classify"
            )
        if ident["defender"] != "0x" + "00" * 20:
            def_code = self._get_code(ident["defender"], block_tag)
            if len(def_code) == 0:
                raise WrongAddress(
                    f"paymaster defender {ident['defender']} has no code — "
                    f"misconfigured paymaster, refusing to classify"
                )
        # Registry must be a contract (adversarial Finding 8): a paymaster
        # bound to an EOA/zero registry is misconfigured, not safe.
        reg_code = self._get_code(ident["registry"], block_tag)
        if len(reg_code) == 0:
            raise WrongAddress(
                f"paymaster registry {ident['registry']} has no code — "
                f"misconfigured paymaster, refusing to classify"
            )
        # Stream controller likewise, when configured. address(0) is the
        # legitimate streams-OFF state (the live Atlantic deployment), so
        # only a non-zero controller is code-checked.
        if ident["streamController"] != "0x" + "00" * 20:
            sc_code = self._get_code(ident["streamController"], block_tag)
            if len(sc_code) == 0:
                raise WrongAddress(
                    f"paymaster streamController {ident['streamController']} "
                    f"has no code — misconfigured paymaster, refusing to classify"
                )
        return ident

    # -- (2) fresh reads: one pinned snapshot --
    def _snapshot(self, block_tag: str) -> dict:
        snap = {
            "expectedDeposit": _decode_int(
                self._eth_call(SELECTORS["expectedDeposit"], block_tag), "expectedDeposit()"
            ),
            "liveDeposit": _decode_uint(
                self._eth_call(SELECTORS["getDeposit"], block_tag), "getDeposit()"
            ),
            "shortObserved": _decode_int(
                self._eth_call(SELECTORS["shortObserved"], block_tag), "shortObserved()"
            ),
            "delta": _decode_uint(
                self._eth_call(SELECTORS["FUNDING_DELTA"], block_tag), "FUNDING_DELTA()"
            ),
            "haltBound": _decode_uint(
                self._eth_call(SELECTORS["FUNDING_HALT_BOUND"], block_tag),
                "FUNDING_HALT_BOUND()",
            ),
        }
        # Independent recomputation (item 3): SHORT_obs must equal E_p - D_live
        # exactly. The paymaster's shortObserved() is the validation quantity;
        # the recomputation is the cross-check. Any disagreement is evidence
        # the reads are inconsistent (mixed blocks, wrong contract, ledger
        # fault) — UNKNOWN, never a classification off one of the two.
        recomputed = snap["expectedDeposit"] - snap["liveDeposit"]
        snap["shortRecomputed"] = recomputed
        if recomputed != snap["shortObserved"]:
            raise InconsistentState(
                f"shortObserved()={snap['shortObserved']} != "
                f"expectedDeposit - getDeposit = {recomputed} "
                f"(E_p={snap['expectedDeposit']}, D_live={snap['liveDeposit']}). "
                f"Reads are inconsistent — refusing to classify."
            )
        return snap

    # -- (3) classification: exact mirror of _checkFundingLedger, prefund 0 --
    @staticmethod
    def classify(short_obs: int, delta: int, halt_bound: int) -> str:
        if short_obs < -delta:
            return "BRICKED_SURPLUS"
        if short_obs > halt_bound:
            return "HALTED_SHORTFALL"
        return "HEALTHY"

    # -- (4) recovery amount, two independent paths --
    @staticmethod
    def _recovery_path_a(s0: int, halt_bound: int, delta: int, mode: str) -> dict:
        """Path A: derive the top-up FROM the chosen landing (RecoveryPlan
        direction: planLowEnd / planMidWindow)."""
        if s0 <= halt_bound:
            raise DetectorError(f"not-halted: S0={s0} <= H_halt={halt_bound}")
        if mode == "low":
            landing = halt_bound - LOW_END_EPSILON_WEI
            top_up = s0 - landing
        elif mode == "mid":
            landing = (halt_bound - delta) // 2
            top_up = s0 - landing
        else:
            raise ValueError(f"unknown recovery mode: {mode!r}")
        return {"mode": mode, "topUp": top_up, "landing": landing}

    @staticmethod
    def _recovery_path_b(s0: int, halt_bound: int, delta: int, mode: str) -> dict:
        """Path B: INDEPENDENT computation. Derive the landing from the
        WINDOW first (not from path A's formula), then the top-up from the
        landing, then re-verify the window and the margin gate from scratch.
        Written as a window-membership check, not as a re-derivation of
        path A's arithmetic, so a bug in one path cannot hide in the other
        (the two share only the constants, which are read from chain for
        H/delta and fixed by RecoveryPlan for epsilon/margin)."""
        if s0 <= halt_bound:
            raise DetectorError(f"not-halted: S0={s0} <= H_halt={halt_bound}")
        window_low = s0 - halt_bound
        window_high = s0 + delta
        if mode == "low":
            # Landing = H - eps, but computed as (window width - eps) from
            # the LOW edge of the top-up window: T_low = window_low + eps,
            # landing = S0 - T_low. Same value, different route.
            top_up = window_low + LOW_END_EPSILON_WEI
            landing = s0 - top_up
        elif mode == "mid":
            # Landing = midpoint of the safe landing band [-delta, H]:
            # band centre = (H - delta)/2, computed from the band edges.
            landing = (halt_bound + (-delta)) // 2
            top_up = s0 - landing
        else:
            raise ValueError(f"unknown recovery mode: {mode!r}")
        # Independent re-verification of the candidate (does not trust the
        # derivation above): window membership + margin gate.
        if not (window_low <= top_up <= window_high):
            raise DetectorError(
                f"path B window check FAILED: topUp={top_up} outside "
                f"[{window_low}, {window_high}]"
            )
        if landing < -delta + RECOVERY_MARGIN_WEI or landing > halt_bound - RECOVERY_MARGIN_WEI:
            raise DetectorError(
                f"path B margin check FAILED: landing={landing} within "
                f"{RECOVERY_MARGIN_WEI} wei of a band edge"
            )
        return {"mode": mode, "topUp": top_up, "landing": landing}

    def recovery_plan(self, s0: int, halt_bound: int, delta: int) -> dict:
        """Both modes, both paths. The two paths must agree EXACTLY on
        (topUp, landing) for a mode; any disagreement -> UNVERIFIED and
        the amount is NOT reported as safe. Returns the plan dict plus a
        `verified` flag per mode."""
        plans = {}
        for mode in ("low", "mid"):
            try:
                a = self._recovery_path_a(s0, halt_bound, delta, mode)
                b = self._recovery_path_b(s0, halt_bound, delta, mode)
            except DetectorError as exc:
                plans[mode] = {"verified": False, "reason": str(exc)}
                continue
            if a["topUp"] != b["topUp"] or a["landing"] != b["landing"]:
                plans[mode] = {
                    "verified": False,
                    "reason": (
                        f"path disagreement: A topUp={a['topUp']} landing={a['landing']} "
                        f"vs B topUp={b['topUp']} landing={b['landing']} — "
                        f"amount NOT reported as safe"
                    ),
                }
                continue
            plans[mode] = {
                "verified": True,
                "topUp": a["topUp"],
                "landing": a["landing"],
                # Stacking headroom (D-F3/D-F4): extra direct deposit that
                # would brick from the post-top-up landing = landing + delta.
                "stackingHeadroom": a["landing"] + delta,
            }
        return plans

    def _defender_window(self, defender: str, block_tag: str) -> int | None:
        """spendRateWindow() from the defender, if readable. Any failure
        (revert, malformed, zero-address defender) -> None (unknown),
        which the caller treats as 'use the 120 s floor and flag it' —
        never as window = 0."""
        if defender == "0x" + "00" * 20:
            return None
        try:
            raw = self._eth_call_at(defender, SELECTORS["spendRateWindow"], block_tag)
            return _decode_uint(raw, "spendRateWindow()")
        except Exception:
            # F1 (8.5.26): ANY failure here — revert, malformed, or an
            # unexpected exception type from a hostile/buggy transport —
            # means the window is unknown, never window = 0. The caller
            # uses the 120 s floor and flags windowKnown=False.
            return None

    # -- Task D (8.5.29): paginated log fetching (D5-OBS-1 fix) --
    @staticmethod
    def _split_range(from_block: int, to_block: int,
                     max_log_span: int = MAX_LOG_SPAN) -> list:
        """Tile [from_block, to_block] into chunks with span <= MAX_LOG_SPAN.

        Chunks are contiguous and non-overlapping: chunk[i+1] starts
        exactly one block after chunk[i] ends, so the union covers the
        requested range with no gaps and no double-covered blocks. An
        inverted range (from_block > to_block) yields NO chunks here,
        but run() rejects inverted/negative ranges as UNKNOWN before
        any scan (bug-hunt 2026-12-16 10:30) — an unscanned window
        must never read HEALTHY. A single block yields one chunk;
        exactly 1,000 blocks
        yield one chunk (span 999); 1,001 blocks yield two."""
        if to_block < from_block:
            return []
        chunks = []
        cur = from_block
        while cur <= to_block:
            chunk_to = min(to_block, cur + max_log_span)
            chunks.append((cur, chunk_to))
            cur = chunk_to + 1
        return chunks

    def _fetch_logs_paginated(self, filter_fn, from_block: int, to_block: int) -> list:
        """Fetch eth_getLogs over [from_block, to_block] in capped chunks.

        filter_fn(chunk_from, chunk_to) builds the params list for ONE
        eth_getLogs call (the caller owns the address/topics filter).
        Returns the merged logs: deduplicated by on-chain identity
        (_log_identity) and sorted by (blockNumber, logIndex), so
        overlapping pages collapse to one copy each and out-of-order
        delivery still yields block order. A transport error, or a
        non-list response, in ANY chunk raises (fail-closed): a partial
        scan is a silent gap and is never reported as a complete scan.
        The caller (scan_events / scan_uoe) turns the raise into UNKNOWN
        via run()'s handlers — never HEALTHY, never a crash."""
        merged = []
        seen = set()
        serial = 0
        for chunk_from, chunk_to in self._split_range(
                from_block, to_block, self.max_log_span):
            logs = self.rpc.call("eth_getLogs", filter_fn(chunk_from, chunk_to))
            if not isinstance(logs, list):
                raise MalformedResponse(
                    f"eth_getLogs returned non-list: {logs!r}"
                )
            for entry in logs:
                # serial counts DELIVERIES, not distinct logs: entries
                # without on-chain identity get a unique serial each, so
                # they are never collapsed (pinned fail-loud rule — see
                # _log_identity). Entries WITH identity collapse across
                # chunks when re-delivered by overlapping pages.
                key = _log_identity(entry, serial)
                serial += 1
                if key in seen:
                    continue
                seen.add(key)
                merged.append(entry)
        merged.sort(key=_log_order)
        return merged

    # -- Task D (8.5.29): UserOperationEvent monitor (default OFF) --
    def scan_uoe(self, from_block: int, to_block: int, entrypoint: str | None = None) -> dict:
        """Fetch + strictly decode UserOperationEvent logs over one
        window (8.5.28 S5 gap analysis section 3b, as integrated here).

        Filter: address = the EntryPoint (the only emitter — NOT the
        paymaster), topics = [UOE_TOPIC]. The window is split by
        _fetch_logs_paginated (span <= 999 per request) and the merged
        logs are deduplicated and block-ordered like the fallback scan.
        Returns {"events": [...], "malformed": [...]}: a malformed
        entry is recorded per-entry and never kills the scan (mirrors
        scan_events, F1/D4). A non-list response or a transport error
        propagates to the caller, which must fail closed (UNKNOWN),
        never treat it as "0 events". No verdict is changed here and
        no storm signal is counted here — see run()."""
        ep = entrypoint or self.uoe_entrypoint or LIVE_ENTRYPOINT
        logs = self._fetch_logs_paginated(
            lambda cf, ct: [{
                "fromBlock": hex(cf),
                "toBlock": hex(ct),
                "address": ep,
                "topics": [UOE_TOPIC],
            }],
            from_block,
            to_block,
        )
        events, malformed = [], []
        for entry in logs:
            try:
                events.append(_decode_user_operation_event(entry))
            except MalformedResponse as exc:
                malformed.append({"entry": entry, "reason": str(exc)})
        return {"events": events, "malformed": malformed}

    # -- Candidate B: observable events at a non-paymaster emitter --
    def scan_observable(self, from_block: int, to_block: int,
                        emitter: str, names) -> dict:
        """Fetch + strictly decode observable logs at `emitter` for the
        given event names (defender/registry families). Returns
        {"events": [...], "malformed": [...], "removed": [...]}.
        Removed-flag logs are partitioned into "removed" (decoded,
        never counted as live events). Transport/non-list failures
        propagate — the caller fails closed, never "0 events"."""
        names = tuple(names)
        for n in names:
            if n not in OBSERVABLE_TOPICS:
                raise ValueError(f"unknown observable event {n!r}")
        logs = self._fetch_logs_paginated(
            lambda cf, ct: [{
                "fromBlock": hex(cf),
                "toBlock": hex(ct),
                "address": emitter,
                "topics": [[OBSERVABLE_TOPICS[n] for n in names]],
            }],
            from_block,
            to_block,
        )
        events, malformed, removed = [], [], []
        for entry in logs:
            try:
                if not isinstance(entry, dict):
                    raise MalformedResponse(
                        f"log entry is not an object: {entry!r}")
                topics = entry.get("topics")
                if (not isinstance(topics, list) or not topics
                        or not isinstance(topics[0], str)):
                    raise MalformedResponse(
                        f"log topics malformed: {topics!r}")
                name = OBSERVABLE_TOPIC_TO_NAME.get(topics[0].lower())
                if name is None or name not in names:
                    raise MalformedResponse(
                        f"unknown observable event signature (topic0): "
                        f"{topics[0]!r} — log ignored, never treated as SAFE")
                decoded = _decode_observable_event(entry, name)
                (removed if decoded["removed"] else events).append(decoded)
            except (KeyError, IndexError, MalformedResponse, TypeError,
                    AttributeError, ValueError) as exc:
                malformed.append({"entry": entry, "reason": str(exc)})
        return {"events": events, "malformed": malformed,
                "removed": removed}

    # -- C4 item #5 (8.5.60): StreamCancelled watch (S4F8), default OFF --
    def scan_cancellations(self, from_block: int, to_block: int,
                           controller: str) -> dict:
        """Fetch + strictly decode StreamCancelled logs over one window.

        Filter: address = the stream controller (the only emitter — NOT
        the paymaster), topics = [CANCEL_TOPIC]. The window is split by
        _fetch_logs_paginated (span <= 999 per request) and the merged
        logs are deduplicated and block-ordered like the fallback scan.
        Returns {"events": [...], "malformed": [...]}: a malformed
        entry is recorded per-entry and never kills the scan (mirrors
        scan_events / scan_uoe, F1/D4). A non-list response or a
        transport error propagates to the caller, which must fail closed
        (UNKNOWN), never treat it as "0 cancellations". No verdict is
        changed here and no storm signal is counted here — see run().
        """
        logs = self._fetch_logs_paginated(
            lambda cf, ct: [{
                "fromBlock": hex(cf),
                "toBlock": hex(ct),
                "address": controller,
                "topics": [CANCEL_TOPIC],
            }],
            from_block,
            to_block,
        )
        events, malformed = [], []
        for entry in logs:
            try:
                events.append(_decode_stream_cancelled(entry))
            except MalformedResponse as exc:
                malformed.append({"entry": entry, "reason": str(exc)})
        return {"events": events, "malformed": malformed}

    # -- C4 item #6 (8.5.60): postOp-revert watch (S4F1/S4F5), default OFF --
    def scan_post_op_reverts(self, from_block: int, to_block: int,
                             entrypoint: str) -> dict:
        """Fetch + strictly decode PostOpRevertReason logs over one window.

        Filter: address = the EntryPoint (the only emitter — NOT the
        paymaster), topics = [POST_OP_REVERT_TOPIC]. v0.7 carries NO
        paymaster topic, so the filter cannot restrict to our paymaster:
        attribution happens in run() by joining to UserOperationEvent
        on userOpHash (the UOE carries the paymaster). The window is
        split by _fetch_logs_paginated and the merged logs are
        deduplicated and block-ordered like the fallback scan. Returns
        {"events": [...], "malformed": [...]}. A non-list response or
        a transport error propagates to the caller, which must fail
        closed (UNKNOWN), never treat it as "0 reverts". No verdict is
        changed here and no storm signal is counted here — see run().
        LIVE DECODING STAYS INCONCLUSIVE until actual live
        PostOpRevertReason logs are observed.
        """
        logs = self._fetch_logs_paginated(
            lambda cf, ct: [{
                "fromBlock": hex(cf),
                "toBlock": hex(ct),
                "address": entrypoint,
                "topics": [POST_OP_REVERT_TOPIC],
            }],
            from_block,
            to_block,
        )
        events, malformed = [], []
        for entry in logs:
            try:
                events.append(_decode_post_op_revert(entry))
            except MalformedResponse as exc:
                malformed.append({"entry": entry, "reason": str(exc)})
        return {"events": events, "malformed": malformed}

    # -- C4 item #3 (8.5.60): resolve a settle to its stream id --
    def _resolve_settle_stream(self, record: dict, block_tag: str):
        """Resolve one base-only SpendSettled record to its stream id via
        the paymaster's streamOf(policyId, user) view at the pinned block.

        Returns (stream_id, resolution) with resolution in
        {"resolved", "unlinked", "unknown"}:
          resolved   — streamOf returned a non-zero stream id.
          unlinked   — streamOf returned bytes32(0): the (policyId,
                       user) pair has no stream linked at the pinned
                       block (never linked, or unlinked after
                       settlement — cancelling does NOT unlink, but
                       clearStream does, so a 0 is NOT proof of "no
                       stream at settle time").
          unknown    — the read reverted / was malformed / raised:
                       the stream id cannot be determined from here.
        Best-effort correlation only, never a verdict input: never
        raises. A caller that needs the stream id treats "unlinked"
        and "unknown" as "cannot correlate", never as a match.
        """
        try:
            # SELECTORS["streamOf"] already carries the "0x" prefix —
            # do NOT prepend another one.
            data = (
                SELECTORS["streamOf"]
                + record["policyId"][2:].lower()
                + "00" * 12 + record["user"][2:].lower()
            )
            raw = self._eth_call_data(self.paymaster, data, block_tag)
            sid = _decode_bytes32(raw, "streamOf(policyId, user)")
        except Exception:
            return None, "unknown"
        if sid == "0x" + "00" * 32:
            return None, "unlinked"
        return sid, "resolved"

    # -- C4 item #7 (8.5.60): spend-rate / evaluateAndTrip watch --
    def spend_rate_watch(self, defender: str, block_tag: str) -> dict:
        """Mirror evaluateAndTrip() with view reads only (read-only:
        the detector NEVER calls evaluateAndTrip itself).

        Reads spendRateThreshold, spendRateWindow,
        isCircuitBreakerTripped and getSpendRate(window) from the
        defender at the pinned block and reports whether
        getSpendRate(window) > spendRateThreshold — i.e. whether a
        permissionless evaluateAndTrip() call WOULD trip the breaker
        right now. Only meaningful when a threshold is configured
        (threshold != 0 and window != 0); evaluateAndTrip is a no-op
        otherwise, so the watch reports configured=False.
          configured=False — no defender (zero address), or the
            threshold/window reads reverted (the defender does not
            expose the config, or the reads failed): the watch is not
            applicable. Never fatal, never attention.
          configured=True + rateKnown — the trip condition is checked:
            wouldTrip + breakerTripped reported.
          configured=True + rateKnown=False — a threshold IS configured
            but the rate itself is unreadable: the trip condition
            cannot be checked (attention in run(), verdict unchanged).
        Never raises: every read failure is reported in the dict.
        """
        if defender == "0x" + "00" * 20:
            return {
                "configured": False,
                "reason": "no defender configured (zero address) — "
                          "no spend-rate threshold to watch",
            }
        try:
            threshold = _decode_uint(
                self._eth_call_at(defender, SELECTORS["spendRateThreshold"], block_tag),
                "spendRateThreshold()",
            )
            window = _decode_uint(
                self._eth_call_at(defender, SELECTORS["spendRateWindow"], block_tag),
                "spendRateWindow()",
            )
        except Exception as exc:
            return {
                "configured": False,
                "reason": (
                    "defender spend-rate config unreadable "
                    f"({exc}) — the defender does not expose "
                    "spendRateThreshold/spendRateWindow, or the reads "
                    "reverted; watch not applicable"
                ),
            }
        if threshold == 0 or window == 0:
            return {
                "configured": False,
                "threshold": threshold,
                "window": window,
                "reason": (
                    "defender spend-rate threshold not configured "
                    f"(threshold={threshold}, window={window}) — "
                    "evaluateAndTrip is a no-op"
                ),
            }
        try:
            breaker = _decode_bool(
                self._eth_call_at(
                    defender, SELECTORS["isCircuitBreakerTripped"], block_tag
                ),
                "isCircuitBreakerTripped()",
            )
            # SELECTORS entries already carry the "0x" prefix — do NOT
            # prepend another one (a "0x0x..." calldata breaks the
            # selector match and the call reverts).
            data = SELECTORS["getSpendRate"] + window.to_bytes(32, "big").hex()
            rate = _decode_uint(
                self._eth_call_data(defender, data, block_tag),
                "getSpendRate(window)",
            )
        except Exception as exc:
            return {
                "configured": True,
                "rateKnown": False,
                "threshold": threshold,
                "window": window,
                "reason": (
                    "spend rate unreadable although a threshold is "
                    f"configured ({exc}) — the trip condition cannot "
                    "be checked"
                ),
            }
        return {
            "configured": True,
            "rateKnown": True,
            "threshold": threshold,
            "window": window,
            "spendRateWeiPerSecond": rate,
            "wouldTrip": rate > threshold,
            "breakerTripped": breaker,
        }

    @staticmethod
    def accounting_breakdown(settled_cost: int, uoe_actual_gas_cost: int) -> dict:
        """S4-OBS-1 reporting (8.5.32): split a matched settle into realised
        charge vs unspent postOp reserve.

        Definitions (S4-OBS-1 investigation, 8.5.28 S6 — measured, live
        EntryPoint v0.7.0 + real paymaster):
          realised       = UOE.actualGasCost (what the EntryPoint charged:
                           actual postOp gas + 17,944 tail + 10% penalty).
          settledCost    = SpendSettled.actualGasCost (pre-postOp) +
                           SpendSettled.postOpGasReserveCost (650,000-gas
                           reserve priced at its limit).
          unspentReserve = settledCost - realised (the reserve priced at
                           its limit minus the realised postOp share).
        Accounting identity (verified per matched pair):
          realised + unspentReserve == settledCost.
        The identity is definitional — the value of reporting it is the
        measured decomposition: unspentReserve must be >= 0 and equal to
        the published S4-OBS-1 excess for the scenario (282,725 gas V2,
        308,606 honest cold, 430,088 warm sequential, 280,678 opReverted,
        293,479 burning-defender, all at 1 gwei). A NEGATIVE unspentReserve
        (settledCost < realised) would contradict the reserve-priced-at-
        limit design and is flagged, never silently absorbed. Diagnostic
        only: never a verdict, never a storm signal, never an alarm.
        """
        unspent_reserve = settled_cost - uoe_actual_gas_cost
        return {
            "realised": uoe_actual_gas_cost,
            "unspentReserve": unspent_reserve,
            "settledCost": settled_cost,
            "identityHolds": (
                uoe_actual_gas_cost + unspent_reserve == settled_cost
            ),
            "negativeReserve": unspent_reserve < 0,
        }

    @staticmethod
    def reconcile_uoe(uoe_events, spend_settled_events) -> list:
        """Join decoded UOEs to decoded SpendSettleds on userOpHash
        (case-insensitive) and emit DIAGNOSTICS only (8.5.28 S5 §3e).

        A matched pair yields a SETTLED_UOE_DIVERGENCE diagnostic:
        settledCost = SpendSettled.actualGasCost +
        SpendSettled.postOpGasReserveCost (8.5.27 §7 identity), delta =
        settledCost - UOE.actualGasCost. Exact equality is NOT expected
        — the settled cost is defined as the UOE charge PLUS the postOp
        reserve, so a zero delta would be the surprising case. The
        diagnostic reports the delta and its decomposition; it does not
        judge it. Its cause and magnitude are S4-OBS-1 (ledger-side
        review), not this module. An unmatched UOE (no SpendSettled
        with its userOpHash in the same window) or an unmatched
        SpendSettled is a window-edge diagnostic, never an alarm:
        the matching log may sit in the next window, or the op may be
        a non-paymaster op. NOTHING returned here changes any verdict,
        feeds the F2 storm count, or presents a delta as a defect.

        S4-OBS-1 reporting (8.5.32): each matched diagnostic now also
        carries the accounting decomposition from accounting_breakdown —
        realised (the UOE charge), unspentReserve (settledCost minus
        realised), and identityHolds (realised + unspentReserve ==
        settledCost, expected True on every matched pair)."""
        settled_by_hash = {}
        for settled in spend_settled_events:
            key = settled.get("userOpHash")
            if isinstance(key, str):
                settled_by_hash.setdefault(key.lower(), settled)
        diagnostics = []
        matched_hashes = set()
        for uoe in uoe_events:
            key = uoe.get("userOpHash")
            settled = settled_by_hash.get(key.lower()) if isinstance(key, str) else None
            if settled is None:
                diagnostics.append({
                    "type": "UOE_WITHOUT_SETTLED",
                    "severity": "diagnostic",
                    "userOpHash": key,
                    "sender": uoe.get("sender"),
                    "paymaster": uoe.get("paymaster"),
                    "uoeActualGasCost": uoe.get("actualGasCost"),
                    "note": ("No SpendSettled with this userOpHash in the "
                             "same window — window-edge artifact, or a "
                             "non-paymaster op. Diagnostic only, never a "
                             "verdict and never an alarm."),
                })
                continue
            matched_hashes.add(key.lower())
            settled_cost = (settled.get("actualGasCost", 0)
                            + settled.get("postOpGasReserveCost", 0))
            # S4-OBS-1 reporting (8.5.32): realised + unspentReserve
            # decomposition of the same settledCost, with the accounting
            # identity checked per pair. deltaSettledMinusUoe is kept
            # verbatim for backward compatibility (it equals
            # unspentReserve by definition).
            accounting = GasPassDetector.accounting_breakdown(
                settled_cost, uoe.get("actualGasCost", 0)
            )
            diagnostics.append({
                "type": "SETTLED_UOE_DIVERGENCE",
                "severity": "diagnostic",
                "userOpHash": key,
                "sender": uoe.get("sender"),
                "paymaster": uoe.get("paymaster"),
                "uoeActualGasCost": uoe.get("actualGasCost"),
                "uoeActualGasUsed": uoe.get("actualGasUsed"),
                "uoeSuccess": uoe.get("success"),
                "spendSettledActualGasCost": settled.get("actualGasCost"),
                "spendSettledPostOpGasReserveCost": settled.get("postOpGasReserveCost"),
                "spendSettledBasePortion": settled.get("basePortion"),
                "spendSettledStreamPortion": settled.get("streamPortion"),
                "settledCost": settled_cost,
                "deltaSettledMinusUoe": settled_cost - uoe.get("actualGasCost", 0),
                "realised": accounting["realised"],
                "unspentReserve": accounting["unspentReserve"],
                "accountingIdentityHolds": accounting["identityHolds"],
                "negativeReserve": accounting["negativeReserve"],
                "basePortionMatchesCostPlusReserve": (
                    settled.get("basePortion") == settled_cost),
                "note": ("Diagnostic only. The delta is expected to be "
                         "non-zero (reserve). S4-OBS-1 reporting (8.5.32): "
                         "realised + unspentReserve == settledCost, "
                         "checked per pair in accountingIdentityHolds; "
                         "the cause/magnitude interpretation is the "
                         "Sergeant 6 ledger investigation, this module "
                         "reports the decomposition."),
            })
        for key, settled in settled_by_hash.items():
            if key not in matched_hashes:
                diagnostics.append({
                    "type": "SETTLED_WITHOUT_UOE",
                    "severity": "diagnostic",
                    "userOpHash": settled.get("userOpHash"),
                    "note": ("No UserOperationEvent with this userOpHash "
                             "in the same window — window-edge artifact "
                             "(the UOE may sit in the next window). "
                             "Diagnostic only, never a verdict."),
                })
        return diagnostics

    # -- (5) event scan --
    def scan_events(self, from_block: int, to_block: int) -> dict:
        """eth_getLogs over [from_block, to_block] for the six watched
        topics (C4 item #1, 8.5.60: the three shipped fallback topics
        PLUS the two D2 fallback topics). Returns decoded events. D4
        (8.5.28) fail-closed: a malformed log entry (wrong data length,
        unknown topic, missing or malformed indexed field, non-hex data,
        decoder exception) is recorded as a malformed entry with an
        explicit diagnostic naming what was malformed, is never decoded
        into a value, never counted as a storm signal, and — via run() —
        demotes an otherwise-HEALTHY run to UNKNOWN (exit 3). It is
        never dropped and never treated as SAFE."""
        # Task D (8.5.29): the scan is paginated by _fetch_logs_paginated
        # (D5-OBS-1 fix): every eth_getLogs request spans <= 999 blocks,
        # the range is tiled with no gaps, re-delivered logs are
        # deduplicated, and pages are merged in block order. A transport
        # error or a non-list response in ANY chunk raises (fail-closed),
        # exactly as the old single-request scan raised.
        logs = self._fetch_logs_paginated(
            lambda cf, ct: [{
                "fromBlock": hex(cf),
                "toBlock": hex(ct),
                "address": self.paymaster,
                "topics": [[EVENT_TOPICS[name] for name in FALLBACK_EVENT_NAMES
                            + ("SpendSettled",)]
                           + [OBSERVABLE_TOPICS[name]
                              for name in PAYMASTER_OBSERVABLE_NAMES]],
            }],
            from_block,
            to_block,
        )
        found = {name: [] for name in EVENT_TOPICS}
        for _n in PAYMASTER_OBSERVABLE_NAMES:
            found[_n] = []
        malformed = []
        removed = []
        for entry in logs:
            try:
                # F1 (8.5.26): a log entry is untrusted RPC data. It may be
                # null, an int, a string, a list — anything. Validate the
                # shape BEFORE subscripting it; anything unexpected is a
                # malformed entry, recorded and never dropped, never a crash.
                if not isinstance(entry, dict):
                    raise MalformedResponse(
                        f"log entry is not an object: {entry!r}"
                    )
                topics = entry["topics"]
                if not isinstance(topics, list) or not topics:
                    raise MalformedResponse(
                        f"log topics is not a non-empty list: {topics!r}"
                    )
                if not all(isinstance(t, str) for t in topics):
                    raise MalformedResponse(
                        f"log topics contain a non-string: {topics!r}"
                    )
                # D4 rule (c): every indexed field must be a well-formed
                # 32-byte 0x word. A short / non-hex / wrong-length topic
                # is a missing or malformed required indexed field —
                # never decoded as garbage (closes the S4-F2 known gap).
                for _i, _t in enumerate(topics):
                    if not _is_topic_word(_t):
                        raise MalformedResponse(
                            f"log topic[{_i}] is not a well-formed 32-byte "
                            f"0x word: {_t!r} — required indexed field "
                            f"malformed or missing"
                        )
                data = _require_hex(entry["data"], "log data")
                topic0 = topics[0].lower()
                # D4 rule (b): unknown event signature -> explicit
                # diagnostic, ignored, never SAFE. (Before D4 this raised
                # StopIteration, whose reason string is empty.)
                if topic0 in OBSERVABLE_TOPIC_TO_NAME:
                    obs_name = OBSERVABLE_TOPIC_TO_NAME[topic0]
                    if obs_name not in PAYMASTER_OBSERVABLE_NAMES:
                        raise MalformedResponse(
                            f"observable event {obs_name} from the "
                            f"paymaster filter — wrong emitter family; "
                            f"log ignored, never treated as SAFE")
                    decoded_obs = _decode_observable_event(entry, obs_name)
                    if decoded_obs["removed"]:
                        removed.append(decoded_obs)
                    else:
                        found[obs_name].append(decoded_obs)
                    continue
                if topic0 not in TOPIC_TO_NAME:
                    raise MalformedResponse(
                        f"unknown event signature (topic0): {topics[0]!r} — "
                        f"no decoder for this event; log ignored, never "
                        f"treated as SAFE"
                    )
                name = TOPIC_TO_NAME[topic0]
                if name == "SpendSettled":
                    if len(topics) != 4:
                        if len(topics) < 4:
                            missing = ", ".join(
                                f"topics[{i}] ({label})"
                                for i, label in (
                                    (1, "policyId"), (2, "user"),
                                    (3, "userOpHash"),
                                )
                                if i >= len(topics)
                            )
                            raise MalformedResponse(
                                f"SpendSettled log is missing required "
                                f"indexed field(s): {missing} "
                                f"(got {len(topics)} topic(s))"
                            )
                        raise MalformedResponse(
                            f"SpendSettled log has {len(topics)} topics, "
                            f"expected 4 (topic0 + policyId + user + "
                            f"userOpHash)"
                        )
                    if len(data) != 32 * SPEND_SETTLED_DATA_WORDS:
                        raise MalformedResponse(
                            f"SpendSettled log data is {len(data)} bytes, "
                            f"expected {32 * SPEND_SETTLED_DATA_WORDS} "
                            f"(5 words: mode, actualGasCost, streamPortion, "
                            f"basePortion, postOpGasReserveCost)"
                        )
                    words = [
                        int.from_bytes(data[i * 32:(i + 1) * 32], "big")
                        for i in range(SPEND_SETTLED_DATA_WORDS)
                    ]
                    decoded = {
                        "blockNumber": entry.get("blockNumber"),
                        "txHash": entry.get("transactionHash"),
                        **_log_provenance(entry),
                        "policyId": topics[1],
                        # D4 rule (c): the user topic is an address word —
                        # decode it strictly (non-zero padding rejected)
                        # instead of slicing the last 40 chars, which
                        # turned a short topic into the garbage "0x0x34".
                        "user": _decode_address(
                            bytes.fromhex(topics[2][2:]),
                            "SpendSettled user (topics[2])",
                        ),
                        "userOpHash": topics[3],
                        "mode": words[0],
                        "actualGasCost": words[1],
                        "streamPortion": words[2],
                        "basePortion": words[3],
                        "postOpGasReserveCost": words[4],
                        "streamPortionZero": words[SPEND_SETTLED_STREAM_PORTION_WORD] == 0,
                    }
                else:
                    if len(topics) != 2:
                        if len(topics) < 2:
                            raise MalformedResponse(
                                f"{name} log is missing required indexed "
                                f"field topics[1] (streamId) "
                                f"(got {len(topics)} topic(s))"
                            )
                        raise MalformedResponse(
                            f"{name} log has {len(topics)} topics, expected "
                            f"2 (topic0 + streamId)"
                        )
                    if len(data) != 32:
                        raise MalformedResponse(
                            f"{name} log data is {len(data)} bytes, "
                            f"expected 32 (uint256 amount)"
                        )
                    decoded = {
                        "blockNumber": entry.get("blockNumber"),
                        "txHash": entry.get("transactionHash"),
                        **_log_provenance(entry),
                        "streamId": topics[1],
                        "amount": int.from_bytes(data, "big"),
                    }
                if decoded.get("removed"):
                    removed.append({**decoded, "event": name})
                else:
                    found[name].append(decoded)
            except (KeyError, IndexError, StopIteration, MalformedResponse,
                    TypeError, AttributeError, ValueError) as exc:
                # F1 (8.5.26) + D4 (8.5.28) rule (d): TypeError /
                # AttributeError / ValueError are the crash classes a
                # malformed entry produces (int entry, null topics, int
                # topic, int data, ...). They are caught here per-entry
                # so ONE bad log can never kill the scan — and, per D4,
                # a decoder exception NEVER becomes a decoded value: it
                # is recorded as malformed and the run is demoted to
                # UNKNOWN in run() (never SAFE).
                malformed.append({"entry": entry, "reason": str(exc)})
        return {"events": found, "malformed": malformed,
                "removed": removed}

    # -- full run --
    def run(self, from_block: int | None = None, to_block: int | None = None) -> dict:
        report: dict = {
            "paymaster": self.paymaster,
            "verdict": "UNKNOWN",
            "reasons": [],
            "attention": False,
            # F2 (8.5.26): the storm object is ALWAYS present so --json
            # consumers can read it unconditionally. Before the scan runs
            # (or if the run fails before the scan) count/window are None
            # and detected is False. "enabled" records whether alerting
            # was on; with alerting OFF the exit code never changes.
            "storm": {
                "enabled": self.storm_alert,
                "threshold": self.storm_max_events,
                "window": None,
                "count": None,
                "breakdown": None,
                "detected": False,
                "alert": None,
            },
            # Task D (8.5.29): the UOE object is likewise ALWAYS present.
            # "enabled" records whether the separate default-OFF monitor
            # ran; with it OFF the run is exactly the combined-candidate
            # run (plus the D5-OBS-1 window fix) and no extra RPC call
            # is issued. With it ON, count/malformedLogs/diagnostics
            # are filled in below; UOE findings are diagnostics only
            # (never a verdict change, never a storm signal).
            "uoeScan": {
                "enabled": self.uoe_monitor,
                "entrypoint": None,
                "window": None,
                "count": None,
                "malformedLogs": [],
                "diagnostics": [],
            },
            # C4 (8.5.60): the new monitor objects are likewise ALWAYS
            # present so --json consumers can read them unconditionally.
            # "pinnedStream" is filled in after the event scan (it
            # needs the scan results); "streamCancellations" and
            # "postOpReverts" are filled in only when their default-OFF
            # watches run; "spendRateWatch" is filled in on every run
            # (view reads only, exception-tolerant).
            "pinnedStream": {
                "configured": self.pinned_stream_id is not None,
                "streamId": self.pinned_stream_id,
                "matchedFallbackEvents": [],
                "otherStreamFallbackEvents": [],
                "matchedBaseOnlySettlements": [],
                "otherStreamBaseOnlySettlements": [],
                "unresolvedBaseOnlySettlements": [],
                "matchedCount": 0,
                "otherCount": 0,
            },
            "streamCancellations": {
                "enabled": self.cancel_watch,
                "scanned": False,
                "controller": None,
                "window": None,
                "count": None,
                "cancellations": [],
                "malformedLogs": [],
            },
            "postOpReverts": {
                "enabled": self.post_op_revert_watch,
                "scanned": False,
                "entrypoint": None,
                "window": None,
                "count": None,
                "streamDebitFailed": [],
                "streamNotFound": [],
                "other": [],
                "otherPaymaster": [],
                "unattributed": [],
                "malformedLogs": [],
                "uoeMalformedLogs": [],
            },
            "spendRateWatch": {
                "configured": None,
            },
        }
        try:
            # F1 (8.5.26): block bounds are caller-supplied; a wrong type
            # (e.g. a string) would make hex() raise TypeError below.
            # Validate up front so the failure is a clean UNKNOWN.
            for label, value in (("from_block", from_block), ("to_block", to_block)):
                if value is not None and (
                    isinstance(value, bool) or not isinstance(value, int)
                ):
                    raise MalformedResponse(
                        f"{label} must be an int block number, got {value!r}"
                    )
                if value is not None and value < 0:
                    raise MalformedResponse(
                        f"{label} must be >= 0, got {value}"
                    )
            # Bug-hunt 2026-12-16 10:30: an inverted range used to
            # tile to zero chunks, scan nothing, and still report
            # HEALTHY on the empty window. Fail closed to UNKNOWN:
            # a window that was never scanned proves nothing.
            if from_block is not None and to_block is not None \
                    and from_block > to_block:
                raise MalformedResponse(
                    f"inverted scan range: from_block {from_block} > "
                    f"to_block {to_block} — refusing to report on an "
                    f"unscanned window"
                )
            chain = self.rpc.call("eth_chainId", [])
            chain_id = _parse_block_number(chain, "eth_chainId")
            if chain_id != self.chain_id:
                raise ChainMismatch(
                    f"chain id {chain_id} != expected {self.chain_id} "
                    f"(wrong network — refusing to classify)"
                )
            report["chainId"] = chain_id

            # Pinned snapshot: read the block first, then pin every call
            # to that block so the reads are mutually consistent.
            b0 = _parse_block_number(self.rpc.call("eth_blockNumber", []), "eth_blockNumber")
            block0 = self.rpc.call("eth_getBlockByNumber", [hex(b0), False])
            if not isinstance(block0, dict) or "timestamp" not in block0:
                raise MalformedResponse(f"eth_getBlockByNumber({b0}) malformed: {block0!r}")
            ts0 = _parse_block_number(block0["timestamp"], "block timestamp")
            report["pinnedBlock"] = b0
            report["pinnedBlockTimestamp"] = ts0
            age = self.now_fn() - ts0
            report["pinnedBlockAgeSeconds"] = age
            if age > self.max_block_age_seconds:
                raise StaleState(
                    f"pinned block {b0} is {age:.0f}s old (max "
                    f"{self.max_block_age_seconds}s) — RPC is behind, reads are stale"
                )
            # Adversarial Finding 9: a far-future block timestamp has
            # negative age and passed the check above. Beyond the same
            # tolerance used for staleness (clock-skew allowance), a
            # future timestamp means the RPC/clock cannot be trusted.
            if age < -self.max_block_age_seconds:
                raise StaleState(
                    f"pinned block {b0} timestamp is {-age:.0f}s in the "
                    f"future (tolerance {self.max_block_age_seconds}s) — "
                    f"RPC or local clock is wrong, reads are not trusted"
                )
            tag0 = hex(b0)

            ident = self.identify(tag0)
            report["identity"] = ident
            snap0 = self._snapshot(tag0)
            report["snapshotPinned"] = snap0
            status0 = self.classify(snap0["shortObserved"], snap0["delta"], snap0["haltBound"])
            report["statusPinned"] = status0

            # Second snapshot at latest: classification must agree, and a
            # recovery plan is only computed from a STABLE S0.
            b1 = _parse_block_number(self.rpc.call("eth_blockNumber", []), "eth_blockNumber")
            snap1 = self._snapshot("latest")
            report["snapshotLatest"] = snap1
            report["latestBlock"] = b1
            status1 = self.classify(snap1["shortObserved"], snap1["delta"], snap1["haltBound"])
            report["statusLatest"] = status1
            moved = snap1 != snap0
            report["stateMovedBetweenReads"] = moved
            if moved:
                report["reasons"].append(
                    "state changed between the pinned snapshot and the latest "
                    "re-read (values differ — see snapshotPinned vs snapshotLatest)"
                )
            if status1 != status0:
                raise StaleState(
                    f"classification CHANGED between reads: {status0} @ block {b0} "
                    f"-> {status1} @ latest (block {b1}). State moved under the "
                    f"detector — refusing to report either classification."
                )
            if moved and status0 == "HALTED_SHORTFALL":
                # S0 moved: a recovery amount computed from either snapshot
                # is not verified. Report the halt, but NO amount as safe.
                report["verdict"] = "STALE_OR_CHANGED"
                report["status"] = status0
                report["reasons"].append(
                    "HALTED but S0 moved between reads — recovery amount "
                    "UNVERIFIED (re-read required); no top-up amount is reported"
                )
                report["recovery"] = {"verified": False,
                                      "reason": "S0 moved between reads"}
            else:
                report["status"] = status0
                report["verdict"] = status0 if status0 != "HEALTHY" else "HEALTHY"
                if status0 == "HALTED_SHORTFALL":
                    s0 = snap1["shortObserved"]
                    plans = self.recovery_plan(s0, snap1["haltBound"], snap1["delta"])
                    window = self._defender_window(ident["defender"], "latest")
                    wait = SAFE_WAIT_SECONDS if window is None else max(SAFE_WAIT_SECONDS, window)
                    report["recovery"] = {
                        "plans": plans,
                        "waitSeconds": wait,
                        "defenderWindowSeconds": window,
                        "windowKnown": window is not None,
                        "steps": [
                            "1. top-up ONLY the verified amount via depositTo "
                            "on the EntryPoint (never fundPolicy — it cannot close the gap)",
                            "2. re-derive the defender (cap, threshold) from the "
                            "POST-top-up live deposit, BEFORE rebaseline",
                            "3. rebaselineDeposit() while paused; assert SHORT_obs == 0",
                            "Use scripts/RecoverFromHalt.s.sol (8.5.23 S2F1) — "
                            "do NOT perform these steps by hand. THIS DETECTOR "
                            "NEVER EXECUTES THEM.",
                        ],
                    }
                    if not all(p.get("verified") for p in plans.values()):
                        report["verdict"] = "UNKNOWN"
                        report["reasons"].append(
                            "recovery amount could NOT be verified by both "
                            "independent paths — no amount is reported as safe"
                        )
                elif status0 == "BRICKED_SURPLUS":
                    report["recovery"] = {
                        "verified": False,
                        "reason": "F-S1-1 brick is PERMANENT for this unit: "
                        "no top-up can adopt a surplus above delta. "
                        "Redeploy path only (docs/F_S1_1_REDEPLOY_RECOVERY.md). "
                        "Do NOT attempt rebaselineDeposit().",
                    }

            # Event scan (best-effort window, but a failure here fails the
            # run — a silent scan gap is a fail-OPEN hole).
            # Task D (8.5.29) D5-OBS-1 fix: the default window is
            # DEFAULT_SCAN_BLOCKS blocks inclusive (span 999), never the
            # old 1,001-block window the RPC rejects. An explicit wider
            # range is paginated by scan_events, never sent as one
            # oversized request.
            end = b1 if to_block is None else to_block
            start = max(0, end - (DEFAULT_SCAN_BLOCKS - 1)) if from_block is None else from_block
            # Bug-hunt round 2 2026-12-16: an explicit to_block beyond
            # the latest head claims a window that includes blocks
            # that do not exist yet. Some RPCs error (fail-closed),
            # others silently return logs up to head, so the report
            # would claim [start, end] was scanned when the tail
            # never was. Same fail-closed rule as the inverted range.
            if end > b1:
                raise MalformedResponse(
                    f"scan end {end} is beyond latest block {b1} — "
                    f"refusing to report on a window that includes "
                    f"unmined blocks"
                )
            if start > end:
                raise MalformedResponse(
                    f"inverted scan range: start {start} > end {end} "
                    f"— refusing to report on an unscanned window"
                )
            scan = self.scan_events(start, end)
            # S3F2 keying (8.5.32): every base-only SpendSettled
            # (streamPortion == 0) is a NAMED episode record, not just a
            # storm-count increment. A lone base-only SpendSettled — zero
            # named fallback events in the same window — is the exact
            # signature of the S2P4 zero-accrued revoke (and the
            # zero-accrued cancel twin): spendFromStream is never called,
            # no fallback event fires, and the SpendSettled itself is the
            # ONLY on-chain observable. Before 8.5.32 that episode was
            # visible only as an aggregate count (spendSettledZeroStream)
            # and a generic reason line; now it carries its userOpHash,
            # block, settledCost and portions, and a dedicated reason.
            # F6 (Candidate B): foreign-policy SpendSettleds are
            # reported separately and never count as this unit's
            # attention/storm/base-only signals. Fallback events carry
            # no policyId (streamId only) and are paymaster-emitted, so
            # they cannot be policy-filtered and stay counted. A zero
            # boundPolicyId (unbound) disables filtering — events on an
            # unbound paymaster are themselves anomalous.
            bound_policy = (ident.get("boundPolicyId") or "").lower()
            def _is_bound_policy(rec):
                if not bound_policy or bound_policy == "0x" + "00" * 32:
                    return True
                return (rec.get("policyId") or "").lower() == bound_policy
            bound_settled = [e for e in scan["events"]["SpendSettled"]
                             if _is_bound_policy(e)]
            foreign_settled = [e for e in scan["events"]["SpendSettled"]
                               if not _is_bound_policy(e)]
            base_only = [
                {
                    "blockNumber": e.get("blockNumber"),
                    "txHash": e.get("txHash"),
                    "userOpHash": e.get("userOpHash"),
                    "policyId": e.get("policyId"),
                    "user": e.get("user"),
                    "mode": e.get("mode"),
                    "actualGasCost": e.get("actualGasCost"),
                    "streamPortion": e.get("streamPortion"),
                    "basePortion": e.get("basePortion"),
                    "postOpGasReserveCost": e.get("postOpGasReserveCost"),
                    "settledCost": (e.get("actualGasCost", 0)
                                    + e.get("postOpGasReserveCost", 0)),
                    # C4 item #3 (8.5.60): filled in by the pinned-stream
                    # correlation below when a stream id is pinned;
                    # otherwise "not-resolved" (no pin configured).
                    "streamId": None,
                    "streamIdResolution": "not-resolved",
                }
                for e in bound_settled
                if e["streamPortionZero"]
            ]
            report["eventScan"] = {
                "fromBlock": start,
                "toBlock": end,
                "counts": {name: len(v) for name, v in scan["events"].items()},
                "spendSettledZeroStream": sum(
                    1 for e in bound_settled if e["streamPortionZero"]
                ),
                "foreignPolicySpendSettled": len(foreign_settled),
                "foreignPolicyEvents": foreign_settled,
                "removedLogs": scan.get("removed", []),
                "baseOnlySettlements": base_only,
                "malformedLogs": scan["malformed"],
            }
            report["events"] = scan["events"]
            n_fallback = sum(
                len(scan["events"][n]) for n in FALLBACK_EVENT_NAMES
            )
            n_zero_stream = report["eventScan"]["spendSettledZeroStream"]
            # S3F2 (8.5.32): lone base-only settles — zero named fallback
            # events in the window — are the S2P4 signature (zero-accrued
            # revoke/cancel: the revoke/cancel itself emits nothing). They
            # are counted separately so a lone settle is distinguishable
            # from a normal fallback episode (1 named event + 1 base-only
            # SpendSettled = 2 storm signals). Observability only: no
            # verdict, no storm-count, no exit-code change.
            lone_base_only = len(base_only) if n_fallback == 0 else 0
            report["eventScan"]["loneBaseOnlySettlements"] = lone_base_only
            if n_fallback or n_zero_stream:
                report["attention"] = True
                report["reasons"].append(
                    f"{n_fallback} fallback event(s) and "
                    f"{n_zero_stream} base-only "
                    f"SpendSettled(s) in blocks [{start}, {end}] — investigate; "
                    f"fallback events are LOUD by design and do not by "
                    f"themselves change the funding verdict"
                )
            if lone_base_only:
                report["reasons"].append(
                    f"{lone_base_only} LONE base-only SpendSettled(s) with "
                    f"zero named fallback events in blocks [{start}, {end}] "
                    f"— S2P4 signature: a zero-accrued revoke/cancel "
                    f"settles base-only with no fallback event; see "
                    f"eventScan.baseOnlySettlements for the userOpHash(es)"
                )
            # Candidate B observable events (paymaster family):
            # attention-only, never storm signals, never a verdict
            # change. Policy-carrying foreign-policy observables are
            # reported separately like foreign SpendSettleds (F6).
            observable_bound = []
            observable_foreign = []
            for _n in PAYMASTER_OBSERVABLE_NAMES:
                for _e in scan["events"].get(_n, []):
                    if "policyId" in _e and not _is_bound_policy(_e):
                        observable_foreign.append(_e)
                    else:
                        observable_bound.append(_e)
            report["eventScan"]["observableCount"] = len(observable_bound)
            report["eventScan"]["observableForeignCount"] = len(
                observable_foreign)
            if observable_bound:
                report["attention"] = True
                _by_name = {}
                for _e in observable_bound:
                    _by_name[_e["event"]] = _by_name.get(_e["event"], 0) + 1
                report["reasons"].append(
                    f"{len(observable_bound)} observable event(s) "
                    f"{_by_name} in blocks [{start}, {end}] — "
                    f"attention only; funding verdict unchanged")
            if scan.get("removed"):
                report["reasons"].append(
                    f"{len(scan['removed'])} removed-flag log(s) in "
                    f"blocks [{start}, {end}] — reorg-retracted, not "
                    f"counted as live events")
            # C4 item #3 (8.5.60): pinned-stream-id correlation. Only
            # when a stream id is pinned (--pinned-stream-id): fallback
            # events carry streamId directly; base-only SpendSettleds
            # carry no streamId, so each is resolved via streamOf
            # (policyId, user) at the pinned block. Observability only:
            # no verdict, no storm-count, no exit-code change. Without
            # a pin the section stays at its initialised "configured:
            # false" and the run is exactly the pre-8.5.60 run.
            if self.pinned_stream_id is not None:
                pin = self.pinned_stream_id.lower()
                matched_fb, other_fb = [], []
                for name in FALLBACK_EVENT_NAMES:
                    for e in scan["events"][name]:
                        rec = {
                            "event": name,
                            "streamId": e["streamId"],
                            "amount": e["amount"],
                            "blockNumber": e.get("blockNumber"),
                            "txHash": e.get("txHash"),
                        }
                        (matched_fb if e["streamId"].lower() == pin
                         else other_fb).append(rec)
                matched_bo, other_bo, unresolved_bo = [], [], []
                for rec in base_only:
                    sid, resolution = self._resolve_settle_stream(rec, tag0)
                    rec["streamId"] = sid
                    rec["streamIdResolution"] = resolution
                    if resolution == "resolved" and sid.lower() == pin:
                        matched_bo.append(rec)
                    elif resolution == "resolved":
                        other_bo.append(rec)
                    else:
                        unresolved_bo.append(rec)
                report["pinnedStream"] = {
                    "configured": True,
                    "streamId": self.pinned_stream_id,
                    "matchedFallbackEvents": matched_fb,
                    "otherStreamFallbackEvents": other_fb,
                    "matchedBaseOnlySettlements": matched_bo,
                    "otherStreamBaseOnlySettlements": other_bo,
                    "unresolvedBaseOnlySettlements": unresolved_bo,
                    "matchedCount": len(matched_fb) + len(matched_bo),
                    "otherCount": len(other_fb) + len(other_bo),
                }
                if matched_fb or matched_bo:
                    report["reasons"].append(
                        f"pinned stream {self.pinned_stream_id}: "
                        f"{len(matched_fb)} fallback event(s) and "
                        f"{len(matched_bo)} base-only settlement(s) in "
                        f"blocks [{start}, {end}] match the pinned stream "
                        f"id; see pinnedStream"
                    )
                if other_fb or other_bo:
                    report["reasons"].append(
                        f"pinned stream {self.pinned_stream_id}: "
                        f"{len(other_fb)} fallback event(s) and "
                        f"{len(other_bo)} base-only settlement(s) in "
                        f"blocks [{start}, {end}] are for OTHER streams; "
                        f"see pinnedStream"
                    )
            # F2 (8.5.26): fallback-storm evaluation. One fallback SIGNAL
            # is one named fallback event OR one base-only SpendSettled;
            # a normal episode produces both (2 signals), so the count
            # is NOT an episode count — the breakdown is reported so the
            # operator can see the composition. Malformed logs are NOT
            # counted: they are recorded separately as attention (8.5.25
            # design) and a hostile/garbage RPC must not be able to
            # manufacture a storm out of malformed entries. The storm
            # verdict NEVER changes the funding verdict: it only adds
            # attention + (when enabled) exit 4, decided in main().
            storm_count = n_fallback + n_zero_stream
            breakdown = {
                name: len(scan["events"][name]) for name in FALLBACK_EVENT_NAMES
            }
            breakdown["spendSettledZeroStream"] = n_zero_stream
            report["storm"]["window"] = {"fromBlock": start, "toBlock": end}
            report["storm"]["count"] = storm_count
            report["storm"]["breakdown"] = breakdown
            if self.storm_alert and storm_count >= self.storm_max_events:
                report["storm"]["detected"] = True
                report["storm"]["alert"] = {
                    "type": "FALLBACK_STORM",
                    "severity": "warning",
                    "count": storm_count,
                    "threshold": self.storm_max_events,
                    "window": {"fromBlock": start, "toBlock": end},
                    "breakdown": breakdown,
                    "message": (
                        f"{storm_count} fallback signals in blocks "
                        f"[{start}, {end}] reached the storm threshold "
                        f"{self.storm_max_events} — investigate the "
                        f"fallback cause (stream health, defender, "
                        f"stream controller) before the next run"
                    ),
                    "recommendation": (
                        "Investigate the fallback cause; do NOT treat the "
                        "funding verdict as affected — the storm changes "
                        "no funding classification. If the storm persists, "
                        "check stream/defender health; if it was a "
                        "one-off burst, the next run below threshold "
                        "clears the alert (exit 0)."
                    ),
                }
                report["attention"] = True
                report["reasons"].append(
                    f"FALLBACK_STORM: {storm_count} fallback signals in "
                    f"blocks [{start}, {end}] >= threshold "
                    f"{self.storm_max_events} (storm alerting enabled)"
                )
            if scan["malformed"]:
                report["attention"] = True
                n_bad = len(scan["malformed"])
                # D4 (8.5.28) fail-closed: a malformed log means the event
                # window cannot be trusted, so the run can NEVER report
                # HEALTHY on the strength of it — HEALTHY is demoted to
                # UNKNOWN (exit 3), with the first diagnostics quoted.
                # An already-unsafe funding verdict (BRICKED/HALTED) or
                # STALE_OR_CHANGED stands: it derives from the
                # independently cross-checked eth_call reads, not from
                # the logs, and demoting it would mask a known-bad state
                # (see test_halted_with_all_logs_malformed_stays_halted,
                # 8.5.26 S4). The funding `status` field is likewise
                # left untouched — it records the funding classification
                # from the verified reads; only the overall `verdict`
                # is demoted. Malformed logs still never count as storm
                # signals (F2 rule, unchanged).
                if report["verdict"] == "HEALTHY":
                    first = "; ".join(
                        m["reason"] for m in scan["malformed"][:3]
                    )
                    report["verdict"] = "UNKNOWN"
                    report["reasons"].append(
                        f"D4 fail-closed: {n_bad} malformed log(s) in scan "
                        f"window — event evidence untrusted, HEALTHY "
                        f"demoted to UNKNOWN (first: {first}); see "
                        f"eventScan.malformedLogs"
                    )
                else:
                    report["reasons"].append(
                        f"{n_bad} malformed log(s) in scan window — see "
                        f"eventScan.malformedLogs; funding verdict "
                        f"{report['verdict']} stands (already non-HEALTHY)"
                    )
            # Task D (8.5.29) — UOE monitor: SEPARATE, DEFAULT-OFF.
            # Runs only when enabled. Same window as the fallback scan
            # (paginated, span <= 999 per request); +1 eth_getLogs per
            # 1,000-block window. HARD RULES (8.5.28 S5 gap analysis
            # section 3b): UOE findings NEVER reclassify a verdict and
            # NEVER count as F2 storm signals — the storm count above
            # is untouched by this block. Diagnostics are joined to
            # this run's SpendSettleds by userOpHash. A failed UOE scan
            # (slow/down RPC, oversize, non-list) raises and fails the
            # run to UNKNOWN via the handlers below — an error is never
            # reported as "0 UOEs". Malformed UOE logs follow the D4
            # rule (recorded, attention, HEALTHY demoted to UNKNOWN,
            # already-unsafe verdicts stand). LIVE DECODING STAYS
            # INCONCLUSIVE: this monitor is design + fixture /
            # local-emission evidence only until actual live logs are
            # observed (0 live UOEs in 4,500 cumulative blocks).
            if self.uoe_monitor:
                uoe_ep = self.uoe_entrypoint or ident["entryPoint"]
                uoe = self.scan_uoe(start, end, entrypoint=uoe_ep)
                report["uoeScan"] = {
                    "enabled": True,
                    "entrypoint": uoe_ep,
                    "window": {"fromBlock": start, "toBlock": end},
                    "count": len(uoe["events"]),
                    "malformedLogs": uoe["malformed"],
                    "diagnostics": self.reconcile_uoe(
                        uoe["events"], scan["events"]["SpendSettled"]
                    ),
                }
                if uoe["malformed"]:
                    report["attention"] = True
                    n_bad = len(uoe["malformed"])
                    if report["verdict"] == "HEALTHY":
                        first = "; ".join(
                            m["reason"] for m in uoe["malformed"][:3]
                        )
                        report["verdict"] = "UNKNOWN"
                        report["reasons"].append(
                            f"D4 fail-closed (UOE window): {n_bad} malformed "
                            f"UserOperationEvent log(s) — event evidence "
                            f"untrusted, HEALTHY demoted to UNKNOWN "
                            f"(first: {first}); see uoeScan.malformedLogs"
                        )
                    else:
                        report["reasons"].append(
                            f"{n_bad} malformed UserOperationEvent log(s) "
                            f"in scan window — see uoeScan.malformedLogs; "
                            f"funding verdict {report['verdict']} stands "
                            f"(already non-HEALTHY)"
                        )
                if uoe["events"]:
                    report["attention"] = True
                    report["reasons"].append(
                        f"{len(uoe['events'])} UserOperationEvent(s) in "
                        f"blocks [{start}, {end}] — diagnostic only; UOE "
                        f"data never changes the funding verdict"
                    )
            # C4 item #5 (8.5.60) — StreamCancelled watch (S4F8):
            # SEPARATE, DEFAULT-OFF. Runs only when enabled. Same window
            # as the fallback scan (paginated, span <= 999 per request);
            # +1 eth_getLogs per 1,000-block window. HARD RULES (same as
            # the UOE monitor): cancellation findings NEVER reclassify a
            # verdict and NEVER count as F2 storm signals — the storm
            # count above is untouched by this block. Each cancellation
            # is recorded as "cancel, revoke status unknown": cancelling
            # a stream and revoking its spender are separate owner
            # actions, so the event carries no revoke information and
            # the detector infers none. A failed cancel scan (slow/down
            # RPC, oversize, non-list) raises and fails the run to
            # UNKNOWN via the handlers below — an error is never
            # reported as "0 cancellations". Malformed cancel logs
            # follow the D4 rule (recorded, attention, HEALTHY demoted
            # to UNKNOWN, already-unsafe verdicts stand).
            if self.cancel_watch:
                ctrl = ident["streamController"]
                if ctrl == "0x" + "00" * 20:
                    report["streamCancellations"] = {
                        "enabled": True,
                        "scanned": False,
                        "controller": ctrl,
                        "window": None,
                        "count": None,
                        "cancellations": [],
                        "malformedLogs": [],
                        "reason": "no stream controller configured "
                                  "(zero address) — no cancel scan",
                    }
                else:
                    canc = self.scan_cancellations(start, end, ctrl)
                    records = []
                    for e in canc["events"]:
                        records.append({
                            "streamId": e["streamId"],
                            "forfeited": e["forfeited"],
                            "blockNumber": e.get("blockNumber"),
                            "txHash": e.get("transactionHash"),
                            "logIndex": e.get("logIndex"),
                            "pinnedStream": (
                                self.pinned_stream_id is not None
                                and e["streamId"].lower()
                                == self.pinned_stream_id.lower()
                            ),
                            "revokeStatus": "unknown",
                            "treatment": (
                                "cancel, revoke status unknown — "
                                "cancelling a stream and revoking its "
                                "spender are separate owner actions "
                                "(GasStreamController.cancelStream vs "
                                "setSpender); this event carries no "
                                "revoke information"
                            ),
                        })
                    report["streamCancellations"] = {
                        "enabled": True,
                        "scanned": True,
                        "controller": ctrl,
                        "window": {"fromBlock": start, "toBlock": end},
                        "count": len(records),
                        "cancellations": records,
                        "malformedLogs": canc["malformed"],
                    }
                    if records:
                        report["attention"] = True
                        report["reasons"].append(
                            f"{len(records)} StreamCancelled event(s) in "
                            f"blocks [{start}, {end}] — treated as "
                            f"'cancel, revoke status unknown'; see "
                            f"streamCancellations"
                        )
                    if canc["malformed"]:
                        report["attention"] = True
                        n_bad = len(canc["malformed"])
                        if report["verdict"] == "HEALTHY":
                            first = "; ".join(
                                m["reason"] for m in canc["malformed"][:3]
                            )
                            report["verdict"] = "UNKNOWN"
                            report["reasons"].append(
                                f"D4 fail-closed (cancel window): {n_bad} "
                                f"malformed StreamCancelled log(s) — event "
                                f"evidence untrusted, HEALTHY demoted to "
                                f"UNKNOWN (first: {first}); see "
                                f"streamCancellations.malformedLogs"
                            )
                        else:
                            report["reasons"].append(
                                f"{n_bad} malformed StreamCancelled log(s) "
                                f"in scan window — see streamCancellations."
                                f"malformedLogs; funding verdict "
                                f"{report['verdict']} stands (already "
                                f"non-HEALTHY)"
                            )
            # C4 item #6 (8.5.60) — postOp-revert watch (S4F1/S4F5):
            # SEPARATE, DEFAULT-OFF. Runs only when enabled. Scans the
            # EntryPoint for PostOpRevertReason logs in the same window
            # (+1 eth_getLogs per 1,000-block window) and joins them to
            # UserOperationEvent logs in the same window on userOpHash
            # (+1 eth_getLogs — the UOE carries the paymaster, which
            # v0.7 PostOpRevertReason does not). Only reverts attributed
            # to THIS paymaster are drain signals; reverts for other
            # paymasters are recorded separately, and reverts with no
            # matching UOE in the window are UNATTRIBUTED (window-edge
            # possible), never silently counted as ours. HARD RULES
            # (same as the UOE monitor): findings NEVER reclassify a
            # verdict and NEVER count as F2 storm signals — the storm
            # count above is untouched by this block (folding drain
            # signals into the storm needs an owner threshold decision).
            # A failed scan raises and fails the run to UNKNOWN via the
            # handlers below. Malformed logs follow the D4 rule.
            # LIVE DECODING STAYS INCONCLUSIVE until actual live
            # PostOpRevertReason logs are observed.
            if self.post_op_revert_watch:
                ep = ident["entryPoint"]
                revs = self.scan_post_op_reverts(start, end, ep)
                uoe_join = self.scan_uoe(start, end, entrypoint=ep)
                paymaster_by_hash = {}
                for u in uoe_join["events"]:
                    key = u.get("userOpHash")
                    if isinstance(key, str):
                        paymaster_by_hash.setdefault(
                            key.lower(), u.get("paymaster"))
                failed, notfound, other, other_pm, unattributed = [], [], [], [], []
                for e in revs["events"]:
                    key = e.get("userOpHash")
                    pm = (paymaster_by_hash.get(key.lower())
                          if isinstance(key, str) else None)
                    if pm is None:
                        unattributed.append(e)
                    elif pm.lower() == self.paymaster:
                        if e["error"] == "StreamDebitFailed":
                            failed.append(e)
                        elif e["error"] == "StreamNotFound":
                            notfound.append(e)
                        else:
                            other.append(e)
                    else:
                        other_pm.append(e)
                report["postOpReverts"] = {
                    "enabled": True,
                    "scanned": True,
                    "entrypoint": ep,
                    "window": {"fromBlock": start, "toBlock": end},
                    "count": len(failed) + len(notfound) + len(other),
                    "streamDebitFailed": failed,
                    "streamNotFound": notfound,
                    "other": other,
                    "otherPaymaster": other_pm,
                    "unattributed": unattributed,
                    "malformedLogs": revs["malformed"],
                    "uoeMalformedLogs": uoe_join["malformed"],
                }
                n_drain = len(failed) + len(notfound)
                if failed or notfound or other:
                    report["attention"] = True
                    report["reasons"].append(
                        f"{len(failed) + len(notfound) + len(other)} "
                        f"postOp revert(s) for this paymaster in blocks "
                        f"[{start}, {end}]: {len(failed)} "
                        f"StreamDebitFailed, {len(notfound)} "
                        f"StreamNotFound, {len(other)} other — drain "
                        f"signals (S4F1/S4F5); see postOpReverts. Storm "
                        f"count unchanged."
                    )
                if unattributed:
                    report["attention"] = True
                    report["reasons"].append(
                        f"{len(unattributed)} postOp revert(s) at the "
                        f"EntryPoint in blocks [{start}, {end}] could not "
                        f"be attributed to a paymaster (no matching "
                        f"UserOperationEvent in the window — window-edge "
                        f"possible); see postOpReverts.unattributed"
                    )
                bad = revs["malformed"] + uoe_join["malformed"]
                if bad:
                    report["attention"] = True
                    n_bad = len(bad)
                    if report["verdict"] == "HEALTHY":
                        first = "; ".join(m["reason"] for m in bad[:3])
                        report["verdict"] = "UNKNOWN"
                        report["reasons"].append(
                            f"D4 fail-closed (postOp-revert window): "
                            f"{n_bad} malformed log(s) — event evidence "
                            f"untrusted, HEALTHY demoted to UNKNOWN "
                            f"(first: {first}); see "
                            f"postOpReverts.malformedLogs / "
                            f"uoeMalformedLogs"
                        )
                    else:
                        report["reasons"].append(
                            f"{n_bad} malformed log(s) in the postOp-"
                            f"revert window — see postOpReverts; funding "
                            f"verdict {report['verdict']} stands (already "
                            f"non-HEALTHY)"
                        )
            # C4 item #7 (8.5.60) — spend-rate / evaluateAndTrip watch:
            # ALWAYS ON (view reads only, exception-tolerant). Reads the
            # defender's spend-rate config + rate at the PINNED block and
            # reports whether evaluateAndTrip() WOULD trip. Only when a
            # threshold is configured; otherwise configured=False and
            # quiet. A would-trip state is attention + a reason, never a
            # verdict change. The detector NEVER calls evaluateAndTrip
            # itself (read-only; tripping is a guardian/operator action).
            watch = self.spend_rate_watch(ident["defender"], tag0)
            report["spendRateWatch"] = watch
            if watch.get("configured") and watch.get("wouldTrip"):
                report["attention"] = True
                report["reasons"].append(
                    f"spend-rate watch: {watch['spendRateWeiPerSecond']} "
                    f"wei/s over {watch['window']}s exceeds the defender "
                    f"threshold {watch['threshold']} wei/s — "
                    f"evaluateAndTrip() would trip the circuit breaker "
                    f"(breaker currently "
                    f"{'TRIPPED' if watch['breakerTripped'] else 'not tripped'}). "
                    f"The detector does NOT call evaluateAndTrip "
                    f"(read-only); a guardian/operator must trip or "
                    f"investigate."
                )
            elif watch.get("configured") and not watch.get("rateKnown", True):
                report["attention"] = True
                report["reasons"].append(
                    f"spend-rate watch: a threshold is configured "
                    f"({watch['threshold']} wei/s over {watch['window']}s) "
                    f"but the rate is unreadable — the trip condition "
                    f"cannot be checked"
                )
        except (RpcError, MalformedResponse, WrongAddress, ChainMismatch,
                InconsistentState) as exc:
            report["verdict"] = "UNKNOWN"
            report["reasons"].append(f"{type(exc).__name__}: {exc}")
        except StaleState as exc:
            report["verdict"] = "STALE_OR_CHANGED"
            report["reasons"].append(f"StaleState: {exc}")
        except Exception as exc:
            # F1 (8.5.26) — the catch-all. The 8.5.25 report's prescribed
            # fix: any unhandled or unexpected exception path lands on
            # UNKNOWN, exit 3, NEVER on SAFE/HEALTHY. This is the last
            # line of defence for malformed input classes not enumerated
            # above (a transport raising an unexpected type, a decoder
            # hitting a shape nobody anticipated, ...). It must stay
            # AFTER the specific handlers so known failures keep their
            # precise verdict (STALE_OR_CHANGED) and reason. It catches
            # Exception only — KeyboardInterrupt/SystemExit still propagate.
            report["verdict"] = "UNKNOWN"
            report["reasons"].append(
                f"UnexpectedError({type(exc).__name__}): {exc} — "
                f"fail-closed to UNKNOWN (never SAFE)"
            )
        return report


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
EXIT_HEALTHY = 0
EXIT_BRICKED_HALTED = 2
EXIT_UNKNOWN_STALE = 3
# F2 (8.5.26): fallback storm, ONLY when --storm-alert is enabled and the
# threshold is reached. Precedence: BRICKED/HALTED (2) beats STORM (4) —
# a storm never masks a funding verdict; the storm is still in the report.
EXIT_STORM = 4


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description="GasPass read-only detector (Phase 8.5.25 S1, 8.5.26 S2). "
                    "Reads state and reports. Never transacts."
    )
    parser.add_argument("--rpc-url", required=True, help="JSON-RPC endpoint URL")
    parser.add_argument("--paymaster", required=True, help="Paymaster address (0x...)")
    parser.add_argument("--chain-id", type=int, default=DEFAULT_CHAIN_ID,
                        help=f"Expected chain id (default {DEFAULT_CHAIN_ID} Atlantic)")
    parser.add_argument("--policy", default=None, help="Expected bound policy id (0x...)")
    parser.add_argument("--expect-entrypoint", default=None)
    parser.add_argument("--expect-defender", default=None)
    parser.add_argument("--from-block", type=int, default=None,
                        help="Event scan start (default: "
                             f"latest-{DEFAULT_SCAN_BLOCKS - 1}, a "
                             f"{DEFAULT_SCAN_BLOCKS}-block window)")
    parser.add_argument("--to-block", type=int, default=None,
                        help="Event scan end (default: latest)")
    parser.add_argument("--max-block-age", type=int, default=DEFAULT_MAX_BLOCK_AGE_SECONDS)
    parser.add_argument("--json", action="store_true", help="Print the full report as JSON")
    # F2 (8.5.26): storm alerting. ON by default since Candidate B
    # (2026-12-11); --no-storm-alert restores the 8.5.25 exit-code
    # behaviour (a storm exits 0). --storm-max-events is the
    # threshold: storm iff fallback
    # signals in the scan window >= N (default 10, ~5 fallback episodes).
    # Tunable without code changes. Enabling --storm-alert is a POLICY
    # DECISION for the owner — see PHASE_8_5_26_S2_F2_REPORT.md.
    _storm = parser.add_mutually_exclusive_group()
    _storm.add_argument("--storm-alert", dest="storm_alert",
                        action="store_true", default=True,
                        help="Fallback-storm alerting: exit 4 + JSON alert "
                             "when fallback signals reach "
                             "--storm-max-events (default: ON since "
                             "Candidate B; F2 fix)")
    _storm.add_argument("--no-storm-alert", dest="storm_alert",
                        action="store_false",
                        help="Opt out of storm alerting (a storm exits 0; "
                             "pre-Candidate-B behaviour)")
    parser.add_argument("--max-log-span", type=int, default=MAX_LOG_SPAN,
                        help="Max eth_getLogs span (toBlock-fromBlock) per "
                             f"request (default {MAX_LOG_SPAN}; use 9 for "
                             "a 10-blocks-per-query provider cap)")
    parser.add_argument("--storm-max-events", type=int, default=DEFAULT_STORM_MAX_EVENTS,
                        help=f"Storm threshold: fallback signals per scan "
                             f"window that declare a storm (default "
                             f"{DEFAULT_STORM_MAX_EVENTS}, min 1; only "
                             f"meaningful with --storm-alert)")
    # Task D (8.5.29): UOE monitor. OFF by default — without
    # --uoe-monitor no extra RPC call is issued and the run is exactly
    # the combined-candidate run (plus the D5-OBS-1 window fix). With
    # it, one extra eth_getLogs per 1,000-block window watches
    # UserOperationEvent at the EntryPoint; findings are diagnostics
    # only (never a verdict change, never a storm signal, no alert
    # class, no exit code of their own). Live decoding stays
    # INCONCLUSIVE until actual live logs are observed.
    parser.add_argument("--uoe-monitor", action="store_true",
                        help="Enable the separate UserOperationEvent monitor: "
                             "scan the EntryPoint for UserOperationEvent logs "
                             "in the same window and report diagnostics only "
                             "(default: OFF). Live decoding is INCONCLUSIVE "
                             "until actual live logs are observed.")
    parser.add_argument("--uoe-entrypoint", default=None,
                        help="EntryPoint address the UOE monitor watches "
                             "(default: the entryPoint identified from the "
                             "paymaster)")
    # C4 (8.5.60): pinned-stream-id correlation (#3). The pinned stream
    # id is operator config, never hardcoded (the RIG pin is
    # REHEARSAL-ONLY). Without it, correlation is off.
    parser.add_argument("--pinned-stream-id", default=None,
                        help="Stream id (0x... 32 bytes) to correlate "
                             "fallback / base-only events with (default: no "
                             "correlation)")
    # C4 (8.5.60): the two new watches (#5 cancel, #6 postOp-revert).
    # OFF by default — enabling either is a POLICY DECISION for the
    # owner (the C4 restatement is not yet owner-approved). See the
    # module docstring.
    parser.add_argument("--cancel-watch", action="store_true",
                        help="Enable the StreamCancelled watch (S4F8): scan "
                             "the stream controller for StreamCancelled logs "
                             "and report each as 'cancel, revoke status "
                             "unknown' (default: OFF)")
    parser.add_argument("--postop-revert-watch", action="store_true",
                        help="Enable the postOp-revert watch (S4F1/S4F5): "
                             "scan the EntryPoint for PostOpRevertReason "
                             "logs and classify StreamDebitFailed / "
                             "StreamNotFound as drain signals (default: OFF)")
    args = parser.parse_args(argv)

    try:
        detector = GasPassDetector(
            rpc_url=args.rpc_url,
            paymaster=args.paymaster,
            chain_id=args.chain_id,
            expected_policy_id=args.policy,
            expected_entrypoint=args.expect_entrypoint,
            expected_defender=args.expect_defender,
            max_block_age_seconds=args.max_block_age,
            storm_alert=args.storm_alert,
            storm_max_events=args.storm_max_events,
            uoe_monitor=args.uoe_monitor,
            uoe_entrypoint=args.uoe_entrypoint,
            pinned_stream_id=args.pinned_stream_id,
            cancel_watch=args.cancel_watch,
            post_op_revert_watch=args.postop_revert_watch,
            max_log_span=args.max_log_span,
        )
    except ValueError as exc:
        print(f"usage error: {exc}", file=sys.stderr)
        return 1

    report = detector.run(from_block=args.from_block, to_block=args.to_block)
    if args.json:
        print(json.dumps(report, indent=2, default=str))
    else:
        _print_human(report)
        # F2: in human mode the machine-readable alert is a single-line
        # JSON object on stderr, so a log scraper / monitor can act on it
        # without --json. In --json mode the alert is already inside the
        # report on stdout; it is NOT duplicated here.
        if report.get("storm", {}).get("detected"):
            print(json.dumps(report["storm"]["alert"], default=str), file=sys.stderr)
    verdict = report["verdict"]
    if verdict in ("BRICKED_SURPLUS", "HALTED_SHORTFALL"):
        return EXIT_BRICKED_HALTED
    if report.get("storm", {}).get("detected"):
        return EXIT_STORM
    if verdict == "HEALTHY":
        return EXIT_HEALTHY
    return EXIT_UNKNOWN_STALE


def _print_human(report: dict) -> None:
    print(f"[DETECTOR] paymaster: {report['paymaster']}")
    print(f"[DETECTOR] verdict:   {report['verdict']}")
    if "status" in report:
        print(f"[DETECTOR] status:    {report['status']}")
    if "snapshotLatest" in report:
        s = report["snapshotLatest"]
        print(f"[DETECTOR] E_p={s['expectedDeposit']} D_live={s['liveDeposit']} "
              f"SHORT_obs={s['shortObserved']} delta={s['delta']} H_halt={s['haltBound']}")
    for reason in report.get("reasons", []):
        print(f"[DETECTOR] note: {reason}")
    if "recovery" in report:
        rec = report["recovery"]
        if rec.get("plans"):
            for mode, plan in rec["plans"].items():
                if plan.get("verified"):
                    print(f"[DETECTOR] recovery[{mode}]: topUp={plan['topUp']} wei "
                          f"landing SHORT_obs'={plan['landing']} wei "
                          f"stackingHeadroom={plan['stackingHeadroom']} wei "
                          f"(DUAL-PATH VERIFIED)")
                else:
                    print(f"[DETECTOR] recovery[{mode}]: UNVERIFIED — {plan.get('reason')}")
            print(f"[DETECTOR] safe wait before re-run: {rec['waitSeconds']}s "
                  f"(defender window known: {rec['windowKnown']})")
            for step in rec.get("steps", []):
                print(f"[DETECTOR]   {step}")
        elif rec.get("reason"):
            print(f"[DETECTOR] recovery: {rec['reason']}")
    if "eventScan" in report:
        es = report["eventScan"]
        print(f"[DETECTOR] events blocks [{es['fromBlock']}, {es['toBlock']}]: "
              f"{es['counts']} zero-stream SpendSettled={es['spendSettledZeroStream']}")
    # F2 (8.5.26): storm line — always printed when a scan ran, so the
    # count is visible in human mode too; the alert fires only when
    # alerting is enabled and the threshold is reached.
    if report.get("storm", {}).get("count") is not None:
        st = report["storm"]
        print(f"[DETECTOR] storm: count={st['count']} threshold={st['threshold']} "
              f"alerting={'ON' if st['enabled'] else 'OFF'} "
              f"detected={st['detected']}")
        if st["detected"]:
            print(f"[DETECTOR] STORM ALERT: {st['count']} fallback signals "
                  f">= threshold {st['threshold']} — see JSON alert on stderr")
    # Task D (8.5.29): UOE line — printed only when the separate monitor
    # ran, so the default run's output is unchanged. UOE findings are
    # diagnostics only; they never change the verdict or the storm.
    if report.get("uoeScan", {}).get("enabled"):
        uo = report["uoeScan"]
        print(f"[DETECTOR] uoe: count={uo['count']} malformed="
              f"{len(uo['malformedLogs'])} diagnostics="
              f"{len(uo['diagnostics'])} (diagnostic only — live decoding "
              f"INCONCLUSIVE until actual live logs are observed)")
    # C4 (8.5.60): pinned-stream line — printed only when a stream id is
    # pinned, so the default run's output is unchanged.
    if report.get("pinnedStream", {}).get("configured"):
        ps = report["pinnedStream"]
        print(f"[DETECTOR] pinned stream {ps['streamId']}: "
              f"matched={ps['matchedCount']} "
              f"other-stream={ps['otherCount']} "
              f"unresolved={len(ps['unresolvedBaseOnlySettlements'])}")
    # C4 (8.5.60): cancel-watch line — printed only when the watch ran.
    if report.get("streamCancellations", {}).get("enabled"):
        sc = report["streamCancellations"]
        if sc.get("scanned"):
            print(f"[DETECTOR] cancellations: count={sc['count']} "
                  f"malformed={len(sc['malformedLogs'])} (each treated as "
                  f"'cancel, revoke status unknown' — attention only)")
        else:
            print(f"[DETECTOR] cancellations: not scanned — {sc.get('reason')}")
    # C4 (8.5.60): postOp-revert line — printed only when the watch ran.
    if report.get("postOpReverts", {}).get("enabled"):
        pr = report["postOpReverts"]
        print(f"[DETECTOR] postOp reverts: "
              f"streamDebitFailed={len(pr['streamDebitFailed'])} "
              f"streamNotFound={len(pr['streamNotFound'])} "
              f"other={len(pr['other'])} "
              f"otherPaymaster={len(pr['otherPaymaster'])} "
              f"unattributed={len(pr['unattributed'])} "
              f"malformed={len(pr['malformedLogs'])} "
              f"(drain signals — attention only; live decoding "
              f"INCONCLUSIVE until actual live logs are observed)")
    # C4 (8.5.60): spend-rate line — printed only when a threshold is
    # configured (or the rate is unreadable despite one), so the
    # default run's output is unchanged for unconfigured defenders.
    if report.get("spendRateWatch", {}).get("configured"):
        sw = report["spendRateWatch"]
        if sw.get("rateKnown"):
            print(f"[DETECTOR] spend rate: {sw['spendRateWeiPerSecond']} "
                  f"wei/s over {sw['window']}s vs threshold "
                  f"{sw['threshold']} wei/s — wouldTrip={sw['wouldTrip']} "
                  f"breakerTripped={sw['breakerTripped']} (read-only: the "
                  f"detector never calls evaluateAndTrip)")
        else:
            print(f"[DETECTOR] spend rate: threshold configured "
                  f"({sw['threshold']} wei/s over {sw['window']}s) but "
                  f"rate unreadable — trip condition cannot be checked")
    if report.get("attention"):
        print("[DETECTOR] ATTENTION: fallback/base-only events observed — investigate.")


if __name__ == "__main__":
    sys.exit(main())
