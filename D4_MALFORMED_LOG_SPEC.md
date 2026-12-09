# D4 — Fail-Closed Malformed-Log Semantics (Phase 8.5.28, Sergeant 4)

**Prototype only — NOT closed.** The semantics below are implemented in the
isolated copy `~/workspace/8528-malformed/` (fresh copy of
`~/workspace/8526-detector/`, files only, no `.git`). Closure is the owner's
decision after the coordinator's independent verification. No production
changes, no merge, no commit, no deployment, no live transactions.

**Owner decision D4 (executed):** adopt fail-closed semantics —
malformed/incomplete event data → UNKNOWN; unknown event signature →
UNKNOWN/ignored with explicit diagnostic, never SAFE; missing required
indexed fields → UNKNOWN; decoder exceptions must not silently become
successful decoding; exit code 3 preserved for UNKNOWN.

## 1. What changed, in one paragraph

Before D4 (8.5.25 design, F1 fix in 8.5.26): a malformed log entry was
recorded in `eventScan.malformedLogs`, set `attention=True`, and the run
kept its funding verdict — a healthy chain with garbage logs reported
**HEALTHY, exit 0**. An unknown `topic0` was recorded with an **empty**
reason string (a `StopIteration` with no message). Short indexed topics
decoded as garbage (`policyId="0x12"`, `user="0x0x34"` — the S4-F2 known
gap pinned in 8.5.26).

After D4: any malformed log entry demotes an otherwise-HEALTHY run to
**UNKNOWN, exit 3**, with an explicit diagnostic naming what was
malformed. Every malformed class below is recorded, never decoded, never
counted as a storm signal, never SAFE.

## 2. Behaviour specification — rule table

`status` is the funding classification from the independently
cross-checked `eth_call` reads; it is **not** changed by D4. Only the
overall `verdict` is demoted. `report["reasons"]` always gains a
`D4 fail-closed: …` entry when the demotion fires.

