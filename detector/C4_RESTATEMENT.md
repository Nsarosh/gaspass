# C4 Restatement — Rate-Based Alerting (Gate 4, Item #4)

**Phase:** 8.5.62 (Sergeant 1). **Date:** 2026-12-10 (Asia/Dhaka).
**Repo:** `~/workspace/pharos-gaspass/`, HEAD `e70df4f` (8.5.61 dispositions).
**Mechanism:** `detector/gaspass_detector.py` (F2 storm alerting, 8.5.26;
C4 items #1–#7, 8.5.60).

## 0. STATUS OF THIS RECORD — READ FIRST

**This restatement is APPROVED BY DELEGATED JUDGMENT, NOT by an owner
YES.** The authorization chain is: the user's blanket autonomy
2026-12-09 ~19:38, the 21:36 direct delegation, the 22:01 "do whichever
is better" delegation, the 2026-12-10 ~02:09 delegation of the D-1/D-2 +
C2 decisions, and the user's 2026-12-10 ~11:30 instruction "Baki gulao
fix kor" (fix the remaining ones too), under which Phase 8.5.62 was
launched. No owner YES naming the C4 restatement or these thresholds
has been given. Do NOT claim the user said YES to the restatement.

This approval changes **no shipped behaviour**: `--storm-alert` stays
OFF by default in the shipped code. It authorizes the *operator* to
enable storm alerting with the thresholds below; it does not turn
alerting on, and it does not authorize live deployment, PHRS spending,
wallet use, or submission. The live service (S2F2) is a separate open
item and is NOT a criterion for gate 4 #4.

## 1. THE RESTATED MONITOR (8.5.50, 7 items)

| # | Item | Status |
|---|------|--------|
| #1 | Log-scanning fallback monitor (three fallback topics; 6 names keyed incl. D2 + pin-mismatch) | MET |
| #2 | S3F2 key (SpendSettled `streamPortion == 0`) | MET |
| #3 | Pinned-stream-id correlation | MET |
| #4 | Rate-based alerting (this record) | **MET — approved by delegated judgment** |
| #5 | S4F8 cancel ⇒ "cancel, revoke status unknown" | MET |
| #6 | `StreamDebitFailed` / `StreamNotFound` postOp-revert watches | MET (live decoding INCONCLUSIVE until live logs observed) |
| #7 | Spend-rate / `evaluateAndTrip` watch | MET |

**Gate 4: PARTIALLY-MET (6/7) → CLOSED (7/7)** on this record.

## 2. APPROVED THRESHOLDS (exact)

1. **Storm threshold: `DEFAULT_STORM_MAX_EVENTS = 10` fallback signals
   per scan window** (default scan window 1,000 blocks, span ≤ 999).
   Storm iff signals ≥ 10. One signal = one named fallback event
   (6 names in `FALLBACK_EVENT_NAMES`) or one base-only `SpendSettled`
   (`streamPortion == 0`).
2. **Exit code 4 (`FALLBACK_STORM`)** when enabled and reached.
   Precedence: **BRICKED/HALTED (2) > STORM (4) > UNKNOWN/STALE (3) >
   HEALTHY (0)**. A storm never masks or changes a funding verdict.
3. **`--storm-alert` stays OFF by default in the shipped code.**
   Approval authorizes the *operator* to enable it; it does not turn
   alerting on.
4. **Malformed logs never count as storm signals.**

## 3. SUB-DECISIONS (delegated judgment, same authorization as §0)

- **(a) #5 (`--cancel-watch`) and #6 (`--postop-revert-watch`) stay
  default-OFF.** Verified defaults at `gaspass_detector.py:953–954`.
  Reasons: #6's live decoding is unproven, both add extra RPC cost,
  and neither has any verdict or storm effect.
- **(b) #6 drain signals do NOT fold into the F2 storm count.**
  Verified: the storm count is computed at `:2226`, before the #6
  block (`:2458`+); the code comment at `:2464–2465` states the count
  is untouched by that block. Folding would invalidate the 10-signal
  calibration (measured on fallback signals only) and mix two
  severities; drain alerting needs its own threshold/alert class.

## 4. VERIFICATION EVIDENCE (Phase 8.5.62, S1 — code read AND execution)

Re-verified on the merged tree at HEAD `e70df4f`:

| Claim | Evidence |
|---|---|
| `DEFAULT_STORM_MAX_EVENTS = 10` | `gaspass_detector.py:253`; measured basis in the comment at `:246–252` (honest traffic = 0 signals, one fallback episode = 2 signals, 5 episodes = 10, 25 episodes = 50; "Default 10 therefore fires at ~5 episodes in one window and stays silent for 1-4 episodes of ordinary failover noise") |
| `--storm-alert` OFF by default | `argparse` `store_true`, `:2645–2649`; constructor default `storm_alert: bool = False`, `:940`; `self.storm_alert = bool(storm_alert)`, `:989` |
| Storm iff signals ≥ threshold | `:2234` `if self.storm_alert and storm_count >= self.storm_max_events:` |
| Exit 4, only when enabled + reached | `EXIT_STORM = 4`, `:2618`; `main()` returns `EXIT_STORM` only when `report["storm"]["detected"]`, `:2731–2732`; exit-code table in the module docstring, `:116–118` |
| Precedence 2 > 4 > 3 > 0 | `:2729–2735` (`BRICKED_SURPLUS`/`HALTED_SHORTFALL` checked before the storm); docstring `:171–172` |
| Signal = 1 named fallback event OR 1 base-only `SpendSettled` | `:2226` `storm_count = n_fallback + n_zero_stream`; `FALLBACK_EVENT_NAMES` is 6 names, `:327–334` |
| Storm never changes the funding verdict | `:2221–2225` comment ("The storm verdict NEVER changes the funding verdict: it only adds attention + (when enabled) exit 4"); docstring `:130–133` |
| Malformed logs never count as storm signals | `:2221–2224` comment ("a hostile/garbage RPC must not be able to manufacture a storm out of malformed entries") |
| Bad threshold is a usage error, never a silent default | `:979–987` (non-int or `< 1` → `ValueError` → `main()` returns 1) |
| Scan window default 1,000 blocks, span ≤ 999 | `MAX_LOG_SPAN = 999`, `DEFAULT_SCAN_BLOCKS = 1000`, `:257–262` |

Executed (this phase, `python3 -m unittest`):

- `tests.test_f2_storm tests.test_c4_cancel_watch
  tests.test_c4_postop_reverts`: **66 tests, OK** (9.578 s). Includes
  the CLI exit-code tests over a real local HTTP server:
  `test_cli_storm_exit_4_json` (exit 4 with the flag),
  `test_cli_storm_off_exit_0_backward_compatible` (same 50-signal
  storm, no flag: exit 0), `test_cli_halted_beats_storm_exit_2`,
  `test_cli_invalid_threshold_exit_1`,
  `test_cli_below_threshold_exit_0_with_flag`.
- Full detector suite, `python3 -m unittest discover -s tests`:
  **376 tests, OK** (20.931 s) — reproduces 8.5.60 and 8.5.61.

## 5. CAVEATS (stated plainly, not minimized)

1. **Delegated judgment, NOT an owner YES** (§0). If the owner later
   disagrees with any threshold or sub-decision in §2–§3, this record
   is superseded by the owner's decision.
2. **The threshold calibration is rehearsal evidence, not live
   evidence.** The 10-signal calibration was measured on a fake
   transport and real Anvil (8.5.26); there are 0 live
   `PostOpRevertReason` logs observed (INCONCLUSIVE). If live evidence
   contradicts the calibration, the thresholds must be revisited.
3. **No code change was required or made for this approval.** The
   mechanism is unchanged; only this record is added.
4. This record does not close gates 1, 2, or 5, and does not authorize
   deployment or submission. Deployment remains NO-GO.
