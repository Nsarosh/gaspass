# GasPass Phase 8.5.20 — Sergeant 3 Report: Ship-Gate Verification

**Role:** Sergeant 3 (ship-gate verification), Phase 8.5.20 Independent
Security Review & Ship-Gate Verification.
**Scope:** READ-ONLY audit. No production contract modified, no merge,
no commit, no deploy, no live transaction, no PHRS, $0 budget.
**Audited baseline:** `46de9a1` (Phase 8.5.18). Design under audit: Phase
8.5.19 D2-C / D2-R prototypes — D2-C commit `c2cc9bc`
(`~/workspace/8519-d2c/`), D2-R uncommitted (`~/workspace/8519-d2r/`),
combined uncommitted (`~/workspace/8519-combined/`), harness
(`~/workspace/8519-s3/`). Master HEAD `55556f5` verified to differ from
`46de9a1` by **documentation only** (6 `.md` files, 0 contract/script/
SDK changes) — the shipped tree is still the 8.5.18 tree.
**Date:** 2026-12-08. Foundry 1.10.1 (`~/.foundry/bin`, not on PATH).

## Executive summary

**Verdict: NO SHIP GATE IS CLOSED by this audit alone. All 8 gates
remain OPEN, but none failed on mechanism — every measured number
reproduces the 8.5.19 claims exactly, and the one substantive
re-enumeration I was assigned (B2-9r over the D2 trees) comes back
CLEAN on its first count.**

What I independently re-measured (my own runs, not carried numbers):

| Check | Result | vs 8.5.19 claim |
|---|---|---|
| Sizes, all 4 trees (paymaster / lib / reservation) | 24,562 / 21,188–21,369 / 10,876–11,154 B | EXACT match on every tree |
| Paymaster 14 B EIP-170 margin | Preserved on every tree (+0 B) | Confirmed |
| Combined full suite | **900 passed / 32 failed / 2 skipped** (934, 66 suites, 419 s) | EXACT match; all 32 failures accounted for |
| Combined C1 worst case | Pause 619,806 (30,194 headroom); revoke-opReverted 619,591 | EXACT match |
| Worst C1 overall | D2-R-tree revoke opReverted **624,399** (25,601 headroom) | EXACT match |
| C2 validation M2 | **289,426** on all three design trees (10,574 headroom) | EXACT match |
| SDK vitest | **142/142, 11 files**, exit 0 | Confirmed |
| Mutation (secondary cancel selector swapped) | Caught by **4 independent tests** | New evidence |

What blocks shipping is process/owner work, not mechanism:

1. **Gates 1–2 (owner overturns) — OPEN.** No owner decision recorded.
   Not mine to make; I do not overturn R-1 or Defect-1 part (2).
2. **Gate 3 (B2-9r) — OPEN, count 1 of 2 banked.** My fresh
   re-enumeration over the D2 trees is CLEAN (no new funding channel in
   any of the 5 new transitions — §1). But B2-9r PROVEN requires **two
   consecutive clean re-enumerations** by the project's own rule; this
   is the first. A second, post-merge, independent re-enumeration is
   still required. Verdict for the D2 trees: **CONDITIONAL**.
3. **Gate 4 (detector C4) — OPEN, and C4 as specified is INSUFFICIENT**
   (new finding S3-8520-F1, MEDIUM). The detector script is a
   point-in-time `view` reader with no log-reading path at all; adding
   event names to it cannot monitor events. A log-scanning monitor is
   needed, not a script edit.
4. **Gate 5 (pin updates) — OPEN.** All 23 reversed pins still fail on
   the combined tree; none updated.
5. **Gate 6 (SDK ABI regen) — OPEN, and regen as specified cannot work
   by re-running the generators** (new finding S3-8520-F2, MEDIUM).
   The generators read only the paymaster/registry artifacts, whose
   ABIs never contain library-declared events — even the *shipped*
   D2-P pause event is absent from the SDK today. The generator must
   be extended to merge lib-artifact event fragments (or hand-written
   fragments added, as `SPEND_SETTLED_EVENT` already is).
6. **Gate 7 (stale comment + `actualGasCost` hygiene) — OPEN.** The
   S3F4 comment is still present at `SponsorshipReservation.sol:635`;
   `actualGasCost` is still in `debitStream`'s signature, unused on
   the cancelled path.
7. **Gate 8 (final full-suite + SDK re-run on the merged tree) —
   OPEN.** No merged tree exists (nothing merged); the merged tree is
   defined as combined + pin updates. My runs are on the prototype
   combined tree.
8. **No CI size tripwire exists** (new finding S3-8520-F4, LOW): there
   is no `.github` directory at all. The 24,400 B tripwire recommended
   since 8.5.19 is unimplemented; the 14 B margin is guarded only by
   a cliff test.
9. **Residuals carried, not fixed:** S3F1 HIGH (stipend-burn drain,
   re-measured 141,060 gas combined / 141,138 D2-C), S3F2 MEDIUM
   (silent zero-accrued settle, reproduced), S3F3 MEDIUM (redirection,
   bounded + visible). R-23's closure stays conditional on the
   honest-controller assumption; I do not assume owner acceptance of
   S3F1.

F-S1-1 (a) explicit owner decision: **intact, all 6 conditions
unviolated** — zero new functions in either design diff (§1.4), no new
entry point, no privileged adopt-surplus/unbrick function, no new
withdrawal path, no new value-moving primitive.

---

## 1. B2-9r channel re-enumeration over the D2 design trees

