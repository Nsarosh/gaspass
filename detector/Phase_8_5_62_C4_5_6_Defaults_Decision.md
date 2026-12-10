# Phase 8.5.62 — Decision Record: C4 #5/#6 stay default-OFF; #6 drain signals do NOT fold into the F2 storm count

**Phase:** 8.5.62, Sergeant 2 (coordinator + sergeants).
**Date:** 2026-12-10 (Asia/Dhaka).
**Repo:** `~/workspace/pharos-gaspass/`, master, HEAD `e70df4f`
(the 8.5.61 dispositions are committed; this decision is made on the
merged tree).
**Status of this record: DELEGATED JUDGMENT — NOT an owner YES.**
See §5 for the authorization and its exact limits.

This record decides the two open sub-questions of gate 4 #4 recorded in
8.5.61 dossier §3.4 (recommendations (a) and (b)), which 8.5.61 §3.5
listed as criterion 3 for gate 4 #4 to close:

- (a) #5/#6 stay default-OFF.
- (b) #6 drain signals do NOT fold into the F2 storm count.

## 1. DECISION

**APPROVED, by delegated judgment:**

1. **#5 (S4F8 cancel watch, `--cancel-watch`) stays default-OFF.**
   Constructor default `cancel_watch: bool = False`
   (`detector/gaspass_detector.py:953`); CLI flag is `store_true`
   (`:2684–2688`), help text states "(default: OFF)".
2. **#6 (`StreamDebitFailed`/`StreamNotFound` postOp-revert watches,
   `--postop-revert-watch`) stays default-OFF.** Constructor default
   `post_op_revert_watch: bool = False` (`:954`); CLI flag is
   `store_true` (`:2689–2695`), help text states "(default: OFF)".
3. **#6 drain signals do NOT fold into the F2 storm count.** The storm
   count is `n_fallback + n_zero_stream` (`:2226`), computed before the
   #6 block runs; the #6 block computes `n_drain` separately and its
   reason string states "Storm count unchanged" (`:2515–2521`); the #6
   comment at `:2464–2465` states explicitly that folding drain signals
   into the storm "needs an owner threshold decision". No code change
   was needed or made: the defaults and the no-folding rule are already
   the shipped behaviour, and this decision ratifies them.
4. **The opt-in paths remain available and working.** An operator may
   enable either watch explicitly (`--cancel-watch`,
   `--postop-revert-watch`); the decision is about defaults, not
   removal. Verified by execution (§3, probes B4/B5, D, E).

## 2. RATIONALE (why default-OFF, and why no folding)

### 2.1 #5/#6 default-OFF

- **#6's live decoding is INCONCLUSIVE until live logs are observed**
  (module docstring; `:2464–2465`; 8.5.60 dossier §7). Its attribution
  join (`PostOpRevertReason` → `UserOperationEvent` on `userOpHash`,
  the v0.7 correction — v0.7 removed the paymaster topic and added
  nonce) has never been exercised against a real log. Turning on a
  watch whose attribution is unproven buys unproven signal, not proven
  signal. Unattributed window-edge reverts are a known open case; the
  code records them separately and never silently counts them as ours
  (`:2515–2521`).
