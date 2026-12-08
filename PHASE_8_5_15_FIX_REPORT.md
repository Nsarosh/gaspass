# Phase 8.5.15 — Fix the Closer 13 (Phase 8.5.14) Findings

**Phase:** 8.5.15 (implementation). **Base:** `a6f0741` (Closer 13, verdict FAIL).
**Audited commit:** `6632520` (Phase 8.5.13). **Date:** 2026-12-08.
**Local only. $0. No deployment, transactions, PHRS, Mainnet, keys, or paid services.**
**Working tree clean at commit; no remote; local commits only.**

## Verdict of this phase

**All three Closer 13 findings (CH-49, CH-50, CH-51) are fixed with
regression evidence, and the two re-opened rows (C12-05, CH-10/CH-46
channel status) are re-closed.** The full suite is green:
**Forge 816 passed / 0 failed / 2 skipped (59 suites), SDK vitest 142/142.**

**The project verdict remains FAIL until a fresh independent re-audit
passes** (Closer 14, then Closer 15 — B2-9r needs TWO consecutive clean
re-enumerations). A fix-phase PASS does not authorise deployment or
submission.

**D-13 stays C and N-CFG-3 stays NP** — the CH-50 fix narrows the gap to
exactly one open term (the residue e / P13-03 masking bound), but does
not close it. See §5.

## 1. What was fixed

### CH-49 (Low) — unstipended `isStreamCancelled` in `_boundStreamId` — FIXED
- **Sergeant 1.** `contracts/GasPassPaymaster.sol:3241`: the call now
  carries `{gas: VALIDATION_STREAM_CALL_GAS}` (50,000), matching its twin
  in the lib's `_streamWiringStatus`. One line + 3-line comment.
- **Evidence:** `test_8515_ch49_burnBoundedByStipend` — validation M2 at
  60k burn 382,459 vs at 200k burn 382,468: **delta 9** (bound ≤ 5,000).
  On the old code the same test measured 413,986 → 554,109 (**delta
  140,123**, FAIL). Fail-on-old / pass-on-fixed proven on pristine
  `a6f0741` contracts first.
- **Channel:** CH-46 returns to CLOSED (validation path) — the missed
  site is now stipended.

### CH-51 (High) — window policies broken — FIXED (two halves, opposite resolutions)
- **Sergeant 1.**
- **(1) Validation (real, fixed by cutting validation cost):** the six
  single-field registry getters (`getWindowTxCount`,
  `getRemainingWindowTx`, `getRemainingQuota`, `getRemainingBudget`,
  `getRemainingDailySpend`, `getRemainingDailyTx`) no longer copy the
  whole `SponsorshipPolicy` struct — single-slot reads instead.
  Behaviour-preserving (same return values for all states incl. missing
  policies); no struct-layout or ABI change. This also shrank the
  registry 19,976 → 16,937 B.
  - Window validation M2: **304,564 → 284,416** (margin 15,584 under the
    300k floor). Plain validation M2: 294,973 → 278,846. CH-48 suite
    worst M2: 297,329 → 278,846.
  - `test_8515_window_validateM2UnderFloor`: FAIL on old code (304,564),
    PASS on fixed (284,416). `test_8515_realEP_windowFirstOp_validationFloor300k`
    (W2): FAIL on old code (`FailedOp(0, "AA36 over
    paymasterVerificationGasLimit")`), PASS on fixed.
- **(2) PostOp (measurement artifact, NO code change):** the audit's
  220k/50k stipend recommendation was **tested and rejected**: with those
  stipends the CH-48 burning-registry postOp rises 647,172 → **691,027
  (> 650k floor)** — it breaks a proven bound. The forge-direct window
  postOp failure (671k, `SpendRecordFailed=1`) is a cold-access-list
  artifact: forge runs validation and postOp as separate top-level calls,
  each with a fresh EIP-2929 access list (trace-proven: the policy struct
  reads COLD inside each call). In production `handleOps`, validation +
  postOp share one transaction, so validation warms exactly the slots
  postOp writes.
  - **Production proof (real etched EntryPoint v0.7.0, codehash pinned):**
    W1 (`test_8515_realEP_windowFirstOp_postOpIsolated`, 400k validation
    / exactly 650k postOp declared) — records land: userTxCount 1,
    remainingWindowTx 4, userSpent > 0. W1 PASSES on old code too, which
    is itself evidence the shipped 196k/30k stipends already suffice in
    production; the forge-direct failure does not reproduce in production.
  - **Coordinator probe (new, this phase):** S1's W1 asserts recordSpend
    but does NOT assert the second lost record (recordStreamDailySpend).
    `tests/regression/Phase8515CoordinatorProbe.t.sol` (2 tests) asserts
    `registry.getDailySpent > 0` after the same window first-op
    `handleOps`, at 400k and at 300k validation. Both PASS on the merged
    tree — the stream daily record lands in production.
  - The 700k floor is NOT required (coordinator ruling from the brief,
    confirmed by measurement): the window failure was stipend-bound in
    the forge-direct harness and validation-bound in production; neither
    needs a floor raise. Floor stays 650k.
  - **Honest residual:** the forge-direct window postOp (671k,
    `SpendRecordFailed=1`) still fails if run that way, and no
    forge-direct postOp assertion for the window shape is in the suite —
    deliberately, because the real-EP tests are the production coverage.
    Closer 14 may re-litigate this; the evidence to re-litigate is in
    S1's test-file header and the lib comment (corrected `550,500` sum →
    `565,500`, ~696,990 aggregate).
