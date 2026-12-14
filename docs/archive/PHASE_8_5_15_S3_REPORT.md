# Phase 8.5.15 — Sergeant 3 Report (D-13 / N-CFG-3 / ledger recount / size watch)

**Sergeant:** Sergeant 3. **Worktree:** `~/workspace/pharos-gaspass-wt-s3`,
branch `8515-s3`, base `a6f0741`. **Scope:** D-13 + N-CFG-3 + ledger
recount + size watch ONLY. No CH-49/CH-50/CH-51 fix attempted here.
No audit-evidence file modified. Local only, $0.

## 1. D-13 — STAYS C on base (re-derived independently)

- Derivation (`docs/D3_REDERIVATION_8_5_13.md` §6) is correct ONLY under
  P-FLOAT-1 (`maxSpendPerTx ≠ 0`): L3-code rests on check 8, which is
  skipped when the cap is zero (`GasPassPaymasterLib.sol:1133`).
- New independent reproduction, `tests/regression/Phase8515Sergeant3.t.sol`
  (2/2 PASS on base): `test_8515_D13_CH50_sliverReachableOnBase` proves
  bind-nonzero (DRAFT) → update-to-zero while DRAFT → activate reaches a
  bound + ACTIVE zero-cap policy over a live 10-ether deposit. Missed
  gates, verified by code read: FG-7 exempt for DRAFT
  (`GasPassRegistry.sol:640`); DRAFT loosening exemption waives the
  PAUSED gate (`:627`); `activatePolicy` never checks `maxSpendPerTx`
  (`:510-544`); `SponsorshipPolicy.validate()` never rejects a zero cap;
  the binding-time `ZeroMaxSpendPerTx` gate (`GasPassPaymasterLib.sol:1383`)
  runs once and never re-runs. Negative control
  (`test_8515_D13_FG7_stillBlocksNonDraftZeroing`) proves the same
  zeroing on a PAUSED policy reverts `CapRemovedWhileFunded` — the
  exemption is DRAFT-specific.
- Consequence: P-FLOAT-1 is FALSE as a code property on base; in the
  sliver state the D-13 bound reads `X_rev ≤ H_halt + 0` while a single
  op can spend up to its prefund (Closer 13 S2: 0.307 ether/op,
  coordinator re-ran exact). **D-13 stays C. No promotion on base.**
- Re-derivation against Sergeant 2's FIXED code: DONE 2026-12-08
  (§8 below). The sliver test FAILED on `f608452` exactly as
  predicted (`CapRemovedWhileFunded`), but the promotion bar was NOT
  met: the fix closes every path to a bound+ACTIVE+FUNDED zero-cap
  policy, not to the state itself, and the degraded δ/2 bound rests
  on the unproven residue term (§8.2–§8.3). **D-13 stays C on the
  fixed code too.**

## 2. N-CFG-3 — STAYS NP on base; no repair inside this scope

- Governing precondition P13-01 (P-FLOAT-1) is falsified (§1), not
  merely unverified — a conditional on a false precondition cannot
  stand as C (Closer 13 J-14-01, agreed).
- Second, independent blocker P13-03: the masking bound (gross
  ≤ 0.0603 ether, net ≤ H) is CARRIED from U-7 §7.3 test 9 on the R1
  fixture, not re-proven on shipped code; test 9 checks only the
  arithmetic instance (0.0591 ether), not a real `handleOps` drain.
  Re-measuring the interleave on shipped code is the D-3r promotion
  blocker and a separate test program — not attempted here.