- **Cost without benefit.** Each enabled watch adds +1 `eth_getLogs`
  per 1,000-block window (+1 more for the UOE join under #6). With no
  verdict or storm effect, default-ON adds RPC load and attention noise
  for zero decision value; the value is in operator-invoked runs during
  an investigation. #7 (spend-rate watch) is the contrast case: it is
  always on because it is read-only view reads with no extra log scan.
- **Both watches are attention + reasons only** — they never change a
  verdict and never count as storm signals (docstring; #5 at `:57–58`,
  #6 at `:66–68`). Default-OFF therefore cannot hide a funding problem:
  the funding verdict is computed from the same verified reads either
  way.

### 2.2 No folding of #6 drain signals into the F2 storm count

- **It would invalidate the threshold calibration.** The 10-signal
  default (`DEFAULT_STORM_MAX_EVENTS = 10`, `:253`) was measured on
  fallback signals only (honest traffic 0, 1 episode = 2 signals;
  fires at ~5 episodes per window). Drain signals are a different
  failure class — a postOp revert means the spend failed entirely,
  while a fallback episode means the spend succeeded base-only.
  Mixing them in one count conflates two severities, and the
  "≈5 episodes" reading of the threshold would stop meaning anything.
- **Attribution is unproven on live logs** (§2.1): folding would let
  unattributed/window-edge reverts, or a mis-attributed paymaster,
  move the storm count. The current design fails closed here by
  keeping them out.
- **If drain-signal alerting is wanted, it needs its own threshold and
  its own alert class** (e.g. a `POSTOP_DRAIN` alert with a separate
  count), not a fold into `FALLBACK_STORM`. That is a new design item,
  not a threshold tweak — it is not approved by this record and is not
  needed for gate 4 #4 to close.

## 3. VERIFICATION EVIDENCE (code read AND execution, merged tree at `e70df4f`)

All citations to `detector/gaspass_detector.py` unless stated otherwise.
Full logs: `~/workspace/8562-remaining/s2/logs/`.

| Claim | Code read | Execution |
|---|---|---|
| #5 default-OFF | `cancel_watch: bool = False`, :953, with the comment at :946–952: enabling either watch "is a POLICY DECISION for the owner"; `store_true` flag, :2684–2688 | Probe A1/B1: constructor default `False`; real `main()` argparse path with no flags passes `cancel_watch=False`. Probe C/E1: default run issues **0** cancel `eth_getLogs` calls; `streamCancellations.enabled` is `False` |
| #6 default-OFF | `post_op_revert_watch: bool = False`, :954; `store_true` flag, :2689–2695 | Probe A2/B2: constructor default `False`; real `main()` path with no flags passes `post_op_revert_watch=False`. Probe C1–C3: default run issues **0** postop `eth_getLogs` calls; `postOpReverts.enabled`/`scanned` are `False` |
| `--storm-alert` still OFF by default; threshold 10 | `storm_alert: bool = False`, :940; `DEFAULT_STORM_MAX_EVENTS = 10`, :253 | Probe A3/A4: measured `False` / `10` |
| Storm count = fallback + base-only only | `storm_count = n_fallback + n_zero_stream`, :2226, computed before the #6 block | Probe D5 (decisive): 5 fallback episodes (10 fallback signals) + 5 attributed `StreamDebitFailed` drain signals, both watches ON, storm alert ON → **storm count == 10, NOT 15**; storm detected; `postOpReverts.count == 5`; verdict HEALTHY; reason states "Storm count unchanged" |
| #6 block never touches the storm count | Comment at :2464–2465 ("NEVER count as F2 storm signals — the storm count above is untouched by this block"); reason string "Storm count unchanged", :2515–2521 | Probe D8: reason present in the report |
| Opt-in #5 works | `if self.cancel_watch:` guard, :2372 | Probe E3–E6: 2 `StreamCancelled` logs, `--cancel-watch` on → `streamCancellations` enabled + scanned, count 2, every `revokeStatus == "unknown"` |
| Opt-in #6 works | `if self.post_op_revert_watch:` guard, :2474 | Probe D1–D4: 5 drain logs + matching UOEs, watch on → `postOpReverts` enabled + scanned, count 5, all 5 `StreamDebitFailed` |
| No verdict change from either watch | Watches add attention/reasons only | Probe D7: verdict HEALTHY with 5 drain signals present; C4/C5: fallback-only storm detected, verdict unchanged |

**Test-suite evidence (this phase, repo tree at `e70df4f`):**

- F2 + C4 #5 + C4 #6 tests: **66 tests, OK** (7.8 s, exit 0)
  — `python3 -m unittest tests.test_f2_storm
  tests.test_c4_cancel_watch tests.test_c4_postop_reverts` from
  `detector/`. Reproduces the 8.5.61 figure exactly (66 OK).
  Log: `~/workspace/8562-remaining/s2/logs/01_f2_c4_5_6_tests.log`.
- Independent probe script (28 checks, 0 failures, exit 0):
  `~/workspace/8562-remaining/s2/s2_probe_defaults.py`,
  log `~/workspace/8562-remaining/s2/logs/02_s2_probe_defaults.log`.
  The probe reuses only the fake-chain helpers from the committed
  test files; no live network, no real RPC, no wallet.
- Full detector suite (regression): **376/376 OK** (20.7 s, exit 0),
  reproducing 8.5.61. Log:
  `~/workspace/8562-remaining/s2/logs/03_detector_suite_full.log`.
- No contract, lib, controller, reservation, or defender source was
  touched by this phase. `git status` shows no tracked-file
  modification; this record is the only new repo file from S2.

## 4. HOW THIS FEEDS GATE 4 #4 CLOSURE

8.5.61 dossier §3.5 lists four criteria for #4 to close:

1. Owner YES to the C4 restatement as defined in 8.5.50 — **still
   outstanding; this record does not supply it.**
2. Owner YES to the thresholds in 8.5.61 §3.3 (or amended thresholds)
   — **still outstanding; this record does not supply it.**
3. Owner decision on §3.4(a) (#5/#6 stay default-OFF) and §3.4(b) (#6
   drain signals do NOT fold into F2 storm count) — **decided here by
   DELEGATED JUDGMENT (§5), in exactly the direction 8.5.61
   recommended. The evidence in §3 supports both sub-decisions; had it
   not, this record would have said NOT APPROVED with the reason.**
4. No code change required — **confirmed: none was needed or made.**

So: criterion 3 is now satisfied **by delegated judgment**, criteria 1–2
remain owner decisions. Gate 4 #4 itself stays open until the owner
gives criteria 1–2 (the C4 restatement + thresholds are the owner's
policy decision; no delegation in the chain names them, and a delegated
"APPROVE" there would be the same category error the D-1/D-2 record
exists to prevent — 8.5.61 dossier §3.2). When the owner gives 1–2,
gate 4 #4 closes with no further work on #5/#6: the defaults and the
no-folding rule are already shipped, verified, and recorded here.

## 5. AUTHORIZATION AND TRANSPARENCY — READ FIRST

- **Authorization:** the user's "Baki gulao fix kor" (fix the remaining
  ones too), 2026-12-10 ~11:30 Dhaka, together with the blanket autonomy
  2026-12-09 ~19:38 + the 21:36 direct delegation + the 22:01 "do
  whichever is better" delegation + the 2026-12-10 ~02:09 delegation of
  the D-1/D-2 + C2 decisions. This authorizes deciding this item by
  delegated judgment.
- **This decision is DELEGATED JUDGMENT, NOT an owner YES.** It does not
  claim the owner approved the #5/#6 defaults or the no-folding rule;
  it records that the agent, under the delegations above, verified the
  shipped defaults and the no-folding rule and ratifies them as the
  posture, with the reasoning and evidence stated plainly — the same
  transparency as the D-1/D-2/C2 adoptions.
- **Scope limit:** this decision covers ONLY the #5/#6 defaults and the
  no-folding rule. It does not approve the C4 restatement, the storm
  thresholds, live deployment, PHRS spending, wallet use, or
  submission. The live service (S2F2) and live `PostOpRevertReason`
  decoding remain open items (INCONCLUSIVE until live logs observed).
- **Reversibility:** the decision is a record about shipped defaults,
  not a code change. An owner who disagrees can overturn it with one
  line (change the two `False` defaults or the storm-count formula);
  the tests in §3 would then need updating to match the new posture.
  Nothing is deployed, spent, or submitted on the strength of this
  record.