- **Channel:** CH-48 CLOSED stands (the window gap was a stipend-sizing
  failure inside CH-48's closed scope, recorded as C14-03, not a CH-48
  re-open).

### CH-50 (Medium) — DRAFT-phase cap zeroing reaches the CH-10 end state — FIXED
- **Sergeant 2.** Fix chosen: **FG-7 DRAFT-exemption removal for the
  `maxSpendPerTx` leg + legacy-funding cap check** (plus the same skip in
  `rebaselinePrechecks`). Deliberately did NOT add a `validate()` or
  `activatePolicy` cap check:
  - A blanket activation gate would break pinned properties
    (`test_crit2_attackerSponsorActivateAuthorizeCannotSpend`,
    `test_8513_CH10_prefundedZeroCapPolicyCannotBind` pin that zero-cap
    creation AND activation stay legal — the allowlist is the choke
    point; an unbound zero-cap policy sponsors nothing). The registry
    cannot distinguish "bound" from "merely created with a paymaster
    pointer" without a new cross-contract read.
  - A `validateUserOp`-time check would cost paymaster bytes (14 B
    headroom left) and would leave the broken state in place instead of
    closing the transitions into it.
  - The two registry/lib gates close EVERY transition into
    bound+ACTIVE+funded+zero-cap, keep every pinned property, and cost
    the paymaster **0 bytes**.
- **Changes:**
  1. `contracts/GasPassRegistry.sol` (+19) — `updatePolicy` (FG-7): if
     DRAFT and `stored.maxSpendPerTx != 0 && updated.maxSpendPerTx == 0`,
     call `_requirePaymasterDepositZero`. Only the `maxSpendPerTx` leg
     loses the DRAFT exemption (it is the one cap check 8 skips and the
     binding gate re-checks); all other caps keep the exemption. The old
     FG-7 comment's claim ("the funding gate still applies at
     funding/allowlist time") is struck as false for this leg, with the
     CH-50 reasoning recorded.
  2. `contracts/GasPassPaymasterLib.sol` (+28) — `depositToEntryPoint`:
     when a policy is live-bound, a zero cap now reverts
     `FundingGateRejected(policyId, "maxSpendPerTx-zero")`
     unconditionally, before the defender-config branch. Bootstrap funding
     (no policy bound) and nonzero-cap funding are byte-for-byte
     unchanged. This also aligns enforcement with the `checkFundingGate`
     diagnostic, which already reported `"maxSpendPerTx-zero"`.
     `rebaselinePrechecks`: same reason string, reusing the existing
     bound-policy read — a rebaseline must not adopt a direct deposit
     (F-S1-1) into `E_p` under a zero-cap bound policy.