| # | Input class | Verdict | Exit | Diagnostic (exact text, `{…}` = values) |
|---|---|---|---|---|
| A1 | Fallback-event `data` wrong length (0, 1, 2, 16, 31, 33, 64 bytes; 1 MiB) | UNKNOWN | 3 | `{Name} log data is {n} bytes, expected 32 (uint256 amount)` |
| A2 | `SpendSettled` `data` wrong length (0–4, 6, 10 words) | UNKNOWN | 3 | `SpendSettled log data is {n} bytes, expected 160 (5 words: mode, actualGasCost, streamPortion, basePortion, postOpGasReserveCost)` |
| A3 | `data` non-hex / no `0x` prefix / empty `0x` | UNKNOWN | 3 | `log data: invalid hex: {data!r}` or `log data: not a 0x-hex string: {data!r}` |
| A4 | `data` wrong type (int, `None`, bytes, float, bool, list, dict) | UNKNOWN | 3 | `log data: not a 0x-hex string: {data!r}` |
| A5 | `data` key missing | UNKNOWN | 3 | `'data'` (KeyError name — terse, pre-existing F1 behaviour; names the missing key) |
| B1 | Unknown `topic0` (random, one hex digit off a known topic) | UNKNOWN | 3 | `unknown event signature (topic0): {topic0!r} — no decoder for this event; log ignored, never treated as SAFE` |
| B2 | `SpendSettledAfterRevoke` topic (real event, no decoder — F4) | UNKNOWN | 3 | Same B1 diagnostic (still unwatched; F4 stays OPEN) |
| C1 | Fallback log with 1 topic (missing `streamId`) | UNKNOWN | 3 | `{Name} log is missing required indexed field topics[1] (streamId) (got 1 topic(s))` |
| C2 | `SpendSettled` with 1–3 topics | UNKNOWN | 3 | `SpendSettled log is missing required indexed field(s): topics[{i}] ({policyId\|user\|userOpHash}), … (got {n} topic(s))` — names each missing field |
| C3 | Extra topics (3 for fallback, 5 for `SpendSettled`) | UNKNOWN | 3 | `{Name} log has {n} topics, expected 2 (topic0 + streamId)` / `SpendSettled log has {n} topics, expected 4 (topic0 + policyId + user + userOpHash)` |
| C4 | Short / long / non-hex topic (e.g. `policyId="0x12"`, 31- or 33-byte topic) — closes the S4-F2 gap | UNKNOWN | 3 | `log topic[{i}] is not a well-formed 32-byte 0x word: {topic!r} — required indexed field malformed or missing` |
| C5 | `user` topic (topics[2]) with non-zero address padding | UNKNOWN | 3 | `SpendSettled user (topics[2]): address word has non-zero padding: 0x…` |
| C6 | `topics` key missing | UNKNOWN | 3 | `'topics'` (KeyError name — same terse note as A5) |
| D1 | Non-object log entry (int, `None`, string, list, bool, float, bytes) | UNKNOWN | 3 | `log entry is not an object: {entry!r}` |
| D2 | `topics` not a non-empty list (`None`, `[]`, string, int, tuple) | UNKNOWN | 3 | `log topics is not a non-empty list: {topics!r}` |
| D3 | Non-string topic element (int, `None`) | UNKNOWN | 3 | `log topics contain a non-string: {topics!r}` |
| D4 | Nested malformed RPC envelope (dict/list where a word or list is expected, e.g. `topics: [{"nested": 1}]`, `data: {"nested": …}`) | UNKNOWN | 3 | One of the diagnostics above (whichever validation fires first) |
| D5 | Transport raising an unexpected exception on `eth_getLogs` | UNKNOWN | 3 | `UnexpectedError({Type}): {exc} — fail-closed to UNKNOWN (never SAFE)` (F1 catch-all, unchanged) |
| D6 | `eth_getLogs` returning a non-list (dict, string, int, `None`) | UNKNOWN | 3 | `eth_getLogs returned non-list: {logs!r}` (pre-existing, unchanged) |
| — | Well-formed log(s) only, healthy funding (control) | HEALTHY | 0 | — (unchanged) |
| — | Malformed log(s) + HALTED funding | HALTED_SHORTFALL | 2 | `{n} malformed log(s) in scan window — see eventScan.malformedLogs; funding verdict HALTED_SHORTFALL stands (already non-HEALTHY)` |
| — | Malformed log(s) + BRICKED funding | BRICKED_SURPLUS | 2 | Same pattern, verdict `BRICKED_SURPLUS` |
| — | Malformed log(s) + STALE run | STALE_OR_CHANGED | 3 | Same pattern, verdict `STALE_OR_CHANGED` |

Run-level D4 reason (HEALTHY demotion, quoted in `report["reasons"]`):

```
D4 fail-closed: {n} malformed log(s) in scan window — event evidence untrusted,
HEALTHY demoted to UNKNOWN (first: {first ≤3 malformed reasons, joined by "; "});
see eventScan.malformedLogs
```

### 2.1 Precedence (documented, not new)

`BRICKED/HALTED (2) > STORM (4, only when --storm-alert is enabled and the
storm is detected) > UNKNOWN/STALE (3) > HEALTHY (0)`.