### 1.1 Method and scope

B2-9r (Closer 15, `PHASE_8_5_17_S3_REPORT.md` §1) is the claim that
the funding-channel inventory is complete: every external/public
function, every value-moving primitive, every external call on the
validation/postOp hot paths, and the registry/NFT/shared-operator/
reservation/entitlement channels were enumerated from source and
compared against CH-1–CH-51 + N1–N15. It was PROVEN for the `46de9a1`
tree (count 2 of 2) and explicitly does **not** extend to the D2
trees. The 8.5.19 adversarial report (§7g) defined the
re-enumeration scope as the 5 new transitions below; I re-derived the
scope independently from the code diff rather than trusting that
list, and it matches exactly:

- `git diff 46de9a1 -- contracts/` in the combined worktree touches
  **exactly 2 files**: `contracts/GasPassPaymasterLib.sol`
  (+149/−? lines) and `contracts/SponsorshipReservation.sol` (+46/−?
  lines). Paymaster, registry, stream controller, defender, NFT
  untouched.
- The diff adds **zero** `function` / `receive` / `fallback`
  definitions (verified by grep over the diff) and **zero** new
  `error` declarations. Function count in the lib is 79 on both the
  baseline and combined trees. No new entry point exists to
  enumerate.
- Value-moving primitives, direct grep over `contracts/` on the
  combined tree: exactly **one** `.call{value:}` —
  `GasPassPaymaster.sol:1902`, owner-only `nonReentrant`
  `withdrawNative`, recipient `custodyRecipient()` only (same site
  Closer 15 inventoried; line shifted by 8.5.18 additions). **Zero**
  `delegatecall`, **zero** `selfdestruct`, **zero** `.transfer(`,
  **zero** `.send(`, **zero** `tx.origin`.
- Selectors re-verified independently with `cast keccak` (not carried
  from the 8.5.19 report):
  `StreamIsCancelled()` → `0xa209a345…`, `CallerNotPolicyPaymaster
  (address,bytes32)` → `0x74ce0695…`, `StreamIsPaused()` →
  `0xe7d84919…`; event topics `StreamCancelledFallbackToBase
  (bytes32,uint256)` → `0x38e50b68…`, `StreamSpenderRevokedFallback
  ToBase(bytes32,uint256)` → `0xf5635154…`. All match the claimed
  constants (`GasPassPaymasterLib.sol:968–970`) and topics.

### 1.2 Per-transition table

Line references are to the combined worktree
(`~/workspace/8519-combined/`).