- **Evidence (8 new tests, fail-on-old proven via `git stash`):** exactly
  the 4 fix tests fail on the old tree and the 4 positives pass on both.
  - `test_8515_CH50_prefundedDraftCapZeroingReverts` (S3 sequence:
    pre-funded 10 ether, bind 0.01 DRAFT, zero cap while DRAFT →
    `CapRemovedWhileFunded`): FAIL old / PASS fixed.
  - `test_8515_CH50_unfundedDraftZeroingThenLegacyFundReverts` (S2
    sequence: unfunded unit, zero cap while DRAFT, activate, legacy-fund
    1 ether → `FundingGateRejected(id, "maxSpendPerTx-zero")`, deposit
    stays 0): FAIL old / PASS fixed.
  - `test_8515_CH50_zeroCapBoundPolicyCannotGainLedgerBackingViaRebaseline`
    (sliver state + 0.0005 ether direct deposit + owner rebaseline →
    `FundingGateRejected`): FAIL old (rebaseline succeeded, `E_p`
    became 0.0005 ether) / PASS fixed.
  - `test_8515_CH50_sliverEndToEndNowReverts` (real etched EntryPoint
    v0.7, codehash pinned; 500-gwei op, worst-case pinned exactly at
    `MaxSpendPerTxExceeded(1,170,000 × 500 gwei, 0.01 ether)`): FAIL old
    / PASS fixed.
  - **Exact 0.307-ether reproduction:** on the old tree (temporary
    scratch test, deleted before committing) the op settled — deposit
    10 → 9.6929695 ether, `settledSpent` (true charge) 0.3061845 ether,
    `target.value() == 1` — matching Closer 13 S2's 0.307068 ether
    within warm/cold-state noise. On the fixed tree the same sequence
    reverts at `updatePolicy` before any op runs, and the op then
    reverts `MaxSpendPerTxExceeded` under the intact cap.