- Repair assessment: the P-FLOAT-1 repair IS the CH-50 fix (Sergeant
  2's scope); doing it here would take over S2's fix. No other
  minimal, safe fix to the governing precondition exists in this
  scope. **N-CFG-3 stays NP.** Exact gap: (1) P13-01 false until S2's
  fix lands AND is re-verified as a code property; (2) even then,
  P13-03 caps restoration at C, not P, until the interleave is
  re-measured on shipped code.

## 3. Ledger recount — verified (script + hand checks)

- `scripts/recount_ledger.py`: read in full, run, exit 0 — all claimed
  checkpoints reproduce exactly (8.5.9 base 160 ids P57/C50/NP14/R17/
  S13/D9; 8.5.10 → P58/C49; 8.5.11 unchanged; 8.5.12 +6 P rows → 166
  P64/C49; 8.5.13 S3-only → 166 P62/C50/NP13/R17/S13/D11). Documented
  limitation: S1/S2 8.5.13 moves are not applied by the script; the
  coordinator merges them.
- Hand checks: §4.1 57 rows → 89 ids via grouped cells (e.g.
  `W-1…W-5, W-11, W-12`); §4.2 32 rows → 34; §4.3 7 → 7; §4.4 30 → 30.
  D-13 = P and N-CFG-3 = NP in the 8.5.9 base (grep-verified); C12 rows
  absent (count 0). Merged 8.5.13 headline confirmed in its ledger file:
  166 P58/C50/NP13/R17/S13/D15 (= S3-only P62/D11 plus four S1/S2 P→D).
  Closer 13 step arithmetic re-applied: 166 P58/C50/NP13/R17/S13/D15 →
  N-CFG-3 C→NP → D-13 P→C → C12-05 D→P → +3 C14 rows =
  **169 ids P61/C50/NP14/R17/S13/D14**, matching
  `PHASE_8_5_14_PROOF_LEDGER.md` §2.5 exactly.
- No ledger moves in this draft on base, and none on the fixed code
  either (§8.5): the first draft's conditional projection is WITHDRAWN
  (its D-13/N-CFG-3 legs did not verify). If the coordinator discharges
  C12-05 and C14-02 on S2's evidence, the headline becomes **169 ids
  P 59 / C 50 / NP 14 / R 17 / S 13 / D 16** — the coordinator's
  decision, not a move here. C14-01/C14-03 moves belong to S1 and are
  excluded.
- Draft ledger file: `PHASE_8_5_15_S3_DRAFT_LEDGER.md` (this worktree).
  `PHASE_8_5_14_PROOF_LEDGER.md` was NOT overwritten.

## 4. Size watch — base measured exactly; S2 branch verified, S1 pending

- Base (artifact runtime bytes, cross-checked by `Phase859SizeLimitTest`
  4/4 PASS): paymaster **24,557 B (19 B margin)**, lib 20,563 B,
  registry 19,976 B, defender 10,893 B, reservation 11,154 B, NFT
  7,716 B, TrustRegistry 6,253 B, stream 5,694 B. Matches the Closer 13
  coordinator's re-measurement exactly.
- Byte budget: paymaster 19 B; lib 4,013 B; registry 4,600 B. The
  size-critical fix is CH-49 (stipend in the paymaster,
  `GasPassPaymaster.sol:3241`); CH-51 constants and a registry-side
  CH-50 fix are not size-critical. The stipend constant already exists
  (`VALIDATION_STREAM_CALL_GAS = 50_000`, `:534`, unused at the site).
- Sergeant-branch sizes: S2 MEASURED (§8.4) — paymaster 24,557 B
  (0 B delta, verified); S1 NOT YET MEASURED (still running).
- Honest savings: none banked, none needed for the known fix. CH-49
  stipend probe in a disposable scratch copy (`/tmp/s3-sizeprobe`):
  adding `{gas: VALIDATION_STREAM_CALL_GAS}` at
  `GasPassPaymaster.sol:3241` moves the paymaster 24,557 → **24,562 B
  (+5 B)**, lib unchanged — fits the 19 B budget with 14 B to spare
  (scratch baseline re-measured 24,557 B first, so the delta is clean).
  No dead public API exists in the paymaster (every public function is
  referenced in-repo; `mechanismId`/`isLive`/`sponsor` are
  interface-required overrides); unused error declarations and NatSpec
  cost ~0 bytes. Fallback if a future addition ever overflows (not
  measured, no number claimed): move a cold admin body to the lib via
  DELEGATECALL, the 8.5.9 pattern. Optimizer 200→1000 was not retried
  (known worse: 26,909 B).

## 5. Full suite + SDK vitest (this worktree)

- Forge full suite: **796 passed / 0 failed / 2 skipped, 53 suites**,
  exit 0 (794 base + the 2 new S3 tests; ~614 s wall).
- SDK vitest: **142 passed / 142, 11 files** (note: `sdk/node_modules`
  is gitignored and absent from a fresh worktree, so it was symlinked
  from the main repo's identical `sdk/node_modules` for the run; no SDK
  file was modified).
- Size-guard suite `Phase859SizeLimitTest`: 4/4 PASS.
- I changed no contract code, so the suite result is the base result
  plus the 2 new evidence tests.

## 6. Worktree / commits

- Worktree: `~/workspace/pharos-gaspass-wt-s3`, branch `8515-s3`, base `a6f0741`.
- Commits: `58ef174` (content) + `37c64fb` (hash-line follow-up)
  + the fixed-code re-derivation commit (see `git log`; all local
  only, not pushed).
  `sdk/node_modules` is a symlink to the main repo's identical
  `node_modules` (vitest run only); untracked, not committed.
- Files added (new only, no audit evidence modified):
  `tests/regression/Phase8515Sergeant3.t.sol`,
  `tests/regression/Phase8515Sergeant3Fixed.t.sol` (degraded-bound
  probe — 3/3 PASS on `f608452` AND on base `a6f0741`; the e = 0
  block it pins is pre-existing check 10c, not S2's fix),
  `PHASE_8_5_15_S3_DRAFT_LEDGER.md`, `PHASE_8_5_15_S3_REPORT.md`.
- Check worktree `~/workspace/pharos-gaspass-wt-s3-s2check` at
  `f608452` (uncommitted copies of the two S3 test files only, for
  verification; S2's worktree untouched).
- No contract, SDK, or `PHASE_8_5_*` / `GATE_D_*` file was modified.
  No merge into master. F-S1-1 (a)/(b) and R-23 NOT decided here.

## 7. Open items for the coordinator

1. (DONE — §8.) S2's CH-50 re-derivation complete: D-13 stays C,
   N-CFG-3 stays NP. Adjudicate C12-05 / C14-02 on S2's evidence.
2. Forward S1's CH-49/CH-51 branch/commit → re-measure paymaster
   size; the CH-49 stipend is the only size-critical fix.
3. Schedule the P13-03 masking-bound re-measurement on shipped code
   as its own work item — it is now the SOLE blocker for any
   D-13/N-CFG-3 promotion, and the D-13r restatement needs it. Not
   part of 8.5.15 S3 scope.

## 8. Fixed-code re-derivation (S2 branch `8515-s2`, commit `f608452`) — DONE 2026-12-08

Method: separate check worktree `~/workspace/pharos-gaspass-wt-s3-s2check`
at `f608452`. S2's diff read in full first: leg (a) FG-7
`maxSpendPerTx` leg loses the DRAFT exemption; leg (b)
`depositToEntryPoint` rejects funding a live-bound zero-cap policy;
leg (c) same check in `rebaselinePrechecks`. No `validate()` /
`activatePolicy` check added.

### 8.1 Promotion signal: CONFIRMED
- My sliver test FAILS on the fixed tree exactly as predicted:
  `CapRemovedWhileFunded(0xd0cb40c1b55ff58c304a2bbfb6ba3a3983ede1f87af5e4f4b0e632a3f4faee36)`
  at the DRAFT update step. FG-7 control still passes.
- S2's tests re-run independently: **8/8 PASS** on `f608452`
  (7 + 1 real-EntryPoint end-to-end); **4 pass / 4 fail on base**
  (fail-on-old confirmed — the 4 positives pass on both trees).

### 8.2 D-13 — STAYS C on the fixed code
S2 proved transition closure (no path to bound+ACTIVE+FUNDED+zero-cap)
plus, in the e = 0 case, an operational block. They did NOT prove
P-FLOAT-1 as a literal state invariant — the bound+ACTIVE+zero-cap
state is still reachable via the zero-deposit path (S2's own tests
build it). My independent probe (`Phase8515Sergeant3FixedTest`, 3/3
PASS on `f608452` AND 3/3 PASS on base `a6f0741`, committed in this
worktree) confirms the e = 0 case: a small op (972,000 gas × 0.5 gwei
= 0.000486 ether, faithful prefund) passes check 2b under a δ/2 direct
deposit but reverts `InsufficientAttributableFloat(0.000486 ether, 0)`
at check 10c — `E_p = 0`, float target H = 0.0406286 ether. Control
validates under funded nonzero cap. NOTE (corrected 2026-12-08 after
running the probe on base): this block is PRE-EXISTING check 10c,
not S2's fix — S2's contribution is the reachability closure (§8.1),
which makes the e = 0 case the only reachable one (modulo residue).
- The δ/2 degraded bound (`X_rev ≤ H_halt + δ/2`) is NOT proven: its
  derivation gives a tail bound of (e + δ)/2, where e is residual
  ledger backing in the zero-cap state. e can be left over from
  before the zeroing (fund → masked drain → withdraw/settle to
  D_live = 0 → zero the cap → activate; e = 0.06 = H_halt is
  reachable in principle), which would make the tail ≈ 0.0305
  ether — 61× δ/2. Whether e can reach 0.06 on shipped code is
  exactly P13-03 (masking bound carried from U-7 §7.3 test 9, never
  re-proven on shipped code). The δ/2 form is a conjecture resting
  on e ≈ 0, not a proof.
- The literal row statement's proof (L3: tail ≤ `maxSpendPerTx`)
  fails in the zero-cap state; the degraded statement is unproven.
  **D-13 stays C.** What S2 proved is real and narrows the gap to
  exactly one open term (e) — a narrowed gap is not a proof.

### 8.3 N-CFG-3 — STAYS NP on the fixed code
P13-01 as defined (state invariant "`maxSpendPerTx ≠ 0`") remains
false (§8.2: the state is still reachable). A conditional on a false
precondition cannot stand as C (J-14-01). The degraded operational
form would need adoption as a RESTATED precondition (P13-01': tail
≤ (e + δ)/2) plus a proof including the residue bound — no such
restatement exists. **N-CFG-3 stays NP.** Path to promotion (Closer
14): re-measure the masking interleave on shipped code (P13-03),
adopt restated row D-13r + restated P13-01', re-run §8.1–§8.2
evidence on the merged tree.

### 8.4 Size watch on the S2 branch: VERIFIED
Paymaster **24,557 B (0 B delta — S2's claim verified
independently)**, lib 20,846 B (+283 B), registry 20,062 B (+86 B).
Paymaster margin stays 19 B. S1 still pending.

### 8.5 Ledger consequences
No moves in this draft (D-13 stays C, N-CFG-3 stays NP). The first
draft's §5 projection is withdrawn; if the coordinator discharges
C12-05 and C14-02 on S2's evidence, the headline becomes **169 ids
P 59 / C 50 / NP 14 / R 17 / S 13 / D 16** — the coordinator's
decision, not a move here. S2's full-suite (802/0/2) and SDK
(142/142) numbers were NOT independently re-run by this sergeant;
only the targeted contracts above were re-run.