The demotion applies **only in the SAFE direction**: HEALTHY → UNKNOWN. An
already-unsafe funding verdict (BRICKED/HALTED) or STALE_OR_CHANGED stands,
because it derives from the independently cross-checked `eth_call` reads
(`shortObserved` vs recomputed `E_p − D_live`, dual snapshots), not from
the logs — demoting it to UNKNOWN would mask a known-bad state and weaken
alerting (exit 2 → 3). This is the same precedence logic as F2 ("a storm
never masks a funding verdict") and is pinned by the pre-existing test
`test_halted_with_all_logs_malformed_stays_halted` (8.5.26 S4), which
passes unchanged under D4.

**Decision point for the owner (D4-literal alternative):** read strictly,
"D4: malformed event data → UNKNOWN" could mean *any* malformed log forces
UNKNOWN even when the funding verdict is HALTED/BRICKED. That reading
(Semantics A) is a one-line change — drop the `if report["verdict"] ==
"HEALTHY"` condition in `run()` — but it would mask a known halt/brick as
UNKNOWN (exit 2 → 3) and would require updating
`test_halted_with_all_logs_malformed_stays_halted`. The implemented
Semantics B (demote only HEALTHY) was chosen because D4's thrust is
"never SAFE", and BRICKED/HALTED are already non-SAFE. **The owner should
confirm B, or direct A.**

### 2.2 Interface observation — storm beats UNKNOWN (pre-existing, reported)

`main()` is byte-identical (see §3). Its existing precedence returns exit 4
whenever a storm is detected, unless the verdict is BRICKED/HALTED. So a
run that is UNKNOWN *because of malformed logs* **and** has a detected
storm exits **4**, with `verdict: "UNKNOWN"` still in the JSON report
(pinned by `test_storm_plus_malformed_exit_precedence_documented`). This is
the pre-existing `main()` behaviour for non-funding verdicts (STALE + storm
already exited 4 before D4). Per the task, this is **reported, not silently
changed**: if the owner wants UNKNOWN to beat STORM, `main()` needs a
one-line precedence change — a separate interface decision, NOT made here
(it would change F2 behaviour).

### 2.3 Deliberately unchanged

- **F2 storm behaviour:** malformed logs still never count as storm
  signals; storm counting, threshold, `--storm-alert` default-OFF, and
  exit 4 are untouched.
- **Keccak code:** `detector/keccak.py` byte-identical (S4-F1 fix is
  Sergeant 2's job in `~/workspace/8528-detector/`).
- **Case-insensitivity of topic0:** `"0X…"` / uppercase hex still decodes
  (pinned by `test_topic0_uppercase_hex_decodes`). D4 validates the
  32-byte *value*, not the spelling — case changes nothing about the
  value, so it is not a malformation.
- **`blockNumber` / `transactionHash`:** optional metadata recorded
  verbatim, never decode inputs; a nested value there is NOT malformed
  (rule (c) covers required *indexed* fields only).
- **Exit-code interface:** no new exit code; `main()` and the `EXIT_*`
  constants are byte-identical to baseline. UNKNOWN → 3 everywhere
  except the pre-existing storm-detected case in §2.2.

## 3. Source diff (minimal, scoped — `detector/gaspass_detector.py` only)

Full unified diff is 176 lines (`+`/`-` combined). Hunks:

1. **Module docstring** (+15 lines): D4 note — fail-closed log semantics,
   precedence statement.
2. **`TOPIC_TO_NAME` reverse map** (+5 lines): `{topic: name}` built from
   `EVENT_TOPICS`. An unknown `topic0` is now an explicit diagnostic
   instead of a `StopIteration` with an empty reason.
3. **`_is_topic_word(value)` helper** (+21 lines): True iff the value is a
   well-formed 32-byte `0x` word — exactly `"0x"` + 64 hex chars, prefix
   and digits case-insensitive, no odd-length padding, no short value
   accepted. Closes the S4-F2 gap.
4. **`scan_events()` per-entry decode** (rewrite of the validation block):
   - per-topic `_is_topic_word` validation (rule c);
   - unknown-`topic0` → `MalformedResponse` with the B1 diagnostic
     (rule b), replacing `next(...)` / `StopIteration`;
   - missing/extra indexed fields named per-field (rule c): which of
     `policyId` / `user` / `userOpHash` / `streamId` is missing;
   - data-length diagnostics naming expected words (rule a);
   - `SpendSettled` `user` decoded via strict `_decode_address`
     (non-zero padding rejected) instead of `topics[2][-40:]` string
     slicing (rule c — the slice turned `"0x34"` into `"0x0x34"`);
   - the `except (...)` tuple is unchanged; its comment now records rule
     (d): a decoder exception never becomes a decoded value.
5. **`run()` malformed block** (replaces the attention-only block): if
   `scan["malformed"]` is non-empty and the verdict is HEALTHY → verdict
   UNKNOWN + the D4 run-level reason; otherwise the funding verdict stands
   with a reason saying so. `status` untouched; `attention=True` as before;
   `eventScan.malformedLogs` still carries every entry + reason.

Nothing else in the detector changed. `keccak.py` identical.
`tests_adversarial/` identical. `main()`, `EXIT_*`, F2 storm code, F1
catch-all, `_defender_window` — all untouched.

## 4. New tests — `tests/test_d4_malformed_logs.py` (44 tests, all passing)

| Class | Rule | Tests | What each asserts |
|---|---|---|---|
| `TestD4RuleAMalformedData` | (a) | 9 | Truncated data at every length (0, 1, 2, 16, 31, 33, 64 bytes; ±1 byte; `SpendSettled` 0–4/6/10 words), non-hex / no-`0x` / empty data, wrong-typed data (int/`None`/bytes/float/bool/list/dict), 1 MiB data, CLI exit 3 — all UNKNOWN + diagnostic naming the fault |
| `TestD4RuleBUnknownSignature` | (b) | 6 | Random unknown `topic0`, one-hex-digit-off `topic0`, `SpendSettledAfterRevoke` topic, 10 unknown logs → 0 storm signals + UNKNOWN, reason never empty (regression pin for the pre-D4 `""` reason), CLI exit 3 |
| `TestD4RuleCMissingIndexedFields` | (c) | 11 | Missing `streamId`; missing each `SpendSettled` indexed field (1/2/3 topics); extra topics; short topics (1-byte, 31-byte, 33-byte) incl. short `streamId`; non-hex topic; non-zero-padded `user` topic; missing `topics`/`data` keys; empty `{}` log |
| `TestD4RuleDDecoderExceptions` | (d) | 6 | Non-object entries (int/`None`/str/list/bool/float/bytes); `topics` shape exceptions (incl. tuple); nested malformed RPC envelopes (5 variants); transport raising mid-scan → UNKNOWN; mixed good+bad window (good events still decode/count exactly, run UNKNOWN); sweep asserting no malformed input ever yields HEALTHY |
| `TestD4RuleEExitCode3` | (e) | 5 | CLI exit 3 for each malformed class; CLI exit 0 unchanged for well-formed HEALTHY; HALTED + malformed stays HALTED exit 2; BRICKED + malformed stays BRICKED exit 2; storm + malformed precedence documented (exit 4, verdict UNKNOWN in JSON) |
| `TestD4Mutations` | (a)–(d) | 8 | One mutation at a time on a well-formed log: flip one hex char of `topic0` (3 positions); data ±1 byte; drop each topic in turn; junk each topic; junk data (6 variants); controls — unmutated log decodes HEALTHY, uppercase `topic0` decodes HEALTHY, empty log list is HEALTHY |

Shared helper `_assert_unknown_with_diagnostic`: verdict UNKNOWN,
`attention=True`, exact malformed count, every reason non-empty (and
containing the expected substring where given), a `D4 fail-closed` reason
present, `status == "HEALTHY"` (funding classification from verified
reads preserved).

## 5. Full-suite re-run tally

Command (from the worktree root): `python3 -m unittest discover -s tests`

| Suite | Before D4 (copy, as found) | After D4 |
|---|---|---|
| `tests/` (test_detector, test_f1_fuzz, test_f2_storm, test_s4_adversarial, test_d4_malformed_logs) | 196 tests, **2 failures** (the S4 Keccak pins) | **240 tests, 2 failures** — the same 2 Keccak pins only |
| `tests_adversarial/` (85 tests, run separately) | 85 tests, **15 failures** | 85 tests, **8 failures** — D4 fixed 7 (see §6.3) |

The 2 remaining failures are the pre-existing S4-F1 Keccak pins
(`test_keccak_135_bytes`, `test_keccak_271_bytes`) — the vendored keccak is
wrong for inputs of length ≡ 135 (mod 136). That fix belongs to Sergeant 2
in `~/workspace/8528-detector/`; the 8.5.26 baseline detector still has the
bug by design, and `keccak.py` was deliberately left byte-identical here.
The 8 anvil integration tests run (foundry is installed at
`~/.foundry/bin`) and pass.

## 6. Pre-existing tests whose behaviour changed

### 6.1 Intended — updated to the D4 semantics (6 tests)

Each was pinning the superseded 8.5.25 design ("malformed logs are
attention, not a funding verdict"). Updated in the copy only, each with a
`D4 (8.5.28)` comment; the old assertions are recorded here, not hidden.

| Test | Before | After (D4) |
|---|---|---|
| `test_f1_fuzz.TestMalformedLogEntries.test_mixed_good_and_bad_logs` | verdict HEALTHY | verdict UNKNOWN (+ `D4 fail-closed` reason); good events still decode/count exactly |
| `test_f1_fuzz.TestMalformedLogEntries.test_oversized_log_list` | verdict HEALTHY (5,000 entries, 3,333 malformed) | verdict UNKNOWN; counts still exact |
| `test_f1_fuzz.TestRawHttpEnvelope.test_cli_int_log_entry_over_http` | exit 0 / HEALTHY | exit 3 / UNKNOWN |
| `test_s4_adversarial.TestS4StormBoundaries.test_malformed_logs_never_manufacture_storm_at_threshold_1` | CLI exit 0 | CLI exit 3 / UNKNOWN; storm assertions unchanged (count 0, not detected) |
| `test_s4_adversarial.TestS4MalformedRpcBeyondF1.test_2mib_log_data_is_malformed_not_crash` | verdict HEALTHY | verdict UNKNOWN (still malformed, still no crash) |
| `test_s4_adversarial.TestS4EventDecoding.test_short_topic_lengths_accepted_as_is_known_gap` → renamed `test_short_topic_lengths_now_malformed_d4` | malformed 0, decoded garbage (`policyId="0x12"`, `user="0x0x34"`) | malformed 1, decoded 0, UNKNOWN — **D4 rule (c) closes the S4-F2 gap** |

The `test_f1_fuzz.py` module docstring invariants 2 and 4 were also updated
with a "D4 SUPERSESSION" note recording that the old semantics are
superseded; the original wording is preserved in the note for traceability.

### 6.2 Regression found during the change — fixed, not shipped (1 test)

`test_s4_adversarial.TestS4EventDecoding.test_topic0_uppercase_hex_decodes`
failed after the first implementation: `_is_topic_word` required a
lowercase `"0x"` prefix, but the test uppercases the whole `topic0`
(including the prefix → `"0X…"`). **Classification: unintended
regression.** The safety-relevant property is the 32-byte value, not the
spelling, and the pre-existing design matched `topic0` case-insensitively
(`.lower()`). Fix: `_is_topic_word` accepts a case-insensitive prefix
(`value[:2].lower() != "0x"`). The test passes unchanged; no test was
edited to accommodate this.

### 6.3 Tests that now PASS because of D4 — no edits needed (7 tests, `tests_adversarial/`)

The original 8.5.25 adversarial suite (`TestExpectedFailCrashes`) asserted
the *desired* fail-closed behaviour; on the baseline 7 of its tests failed
because malformed logs yielded HEALTHY. Under D4 they pass as written:

- `test_f1_log_entry_is_none`, `test_f1_log_entry_is_string`,
  `test_f1_log_entry_is_int`, `test_f1_log_topics_is_int`,
  `test_f1_log_topic0_is_int` — all now UNKNOWN;
- `test_f1_crash_exit_code_is_not_usage_error` — now exit 3 / UNKNOWN;
- `test_f1b_topic_lengths_not_validated` — short topics now malformed.

The remaining 8 `tests_adversarial/` failures are byte-identical before and
after D4 (F2 storm exit, F3 unshipped events, F4 revoke not watched, F6
foreign policy, F7 mid divergence, F8 registry/streamController code
check ×2, F9 future timestamp) — pre-existing open findings, out of D4
scope, unaffected.

### 6.4 Tests that did NOT change

- `test_halted_with_all_logs_malformed_stays_halted` (S4) — HALTED +
  exit 2 stand under Semantics B (§2.1). No edit.
- All other malformed tests (F1 fuzz, S4 decoding, F2 storm, adversarial)
  assert only malformed counts / attention / `KNOWN_VERDICTS` membership —
  they pass unchanged.

## 7. Read-only verification (prototype)

- **RPC methods:** exactly the six reads — `eth_chainId`,
  `eth_blockNumber`, `eth_getBlockByNumber`, `eth_getCode`, `eth_call`,
  `eth_getLogs` (verified by the passing S4 read-only tests and by grep;
  no other `eth_*` string in the file).
- **Single `urlopen`:** exactly 1 occurrence, inside `RpcClient.call`
  (read path only).
- **Imports:** stdlib only (`argparse`, `json`, `sys`, `time`,
  `urllib.error`, `urllib.request`, `__future__`) + the in-repo `keccak`
  module. No new import added by D4.
- **No write/signer path:** no `eth_sendTransaction`,
  `eth_sendRawTransaction`, `eth_sign`, `personal_sign`, `private_key`,
  `eth_account`, `web3`, `requests`, `Account.from_key`,
  `send_transaction` anywhere outside the module docstring; no write
  identifier (`depositTo`, `rebaselineDeposit`, `resetCircuitBreaker`,
  `unpause`, `sign`, `signer`) appears as a code identifier. (The words
  `depositTo` / `rebaselineDeposit` occur only inside the pre-existing
  printed operator-steps *strings* in the recovery plan, as before.)
- **No dangerous calls:** no `open`, `eval`, `exec`, `system`, `popen`,
  `check_output` in the detector.

## 8. Zero unsafe-to-SAFE verification

- Every D4 test that feeds a malformed input asserts verdict UNKNOWN
  (never HEALTHY/SAFE) and, where the CLI is used, exit 3 (never 0).
- `TestD4RuleDDecoderExceptions.test_no_malformed_input_ever_yields_healthy`
  sweeps all malformed classes and asserts `verdict != HEALTHY` and
  `verdict == UNKNOWN` for each.
- The pre-change probe (healthy funding + truncated-data log / unknown
  `topic0` / short topics) reported HEALTHY in all three cases; after the
  change the same probe reports UNKNOWN with explicit diagnostics in all
  three, and the short-topic case decodes **0** events (was 1 garbage
  decode: `policyId='0x12'`, `user='0x0x34'`).
- No stop condition fired: no unsafe state was classified SAFE; no
  write-capable path appeared; no production file was modified.

## 9. Baseline / isolation verification

- `~/workspace/8526-detector/` — SHA-256 of every file under
  `detector/`, `tests/`, `tests_adversarial/` verified **byte-identical
  before and after** (hash lists `/tmp/d4_baseline_hashes.txt` vs
  after-run). The `tests_adversarial/` baseline run was done with
  `PYTHONDONTWRITEBYTECODE=1` so no `__pycache__` was written into it.
- `~/workspace/8528-detector/` (Sergeant 2's D2 tree) — appeared during
  this run (created concurrently by Sergeant 2); **no writes were made to
  it by this sergeant** (no command in this session targeted it).
- `~/workspace/pharos-gaspass/` — never touched.
- The copy was verified to reproduce baseline behaviour first: full suite
  196 tests / 2 failures (the Keccak pins), identical to the baseline run.

## 10. Open items / decisions needed (for the owner / coordinator)

1. **Semantics A vs B (§2.1):** confirm the implemented Semantics B
   (demote only HEALTHY; BRICKED/HALTED/STALE stand) or direct Semantics A
   (any malformed log → UNKNOWN even when halted/bricked). One-line change
   either way; A would mask a known halt/brick as UNKNOWN.
2. **Storm-beats-UNKNOWN precedence (§2.2):** a malformed-log UNKNOWN run
   with a detected storm exits 4 (pre-existing `main()` precedence). If the
   owner wants UNKNOWN to beat STORM, that is a separate one-line `main()`
   change — not made here.
3. **F4 stays open:** `SpendSettledAfterRevoke` is now UNKNOWN/ignored
   with an explicit diagnostic instead of a silent empty-reason malformed
   entry, but it is still **not watched/counted**. Watching it is a
   separate decision (F4).
4. **Terse KeyError diagnostics (A5/C6):** a missing `topics`/`data` key
   records the reason as just `'topics'` / `'data'`. It names the missing
   key, but a fuller sentence would be friendlier; left as pre-existing
   F1 behaviour to keep the diff minimal.
5. **Nothing is closed by this report.** D4 is prototyped here; closure is
   the owner's decision after the coordinator's independent verification.
   The S4-F1 Keccak pins (2 failures) remain open for Sergeant 2.