| # | Transition (location) | What changes | Funding-channel check | Channel? |
|---|---|---|---|---|
| T1 | `debitStream` PRIMARY cancel branch — `GasPassPaymasterLib.sol:1004–1008`: `isStreamCancelled` read true → `emit StreamCancelledFallbackToBase(streamId, settledCost); return 0;` | A stream cancelled between validation and postOp settles base-only instead of reverting `StreamDebitFailed`. Reverses R-1 (lib leg). | No new value movement. `return 0` means `streamPortion = 0`; the caller charges the **full `settledCost` to the base ledger**, which already admitted the full worst-case cost at validation (check 9). The funding ledger records the charge, so `SHORT_obs` does not move. The event is emitted via DELEGATECALL (attributed to the paymaster, no value). Per-user quota overrun bounded by one `maxSpendPerTx` per in-flight op (R-1-C1..C7 replacement invariants). Narrowness verified in code: `_boundStreamId` (`GasPassPaymaster.sol:3241–3259`) pins `bytes32(0)` for a stream inactive at validation, so a pre-validation-cancelled stream never reaches this branch. | **No** |
| T2 | `debitStream` SECONDARY cancel branch — `GasPassPaymasterLib.sol:1057–1061`: catch, `sel == STREAM_IS_CANCELLED_SELECTOR (0xa209a345)` → same event, `return 0` | Closes the read-failure/lie drain (S3R13): if the postOp `isStreamCancelled` read failed or lied, a cancelled stream reaching `spendFromStream` reverts with the exact selector and falls back. | Same accounting as T1 — no new source or sink; the same `settledCost` is charged to the same base ledger and recorded. Narrowness verified: the pinned stream id was non-zero at validation (T1's pinning proof), and `_requireStreamWiring` (`GasPassPaymasterLib.sol:1517–1529`) denies a never-authorized stream at validation, so this selector can only fire for a stream live-and-authorized at validation and cancelled after. Residual: a malicious controller could *fabricate* this selector to force a fallback — but that is the S3F3 class (misbehaving-controller redirection, visible via the event, bounded by sponsor budget), already inventoried for D2-P pause; it extends an existing channel class, it does not create a new one. | **No** |
| T3 | `debitStream` revoke branch — `GasPassPaymasterLib.sol:1064–1070`: catch, `sel == CALLER_NOT_POLICY_PAYMASTER_SELECTOR (0x74ce0695)` → `emit StreamSpenderRevokedFallbackToBase(streamId, settledCost); return 0;` | A stream whose spender was revoked between validation and postOp falls back to base instead of reverting. Reverses Defect-1 part (2). | Same accounting as T1/T2. Narrowness verified: validation's `_streamWiringStatus` (`GasPassPaymasterLib.sol:2138–2146`) reads `authorizedSpenders(paymaster)` and returns `SpenderNotAuthorized` → validation reverts `StreamSpenderNotAuthorized` for a never-authorized stream, so T3 can only fire for a stream authorized at validation and revoked after. One widening to note: an owner re-link (`setStream`, owner-only, frozen while funded per Change-8) to a stream whose spender is not the paymaster would also hit this branch at postOp — owner privilege, base-budget-bounded, event-visible; same class as the D2-P pause equivalent, not a new channel. | **No** |
| T4 | `SponsorshipReservation.settle` — `SponsorshipReservation.sol:686–714`: the R-1 defence-in-depth block (read `isStreamCancelled`, revert `ReservationStreamCancelled`) **removed**; settle now reconciles a reservation whose stream is cancelled (Pending/Reserved → Settled, hold released, settled amount recorded). | Removes the liveness block that stranded cancelled-stream reservations Pending with quota committed. Reverses the second R-1 defence. | No new value movement. `settle` never debits the stream — it only releases the reservation's hold (`reservedAmount`) and records `settledAmount`; the hold accounting is symmetric (reserve +amount, settle −reserved). Caller gate **unchanged and runs first** (`:683`, `CallerNotPaymaster` unless registry paymaster or stored paymaster); status gate unchanged (double-settle still reverts `InvalidReservationStatus`). The reserve-against-cancelled-stream check is **kept** (`_availableForReservation`, `:958`, still reverts `ReservationStreamCancelled`) — so the `ReservationStreamCancelled` error declaration (`:387`) is NOT dead, correcting a possible misreading. No direct caller can newly settle: the gate that blocked them never was the cancelled-stream check. | **No** |
| T5 | Combined-tree catch restructure — `GasPassPaymasterLib.sol:1037–1076`: single `if (reason.length >= 4)` + single `bytes4 sel` read, three selector branches (pause / cancel / revoke); default still `revert StreamDebitFailed(streamId, streamPortion)`. | Shared dispatch for the three fallbacks (saves bytes/gas vs three separate length checks). | Behaviour-preserving except for T2/T3 themselves. `reason.length < 4` → falls through to the same revert as before; unknown selector ≥ 4 bytes → falls through all three branches to the same revert. No value path added, removed, or re-routed. | **No** |

### 1.3 Verdict: B2-9r over the D2 trees — CONDITIONAL (count 1 of 2)

**No new funding channel was found in any of the 5 new transitions.
No previously inventoried channel changed its source, sink, or
privilege. No new entry point, no new value primitive, no new
withdrawal/deposit path.**

However, B2-9r PROVEN requires **two consecutive clean
re-enumerations** (the Closer 14 + Closer 15 rule that moved B2-9r
NP→P). This audit is the **first** clean re-enumeration over the D2
trees — 8.5.19 explicitly did not perform one. A single clean count
does not satisfy the project's own rule. I therefore record:

- **B2-9r (D2 trees): CONDITIONAL — count 1 of 2.** The second
  consecutive clean re-enumeration must be performed post-merge, over
  the merged tree (combined + pin updates), by an independent closer.
  Until then the letter stays unproven for the shipped tree.
- **Gate 3 status: OPEN** (first count banked, second count pending).
  This is a process residual, not a mechanism objection: nothing in
  §1.2 gives a second enumerator anything to find, but the rule
  requires the second enumeration to be *done*, not merely expected
  to be clean.

Caveats, stated plainly: (i) this enumeration covers the D2 *delta*
only, against the Closer 15 inventory for the rest of the tree — it is
not a from-scratch full re-enumeration of CH-1–CH-51 + N1–N15, which
is the closer's job post-merge; (ii) the narrowness arguments in T2/T3
rest on validation-time gates (`_boundStreamId`, `_requireStreamWiring`)
that are unchanged by the designs — I read them, I did not re-prove
them; (iii) S3F1 (stipend-burn) is a known channel-shaped residual
that sits *outside* these 5 transitions and is carried, not closed,
by this verdict.

---

## 2. Detector C4 verification

### 2.1 What C4 requires

Gate 4 (`PHASE_8_5_19_FINAL_RECOMMENDATION.md` §4): add
`StreamCancelledFallbackToBase` (D2-C) and
`StreamSpenderRevokedFallbackToBase` (D2-R) to the detector, plus the
S3F2 key `SpendSettled(streamPortion == 0)`.

### 2.2 Current state — NOT DONE (verified)

- `scripts/DetectBrickedPaymaster.s.sol` (read in full, main repo):
  contains **zero** references to either new event, to
  `StreamPausedFallbackToBase`, or to `SpendSettled`. Grep over
  `scripts/` and `tests/regression/Phase8511BrickDetector.t.sol`
  returns no matches.
- The detector is a point-in-time **state reader**: `run()` is
  `external view`, reads `shortObserved()` / `FUNDING_DELTA()` /
  `FUNDING_HALT_BOUND()` / `expectedDeposit()` / `getDeposit()` /
  `boundPolicyId()` / `paused()` from the paymaster and classifies
  `SHORT_obs` against `[−δ, H_halt]`. It has **no log-reading path
  whatsoever** — zero occurrences of `getLogs` / `eth_getLogs` /
  `recordLogs` anywhere in `scripts/`.

### 2.3 Is C4 as specified sufficient? NO — finding S3-8520-F1 (MEDIUM)

C4 as worded ("add both new fallback events to the detector") cannot
be implemented by editing this script: a `view` forge script cannot
query historical event logs, and the script's classification input is
a state value, not a log stream. Adding event *definitions* to the
file would be dead code — nothing would ever observe an emission.

What C4 actually needs (minimum sufficient form):

1. **A log-scanning monitor, separate from the state script** —
   e.g. a cron that polls `eth_getLogs` for the three fallback
   topics on the paymaster address (pause `StreamPausedFallbackToBase`
   — already shipped and equally unwatched — plus the two new
   topics), or an SDK-side `getLogs` poller reusing the
   `SPEND_SETTLED_EVENT` pattern in `sdk/src/status.ts:62`.
2. **Topic list (cast-verified by me, §1.1):**
   `StreamPausedFallbackToBase` (existing, topic from the lib
   artifact), `StreamCancelledFallbackToBase` `0x38e50b68…`,
   `StreamSpenderRevokedFallbackToBase` `0xf5635154…`.
3. **The S3F2 key** — `SpendSettled` with `streamPortion == 0` — needs
   **no ABI change**: `sdk/src/status.ts` already decodes
   `streamPortion` (lines 62, 187) and `app/src/adapter.ts` already
   consumes `SpendSettled` logs. It needs a *query*: a monitor that
   flags zero-`streamPortion` settlements. Note the S3F2 key is
   inherently noisy — a legitimately base-only op (no stream linked,
   or stream pinned `bytes32(0)` at validation) also settles with
   `streamPortion == 0` — so the key must be correlated with the
   pinned stream id (non-zero pin + zero portion = fallback/silent
   settle), not alerted on raw.
4. **Alerting semantics**: fallback events are *expected* under
   attack (they are the system working as designed) — the monitor
   should count/rate them per policy, not page on first sight; a
   sustained rate is the signal of a malicious controller (S3F3) or
   a stream-owner griefing campaign.

**Gate 4 status: OPEN.** Nothing has been added, and the specified
form of the work is underspecified — the coordinator should restate
C4 as "ship a log-scanning fallback monitor (topics + S3F2 key) with
rate-based alerting" before it can be marked done.

---

## 3. SDK regeneration requirements

### 3.1 What the designs change in the ABI surface

From the contracts diff (§1.1): **two new event fragments** (in the
*library* artifact only) and **three internal selector constants**.
No new external/public function (no new function selector), no new
custom error, no changed function signature, no changed event
signature (`SpendSettled` is untouched — still 8 fields).

So the ABI-surface delta is exactly:

| Item | Location after `forge build` | In SDK today? |
|---|---|---|
| `StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount)` | `out/GasPassPaymasterLib.sol/GasPassPaymasterLib.json` (lib artifact) | No |
| `StreamSpenderRevokedFallbackToBase(bytes32 indexed streamId, uint256 amount)` | Same lib artifact | No |
| Any new function selector / error | — (none exist) | N/A |
| `SpendSettled` (S3F2 key source) | Paymaster artifact; already decoded in `sdk/src/status.ts:62` | Yes — no change needed |

### 3.2 Regen as specified cannot work — finding S3-8520-F2 (MEDIUM)

I read all three generators. None of them can emit the new events,
even if re-run after a fresh `forge build`:

- `sdk/scripts/generate-abis.mjs` reads **only**
  `out/GasPassRegistry.sol` (full ABI) and
  `out/GasPassPaymaster.sol` (**errors only**). Events are never
  copied.
- `sdk/scripts/generate-inspection-abis.mjs` reads the full
  `GasPassPaymaster` artifact — but the paymaster artifact's ABI
  does **not contain library-declared events**. Verified against the
  baseline `out/` in the main repo: paymaster artifact has 30 events
  (`SpendSettled`, `SpendSettledAfterRevoke`, …) and **no**
  `*FallbackToBase`; the lib artifact has 8 events **including the
  shipped `StreamPausedFallbackToBase`**.
- Consequence: **even the already-shipped D2-P pause event is absent
  from every generated SDK ABI today.** Re-running `npm run
  generate:abis` / `generate:inspection-abis` after merge will
  produce byte-identical output for the events and silently "pass"
  while the SDK stays blind to all three fallback events.

What must actually be done for gate 6:

1. **Extend a generator** to merge event fragments from
   `out/GasPassPaymasterLib.sol/GasPassPaymasterLib.json` into the
   generated inspection ABI (preferred — keeps the "never hand-write
   ABIs" rule in `generate-abis.mjs`'s header), **or**
2. **Add hand-written `parseAbiItem` fragments** for the three
   fallback events in `sdk/src/status.ts` next to
   `SPEND_SETTLED_EVENT` (precedent exists and the vitest suite
   decodes a real log against that fragment, so drift fails loudly).
3. **Add a consumer**: a monitor/status function that queries the
   fallback topics per paymaster (feeds gate 4's log scanner; the
   SDK's `getLogs` pattern in `status.ts:166` is the template) — an
   ABI entry with no reader is the same gap in a different file.
4. **Re-run vitest** after the change (142/142 is the bar; my run
   below is the pre-change baseline).

### 3.3 What breaks if it is not done

- **Nothing on-chain and no funds at risk.** The paymaster does not
  read the SDK; settlement, fallback, and ledger recording are
  unaffected.
- **Monitoring blindness (the real breakage):** the SDK/dashboard
  cannot decode or display fallback events; an operator watching via
  the SDK would see only the `SpendSettled` split (streamPortion 0,
  basePortion full) with no explanation of *why*. A sustained
  cancel/revoke fallback campaign (S3F3) would be invisible as a
  *cause* and visible only as unexplained base spend.
- **S3F2 key unaffected:** `SpendSettled(streamPortion == 0)` needs
  no regen (decoding already exists); only the monitor query is
  missing.
- **`app/` likewise:** `app/src/adapter.ts` consumes `SpendSettled`
  only; no fallback-event handling exists there either (grep
  confirmed). App changes are a follow-on, not a gate-6 blocker.

**Gate 6 status: OPEN.** Nothing regenerated (verified: zero
references to either new event in `sdk/` or `app/`), and the
specified action ("regen") is insufficient as written — the
generator extension (or hand-written fragments) is the actual work.

---

## 4. Bytecode-size verification (measured by me)

Method: `forge build --sizes` (Foundry 1.10.1) in each worktree;
baseline = `~/workspace/8519-s3/` (contracts at `46de9a1`).

| Contract | Baseline 46de9a1 | D2-C only (c2cc9bc) | D2-R only | Combined | Δ combined |
|---|---|---|---|---|---|
| GasPassPaymaster | 24,562 | 24,562 | 24,562 | **24,562** | **+0** |
| GasPassPaymasterLib | 21,188 | 21,317 | 21,263 | **21,369** | **+181** |
| SponsorshipReservation | 11,154 | 10,876 | 11,154 | **10,876** | **−278** |
| GasPassRegistry | 16,937 | 16,937 | 16,937 | 16,937 | +0 |
| GasStreamController | 5,947 | 5,947 | 5,947 | 5,947 | +0 |
| SelfDefendingController | 10,893 | 10,893 | 10,893 | 10,893 | +0 |

Headroom (EIP-170 limit 24,576 B): paymaster **14 B on every tree —
claim verified exactly**. Lib headroom on combined: 3,207 B.
Combined lib (+181 B) is cheaper than the sum of the parts
(+129 + 75 = +204 B) — the shared `if (reason.length >= 4)` dispatch
(T5) saves 23 B; reproduced by my builds, not carried.

Assessment of the size strategy (from 8.5.19 §2):

- **Paymaster thin dispatcher (+0 B rule): HOLDS.** All new logic
  lives in the lib/reservation; the paymaster was not touched. The
  rule is enforced by construction, and my diff confirms zero
  paymaster bytes changed.
- **Lib as pressure valve: HOLDS, with 3,207 B remaining.** At
  ~75–129 B per fallback branch the lib absorbs ~25 more such
  branches before its own limit binds. Not a blank cheque (deployment
  gas), but not the binding constraint.
- **Deletion offsets count: CONFIRMED.** D2-C's reservation change
  removes 278 B (revert block + error path + the
  `isStreamCancelled` external call). The −278 B is real and measured.
- **CI tripwire at 24,400 B: NOT IMPLEMENTED** (S3-8520-F4, LOW).
  There is **no `.github` directory** in the repo at all, and no size
  assertion in `foundry.toml` or `tests/` (grep for `24576` /
  `24,400` finds nothing outside docs). The 14 B margin is guarded
  only by the cliff test (`forge build --sizes` failing the deploy
  if the paymaster exceeds 24,576 B). Margin history 66 → 19 → 14 B
  across 8.5.9 → 8.5.15 with no early warning remains unaddressed.
  Any future paymaster-byte change still forces a structural decision
  first — there is no margin left to borrow against.

---

## 5. Gas-floor regression (measured by me)

Floors (unchanged, never lowered): postOp **650,000 gas**,
validation **300,000 gas**. Rig: S3 adversarial gas harness
(`Phase8519S3AdversarialGasTest`), burning-defender worst-case unit,
etched real EntryPoint v0.7.0. Command (each tree):
`forge test --match-contract "Phase8519S3AdversarialGasTest" -vv`.

### 5.1 C1 — worst-case postOp (burning defender + fallback)

| Case | D2-C tree | D2-R tree | Combined tree | Floor | Headroom (combined) |
|---|---|---|---|---|---|
| C1-revoke, opSucceeded (S3G1) | — | 586,543 | **581,735** | 650,000 | 68,265 |
| C1-revoke, opReverted (S3G2) — binding overall | — | **624,399** | 619,591 | 650,000 | 30,409 |
| C1-cancel, opReverted (S3G3) | 599,990 | — | **599,990** | 650,000 | 50,010 |
| C1-pause, opReverted (S3G4) — binding on combined | 619,809 | 624,664 | **619,806** | 650,000 | 30,194 |
| C1-revoke+pause, opReverted (S3G5) | — | 624,411 | **619,603** | 650,000 | 30,397 |
| Direct revoke fallback, opSucceeded (S3G6) | — | 505,819 | 505,869 | 650,000 | — |
| Direct revoke fallback, opReverted (S3G6) | — | 518,326 | 518,376 | 650,000 | — |

Every number above is my own run's log line (e.g. combined:
`S3G2 postOp BURNING defender + REVOKED fallback (opReverted):
619591`; `S3G4 … PAUSED fallback (opReverted): 619806`). **All
values match the 8.5.19 claims exactly, on every tree.** Worst case
across all trees remains the D2-R-tree revoke opReverted at 624,399
(25,601 headroom); worst on the combined tree is pause at 619,806
(30,194 headroom). The combined tree is cheaper than the D2-R-only
tree on revoke/pause (−4,808 gas) because of the shared catch
restructure (T5) and the reservation `settle` no longer calling
`isStreamCancelled` — reproduced, not assumed.

**700k floor: NOT required (5th ruling, concurring).** Every C1
variant on every tree fits 650k with ≥ 25,601 headroom. The
forge-direct 688,393 window+burning-defender figure (Closer 14)
remains a cold-access artifact measuring failed settlements, not a
C1 case; it does not change the floor verdict.

### 5.2 C2 — worst-case validation (M2)

Measured M2 (log line `S3-C1 validate worst-case (M2): 289426`):

| Tree | M2 | Floor | Headroom |
|---|---|---|---|
| D2-C only | 289,426 | 300,000 | 10,574 (3.5%) |
| D2-R only | 289,426 | 300,000 | 10,574 |
| Combined | **289,426** | 300,000 | **10,574** |

**Passes on every tree, exactly as claimed.** One observation that
strengthens the 8.5.19 reading: the D2-R-only tree prints the *same*
289,426 although D2-R touches **no validation code at all** — so the
+7,961 vs the 281,465 baseline figure is fixture-driven (the S3
harness fixture is heavier than the baseline M2 fixture), not caused
by either design. The headroom is nevertheless the thinnest
validation margin in the system (3.5%): any future validation-path
change must re-measure M2 first, and the unpinned warming dependency
(Closer 15 C15-4) still applies — the real-EP window tests must be
re-run on any validation-path change.

### 5.3 Stipend-burn residual (S3F1, carried)

`S3M1 reverted postOp gas`: **141,060** (combined and D2-R trees),
**141,138** (D2-C tree) — exact match with 8.5.19. The per-op drain
lower bound is unchanged; S3F1 persists on every tree.

---

## 6. Combined-tree regression + mutation testing

### 6.1 Combined full suite (my run)

Command: `cd ~/workspace/8519-combined && forge test`
(log: `/tmp/s3_8520_combined_full.log`).

```
Ran 66 test suites in 419.37s (613.48s CPU time):
900 tests passed, 32 failed, 2 skipped (934 total tests)
```

**Exact match with the 8.5.19 claim (900/32/2).** All 32 failures
are accounted for — no unexpected failure:

| Group | Count | Failures |
|---|---|---|
| D2-C reversed pins (S1's 21) | 21 | 6× `r1_*` (`RemediationR1Test`); 2× `oe1_*` (`Phase858Sergeant1Test`); `test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney`; `test_adv_stream_cancelledMidFlightPostOpReverts`; `test_race_cancelBetweenReserveAndSettleRevertsPostOp`; `test_p84_postOp_revertAndRetry_cancelledStream`; `test_xf_s4b_cancelBeforeValidationSettlesBaseOnlyReservationStaysReserved`; `test_t4ext_streamCancelledPostOpRevertsDirectly`; `test_t8_cancelledStreamPostOpReverts`; `test_f1_revertedPostOpLeavesNoPartialSettlement`; 4× base-contract V-pins (V1, V7a, V7b, V9a in `Phase8518R23PauseFixTest`) |
| D2-R reversed pins (Defect-1 part (2)) | 2 | `test_stream_revokingSpenderFallsBackToBase`, `test_regression_stream_revokedSpenderPostOpReverts` |
| Inherited duplicates (V-pins re-run under inheriting contracts) | 8 | V1, V7a, V7b, V9a × 2 extra contracts (`Phase8519D2RRevokeFixTest`, `Phase8519S3AdversarialTest`) |
| R6 residual pin | 1 | `test_R6_revokePlusCancel_stillDrains_residualPin` — fails because the victim **succeeds**; this failure is the proof R6 closes |

Arithmetic: 21 + 2 + 8 + 1 = **32**. ✓ No previously-passing test
newly fails. (Failure reason strings confirm the mechanism: the
revert-expecting pins fail with "next call did not revert as
expected" because the op now settles; the drain pins fail with
"victim op must report success=false" because the victim succeeds.)

Harness-only, clean combined tree (same filter as the mutant run,
§6.2): **43 passed / 4 failed** — the 4 failures are exactly the
inherited drain pins V1/V7a/V7b/V9a in `Phase8519S3AdversarialTest`,
failing because the drain is closed. S3 adversarial 26/26 secure
outcomes pass; S3 gas 14/14 pass (§5).

### 6.2 Mutation testing (my run, in a scratch copy)

Mutant copy: `/tmp/8520-s3-mutant` (a `cp -a` of the combined
worktree; the combined worktree itself was **not** modified).
**Mutation M1 — secondary cancel branch killed:** line 1057,
`if (sel == STREAM_IS_CANCELLED_SELECTOR)` → `if (sel ==
STREAM_IS_PAUSED_SELECTOR)`. The pause selector is already consumed
by the earlier branch, so the secondary cancel branch becomes dead:
a `StreamIsCancelled`-selector revert now falls through to
`StreamDebitFailed`.

Result, same harness filter as §6.1:

```
# Mutant:
Encountered 3 failing tests in ...:Phase8519S3AdversarialGasTest
[FAIL: StreamDebitFailed(...)] test_S3M2_alwaysCancelledController_redirectsAllSpendToBase()
[FAIL: StreamDebitFailed(...)] test_S3M5_lieCancelledWithAccrued_secondaryBranchCatchesIt()
[FAIL: StreamDebitFailed(...)] test_S3M6_redirectionBoundedBySponsorBudget()
Encountered 4 failing tests in ...:Phase8519S3AdversarialTest
[FAIL] test_V1_cancelInBundle_drainReproduced()  (inherited drain pin — expected)
[FAIL] test_V7a_...  (expected)  [FAIL] test_V7b_...  (expected)  [FAIL] test_V9a_...  (expected)
Encountered a total of 7 failing tests, 40 tests succeeded
```

vs clean combined on the same filter: **43 passed / 4 failed**
(only the 4 expected drain pins). The mutation is therefore caught
by **3 newly failing tests** (S3M2, S3M5, S3M6 — all
secondary-branch-dependent; S3M5 is the direct test of the branch).

Second signal, D2-C test file on the mutant:

```
# Mutant, forge test --match-contract "Phase8519D2C":
[FAIL: victim must succeed] test_D2C_S3R13_cancelledReadFails_stillSettles()
Encountered a total of 1 failing tests, 16 tests succeeded
```

**Mutation M1 is caught by 4 independent tests** (S3M2, S3M5,
S3M6, `test_D2C_S3R13_cancelledReadFails_stillSettles`). The
secondary cancel branch is genuinely load-bearing and genuinely
tested — removing it reopens the S3R13 read-failure drain
(`StreamDebitFailed` on the victim op). The suite is mutation-
sensitive for this branch; I did not run a second mutation (one
decisive mutation with 4 catching tests satisfies the task's
"at least one" bar; the primary branch is covered by 17/17 D2-C
tests plus the S3 matrix).

### 6.3 SDK re-run (my run)

Command: `cd ~/workspace/pharos-gaspass/sdk && npx vitest run`
(log: `/tmp/s3_8520_sdk.log`).

```
Test Files  11 passed (11)
     Tests  142 passed (142)
  Duration  57.72s — EXIT=0
```

142/142 confirmed on the unmodified SDK. Note this is the
pre-regen baseline: the SDK contains no D2 code, so this run
establishes the bar gate 6 + gate 8 must re-clear after regen, not
evidence that regen is done.

### 6.4 What I did NOT re-run (carried, labelled)

- Baseline full suite (841/0/2) — carried from 8.5.19; I re-measured
  baseline *sizes* (§4) and ran the S3 harness filter on the D2-C /
  D2-R trees (§5), but did not spend a second ~7-minute run
  re-proving the baseline count. Nothing in this report depends on
  it: the combined-suite accounting (§6.1) is self-contained.
- D2-C 17/17 and D2-R 27/27 new-test files — carried from 8.5.19,
  except where my own runs cover them (S3 harness on all trees;
  D2-C file on the mutant, §6.2).

---

## 7. Per-gate status

| # | Ship gate (8.5.19 §4) | Status | Evidence / what remains |
|---|---|---|---|
| 1 | Owner overturn R-1 (D2-C) | **OPEN** | No owner decision recorded. Not mine to make. Mechanism proven; authorisation absent. |
| 2 | Owner overturn Defect-1 part (2) (D2-R) | **OPEN** | Same as gate 1. |
| 3 | B2-9r re-enumeration over the D2 tree (combined) | **OPEN — count 1 of 2 banked** | §1: first clean re-enumeration complete, no new channel in any of the 5 transitions. Second consecutive clean re-enumeration required post-merge. Verdict: CONDITIONAL. |
| 4 | Detector C4: both fallback events + S3F2 `SpendSettled(streamPortion == 0)` key | **OPEN — and underspecified** | §2: nothing added; the detector script has no log-reading path, so C4 as worded cannot be implemented by editing it. Needs a log-scanning monitor + rate-based alerting (S3-8520-F1). |
| 5 | Pin updates, not deletions (21 + 2 tests) | **OPEN** | All 23 pins still fail on the combined tree (§6.1); none updated. Updates must record the owner decisions that authorise the change (gates 1–2 first). |
| 6 | SDK ABI regen | **OPEN — and regen as specified cannot work** | §3: zero references to either new event in `sdk/`/`app/`; generators read only paymaster/registry artifacts, whose ABIs never contain lib events (even shipped D2-P is absent). Generator must be extended or hand-written fragments added (S3-8520-F2). |
| 7 | Stale comment fix (S3F4) + `actualGasCost` hygiene note | **OPEN** | S3F4 comment still present at `SponsorshipReservation.sol:635` (verified text, §8); `actualGasCost` still in `debitStream` signature (`GasPassPaymasterLib.sol:972`), unused on the cancelled path (comment `:1001` acknowledges it). Both trivial; both unaddressed. |
| 8 | Final full-suite + SDK re-run on the merged tree | **OPEN** | No merged tree exists (merged = combined + pin updates). My runs (§6.1, §6.3) are on the prototype combined tree and the unmodified SDK; they establish the numbers the merged-tree run must reproduce, they are not the merged-tree run itself. |

No gate is CLOSED. No gate is NOT APPLICABLE. The blocking items
are, in order: owner decisions (1–2) → pin updates + C4 monitor +
SDK generator work (5, 4, 6) → comment/hygiene (7) → merged-tree
re-run + second B2-9r count (8, 3).

---

## 8. Finding list (severity-graded)

### New findings from this audit

| ID | Severity | Finding |
|---|---|---|
| S3-8520-F1 | **MEDIUM** | **C4 as specified is insufficient.** `scripts/DetectBrickedPaymaster.s.sol` is a point-in-time `external view` state reader (classifies `SHORT_obs`); it has no log-reading path (zero `getLogs`/`eth_getLogs`/`recordLogs` in `scripts/`). Adding event names to it cannot monitor events. The fallback events would be emitted on-chain with nothing watching them. Fix: restate C4 as shipping a log-scanning monitor (topics in §2.3) with rate-based alerting, plus the S3F2 key correlated with the pinned stream id (raw `streamPortion == 0` is noisy — legitimately base-only ops also settle that way). |
| S3-8520-F2 | **MEDIUM** | **SDK regen as specified cannot work by re-running the generators.** `generate-abis.mjs` copies registry ABI + paymaster *errors only*; `generate-inspection-abis.mjs` copies the paymaster artifact, whose ABI never contains library-declared events (verified: 30 paymaster events, no `*FallbackToBase`; lib artifact holds all three fallback events including the *shipped* D2-P pause event, which is absent from the SDK today). A re-run would silently produce identical output. Fix: extend a generator to merge lib-artifact event fragments, or add hand-written `parseAbiItem` fragments beside `SPEND_SETTLED_EVENT` (`sdk/src/status.ts:62`), plus a consuming query (feeds F1's monitor). If unaddressed, the SDK/dashboard stays blind to the *cause* of base-only settlements (visible only as unexplained base spend). No funds at risk. |
| S3-8520-F3 | **LOW** | **No CI size tripwire exists.** No `.github` directory in the repo; no size assertion in `foundry.toml` or `tests/`. The 24,400 B tripwire recommended since 8.5.19 is unimplemented; the 14 B paymaster margin is guarded only by the cliff test. Process gap, not a code defect — but the margin history (66 → 19 → 14 B) shows the cliff arriving without warning before. |
| S3-8520-F4 | **INFO (correction, not a defect)** | **`ReservationStreamCancelled` is NOT a dead error.** The declaration (`SponsorshipReservation.sol:387`) is still reverted on the reserve path (`_availableForReservation`, `:958` — reserve-against-cancelled-stream check kept). Only the `settle` revert was removed (T4). No dead-code cleanup is owed for this error. |
| S3-8520-F5 | **INFO (positive, verified)** | **Size strategy holds by measurement.** Thin dispatcher (+0 B paymaster on every tree), lib pressure valve (3,207 B headroom combined), deletion offset (−278 B reservation) — all reproduced exactly (§4). |

### Carried residuals (verified present, not re-litigated)

| ID | Severity | Status in this audit |
|---|---|---|
| S3F1 (8.5.19) | **HIGH** | Stipend-burn drain persists on every tree including combined. Re-measured: reverted-postOp gas 141,060 (combined/D2-R), 141,138 (D2-C). R-23's closure stays conditional on the honest-controller assumption. I do **not** assume owner acceptance. |
| S3F2 (8.5.19) | **MEDIUM** | Silent zero-accrued settle reproduced on the combined tree (S3M4 passes: settles recorded, zero fallback events). Detection gap only; no funds loss. Mitigation is the monitor key in F1, correlated with the pinned stream id. |
| S3F3 (8.5.19) | **MEDIUM** | Misbehaving-controller redirection is real, visible via fallback events, budget-bounded (`InsufficientBudget` on a 0.002-ether budget — S3M6 passes on combined). |
| S3F4 (8.5.19) | **LOW** | Stale `settle` comment confirmed present at `SponsorshipReservation.sol:635–638`: "Reverts on terminal status (second settle = replay), on a cancelled stream (R-1, defence in depth behind the paymaster's own check), and on an unknown hash." The code no longer reverts on a cancelled stream. Ship-time doc fix (gate 7). |
| S3F5 (8.5.19) | **LOW** | CH-27 shared-deployment residual marginally widened by D2-C (stored paymaster can now settle cancelled-stream reservations too). Carried; per-policy deployment procedure is the mitigation. |
| D-13 / N-CFG-3 | C / NP | Stay as recorded. Neither design proves the degraded δ/2 bound; neither may be cited as proving it. Not re-derived here. |
| F-S1-1 (a) | Explicit owner decision | **Intact.** Zero new functions in either diff; no new entry point; no privileged adopt-surplus/unbrick function; no withdrawal-path change; no new value primitive. All 6 conditions hold. |

---

## 9. Reproduction (all commands run by me)

```bash
export PATH="$HOME/.foundry/bin:$PATH"
# Sizes (each tree):  forge build --sizes
#   baseline ~/workspace/8519-s3, D2-C ~/workspace/8519-d2c,
#   D2-R ~/workspace/8519-d2r, combined ~/workspace/8519-combined
# Combined full suite: cd ~/workspace/8519-combined && forge test
#   -> 900 passed, 32 failed, 2 skipped (934 total, 66 suites)
# Gas harness (each tree):
#   forge test --match-contract "Phase8519S3AdversarialGasTest" -vv
# SDK: cd ~/workspace/pharos-gaspass/sdk && npx vitest run
#   -> 11 files, 142/142, exit 0
# Selectors: cast keccak "StreamIsCancelled()" etc. (§1.1)
# Mutation (scratch copy only — combined worktree untouched):
#   cp -a ~/workspace/8519-combined /tmp/8520-s3-mutant
#   sed -i '1057s/STREAM_IS_CANCELLED_SELECTOR/STREAM_IS_PAUSED_SELECTOR/' \
#     contracts/GasPassPaymasterLib.sol
#   forge test --match-contract "Phase8519S3AdversarialTest|Phase8519S3AdversarialGasTest"
#   forge test --match-contract "Phase8519D2C"
# Raw logs: /tmp/s3_8520_combined_full.log, /tmp/s3_8520_sdk.log
```

**Stop condition:** report written, no commit, no merge, no
modification of production contracts, no modification of the other
sergeants' reports (`PHASE_8_5_20_S1/S2/S4_REPORT.md` untouched).
The 8.5.19 prototype worktrees were used read-only except for the
disposable `/tmp` mutant copy, which is scratch and may be deleted.