- **C12-05 re-closed (P→D):** the finding as titled — "zero-cap policy
  bindable on a pre-funded unit" — is now false: the binding-time
  instance stays fixed (`test_8513_CH10_prefundedZeroCapPolicyCannotBind`,
  green), and the DRAFT-update end state is closed from both directions
  (pre-funded unit: update reverts; unfunded unit: the policy can reach
  bound+ACTIVE+zero-cap but can never be funded — legacy, gated, and
  rebaseline paths all reject — so it can never sponsor). The
  previously-struck sentences ("P-FLOAT-1 now satisfied", "while
  UNFUNDED") are superseded by the degraded-bound P-FLOAT-1 statement
  in §5.
- **Channel:** CH-10 returns to CLOSED (binding-time instance fixed AND
  update leg closed AND legacy-funding gate skip closed — the 8.5.13
  residual sliver is closed).
- **P-FLOAT-1 re-verification (operational form, Sergeant 2):** a bound
  policy with `maxSpendPerTx == 0` can never hold ledger backing, and
  any op settling under one charges at most δ/2 = 0.0005 ether, so the
  D-13 same-bundle bound holds in degraded form `X_rev ≤ H_halt + δ/2`
  (instead of `H_halt + maxSpendPerTx`). Proof by transition
  enumeration (binding / update / funding / tail bound — see the S2
  report). **Honest residual:** P-FLOAT-1 as a literal state invariant
  ("no bound+ACTIVE policy has `maxSpendPerTx == 0`") is still false —
  the state is still reachable via the zero-deposit path, just unfunded
  and unfundable. The only way an op could settle under it is the
  direct-deposit + sub-~0.39-gwei corner, and even then the drain is
  capped by the direct deposit itself and the per-op tail by δ/2 — this
  is F-S1-1 surface, not a new hole. See §5 for why this does NOT
  promote D-13.

## 2. D-13 / N-CFG-3 — re-derived, NOT promoted (Sergeant 3)

- **D-13 STAYS C.** Sergeant 3 re-derived it independently on base
  (new evidence test `Phase8515Sergeant3Test`, 2/2 PASS on base: the
  sliver is reachable, P-FLOAT-1 false as a code property) and on
  Sergeant 2's fixed code (`f608452`): the sliver test FAILS there
  exactly as predicted (`CapRemovedWhileFunded`), and S2's 8 tests
  re-ran 8/8 PASS on the fixed tree / 4 pass + 4 fail on base — but the
  promotion bar was NOT met. S2 proved transition closure plus, in the
  e = 0 case, an operational block; they did NOT prove P-FLOAT-1 as a
  literal state invariant. The δ/2 degraded bound is NOT proven: its
  derivation gives a tail bound of (e + δ)/2, where e is residual ledger
  backing in the zero-cap state. e can in principle reach 0.06 = H_halt
  (fund → masked drain → withdraw/settle to D_live = 0 → zero the cap →
  activate), which would make the tail ≈ 0.0305 ether — 61× δ/2. Whether
  e can reach 0.06 on shipped code is exactly P13-03 (masking bound
  carried from U-7 §7.3 test 9, never re-proven on shipped code). The
  δ/2 form is a conjecture resting on e ≈ 0, not a proof. What S2 proved
  is real and narrows the gap to exactly one open term (e) — a narrowed
  gap is not a proof.
- **N-CFG-3 STAYS NP.** Governing precondition P13-01 as defined (state
  invariant "`maxSpendPerTx ≠ 0`") remains false; a conditional on a
  false precondition cannot stand as C (J-14-01). The degraded
  operational form would need adoption as a RESTATED precondition
  (P13-01': tail ≤ (e + δ)/2) plus a proof including the residue bound —
  no such restatement exists. Path to promotion (Closer 14 work):
  re-measure the masking interleave on shipped code (P13-03), adopt
  restated row D-13r + restated P13-01', re-run the §8.1–§8.2 evidence
  on the merged tree.
- **Independent probe (Sergeant 3, `Phase8515Sergeant3FixedTest`, 3/3
  PASS on `f608452` AND on base `a6f0741`):** a small op (972,000 gas ×
  0.5 gwei = 0.000486 ether, faithful prefund) passes check 2b under a
  δ/2 direct deposit but reverts
  `InsufficientAttributableFloat(0.000486 ether, 0)` at check 10c —
  `E_p = 0`, float target H = 0.0406286 ether. Control validates under
  funded nonzero cap. NOTE: this block is PRE-EXISTING check 10c, not
  S2's fix — S2's contribution is the reachability closure, which makes
  the e = 0 case the only reachable one (modulo residue).

## 3. Sizes and gas (coordinator-measured on the merged tree)

| Contract | Before (a6f0741) | After (merged) | Delta |
|---|---|---|---|
| GasPassPaymaster | 24,557 B (19 B margin) | **24,562 B (14 B margin)** | **+5 B** (CH-49 stipend) |
| GasPassPaymasterLib | 20,563 B | 20,846 B | +283 B (S2) |
| GasPassRegistry | 19,976 B | 16,937 B | −3,039 B (S1 slimming −3,125 + S2 +86) |
| Defender / others | unchanged (no diff in those files) | — | 0 |

- **Byte budget:** paymaster 14 B left. The CH-49 stipend (+5 B) was
  the only size-critical fix and fits with 14 B to spare (S3's scratch
  probe predicted +5 B exactly; verified on the merged tree).
  Optimizer 200→1000 was NOT retried (known worse: 26,909 B).
- **No honest size savings were banked; none were needed.** No dead
  public API exists in the paymaster (every public function is
  referenced in-repo; `mechanismId`/`isLive`/`sponsor` are
  interface-required overrides); unused error declarations and NatSpec
  cost ~0 bytes. Fallback if a future addition ever overflows (not
  measured, no number claimed): move a cold admin body to the lib via
  DELEGATECALL, the 8.5.9 pattern.
- **Validation M2 (coordinator re-ran on merged tree):** window 284,416
  (was 304,564); plain 278,846 (was 294,973); CH-48 suite worst
  297,329 → 278,846. Floor 300k. **Headroom now 15,584 gas (5.2%) on
  the window shape** — the 0.89% flag is cleared for validation.
- **PostOp (unchanged, CH-48 suite green):** burning-registry 647,172
  (headroom 2,828), burning-defender 649,123 (headroom **877** — still
  the thinnest margin in the project), burning-all 585,081, honest
  626,543. Floor 650k retained; 700k NOT required.
- **Size-guard suite** `Phase859SizeLimitTest`: 4/4 PASS on the merged
  tree.

## 4. Coordinator changes during the merge

Two coordinator interventions, both documented here (not hidden):

1. **S3 sliver test converted (not deleted).** `test_8515_D13_CH50_sliverReachableOnBase`
   in its original form is a falsification test: it passes only while the
   hole is open, so it failed on the merged tree with
   `CapRemovedWhileFunded` (811 passed / 1 failed in the first merged
   run — the failure was the predicted signal, not a regression). The
   original form passed 2/2 on base `a6f0741` and is preserved as
   evidence in the S3 report (§1/§8) and the draft ledger. It is
   converted here to assert the CLOSURE (the DRAFT update must revert,
   cap stays nonzero, policy stays DRAFT). This is the same shape as
   S2's `test_8515_CH50_prefundedDraftCapZeroingReverts`, which covers
   the same sequence independently. The conversion does NOT claim D-13
   is promoted.
2. **Coordinator probe added.** `tests/regression/Phase8515CoordinatorProbe.t.sol`
   (2 tests) — asserts the second CH-51 record (recordStreamDailySpend
   via `registry.getDailySpent > 0`) lands via real `handleOps` at 400k
   and 300k validation. Both PASS. This closes the evidence gap in S1's
   W1, which asserted only recordSpend.

## 5. What was NOT fixed / remaining risks

- **R-23 pause-drain (Critical, OPEN).** No fix attempted — no sergeant
  has a proof of one that weakens nothing. Still a bounded residual for
  the user's explicit acceptance. Griefing still loses money at equal
  prices (victim 398,726 / operator net −139,805 gwei, re-measured
  8.5.13).
- **F-S1-1 (a) vs (b).** Untouched. Still a DEFAULT under "Sob pass
  kor", not an explicit user choice. Flagged for the user, not decided.
- **D-13 (C) / N-CFG-3 (NP).** Promotion blocked by exactly one open
  term: the residue e / P13-03 masking-bound re-measurement on shipped
  code, plus a restated D-13r / P13-01'. Scheduled as Closer 14 work,
  not attempted here.
- **PostOp headroom 877 gas (burning-defender) is still critically
  thin**, and the **paymaster size margin is now 14 B** — thinner than
  the 19 B at the start of this phase. Any future paymaster addition
  risks exceeding EIP-170. The DELEGATECALL fallback exists but is
  unmeasured.
- **Forge-direct window postOp (671k, `SpendRecordFailed=1`) still
  fails** if run as separate top-level calls. Documented as a
  measurement artifact with production proof (real-EP W1 + coordinator
  probe); Closer 14 may re-litigate.
- **B2-9r NOT PROVEN.** Count restarts at zero; needs TWO consecutive
  clean re-enumerations (Closer 14 + Closer 15).
- **Method A retired as a meter** (Closer 13 ruling) — M2 is the meter.

## 6. Test results (summary; exact numbers in PHASE_8_5_15_TEST_RESULTS.md)

- **Forge full suite (merged tree, coordinator-run): 816 passed / 0
  failed / 2 skipped, 59 suites** (base 794/0/2, 52 suites + 22 new
  tests: S1 5, S2 8, S3 2, S3Fixed 3, coordinator probe 4 incl. 2
  inherited W1/W2 re-runs).
- **SDK vitest (coordinator-run): 142 passed / 142, 11 files.**
- Sergeant worktree suites: S1 799/0/2, S2 802/0/2, S3 796/0/2 — all
  green in their own worktrees; the merged suite (816/0/2) supersedes
  them.

## 7. User decisions still needed (NOT decided here)

1. **F-S1-1 explicit (a) vs (b) choice.** Still a DEFAULT.
2. **R-23 acceptance** (Critical, OPEN) — or fund a fix attempt with a
   proof requirement.
3. **Deployment inputs** (unchanged): competition link, testnet-only
   deployer wallet, PHRS funding (~0.0165 PHRS), alternate Atlantic RPC
   key (Debug API), git remote URL.
4. **Deadline:** user deadline is Dec 15–16 (7–8 days from Dec 8).
   Closer 14 + Closer 15 are still needed before any deploy; the
   timeline is VERY tight. Do not rush at the expense of rigor.

## 8. Files changed (merged tree)

- `contracts/GasPassPaymaster.sol` — CH-49 stipend (+5 B).
- `contracts/GasPassPaymasterLib.sol` — CH-50 funding/rebaseline gates
  (+283 B); CH-51 comment correction (no bytecode change).
- `contracts/GasPassRegistry.sol` — CH-51 getter slimming (−3,125 B);
  CH-50 FG-7 leg (+86 B).
- `tests/regression/Phase8515Sergeant1CH49CH51.t.sol` (new, 5 tests).
- `tests/regression/Phase8515Sergeant2.t.sol` (new, 8 tests).
- `tests/regression/Phase8515Sergeant3.t.sol` (new, 2 tests; sliver
  test converted by the coordinator — see §4).
- `tests/regression/Phase8515Sergeant3Fixed.t.sol` (new, 3 tests).
- `tests/regression/Phase8515CoordinatorProbe.t.sol` (new, 2 tests +
  2 inherited W1/W2 re-runs).
- `PHASE_8_5_15_S3_DRAFT_LEDGER.md`, `PHASE_8_5_15_S3_REPORT.md`
  (Sergeant 3 working papers, merged as-is).
- `PHASE_8_5_15_FIX_REPORT.md`, `PHASE_8_5_15_PROOF_LEDGER_UPDATE.md`,
  `PHASE_8_5_15_TEST_RESULTS.md` (this phase's deliverables).
- No audit-evidence file (`PHASE_8_5_12_*`, `PHASE_8_5_14_*`,
  `GATE_D_*`, `PHASE_8_5_*`) was modified. No contract, SDK, or script
  file outside the three listed above was modified.
