# Phase 8.5.3-B — Open Blockers (consolidated)

**Source:** Phase 8.5.3-B Independent Accounting Re-Audit (verdict: **FAIL —
IMPLEMENTATION PROHIBITED**). Consolidated from Sergeant 1 (measurement), Sergeant 2
(transition inventory, Y-1–Y-12), Sergeant 3 (mechanism attacks, BX-1–BX-16).
Each blocker states the finding, the required fix, and the falsifying test that must
pass after the fix. Severity: P0 = blocks any implementation decision; P1 = must be
resolved before implementation; P2 = must be resolved or explicitly accepted with a
recorded decision before implementation.

## P0 — blocks any implementation decision

### B-01 — B-C14 DISPROVEN: the §2 transition table is wrong, not just incomplete
- **Finding:** 70 transitions independently enumerated; 61 outside §2. Of the 9 §2
  rows: 4 FAIL (R2 settle, R3 reverted postOp, R6 `creditEscrowFromFloat`, R9
  validation), 3 NOT PROVEN (R1 reserve, R7 withdraw, R8 top-up). B-C1 downgraded
  to NOT PROVEN (induction list incomplete + three steps use false equations);
  B-C2 NOT PROVEN as implemented; B-C9 NOT PROVEN as a property of shipped code.
  (`PHASE_8_5_3B_TRANSITION_INVENTORY.md` §0–§4, T-01–T-70.)
- **Fix:** Rewrite Accounting §2 from the independent inventory (T-01–T-70);
  correct R2 (settle releases the FULL `reservedAmount`, float unchanged when
  `ΔD = w`), R3 (no `R_p -= w` inside the reverting tx — release happens later),
  R6 (reconcile with the §5 gate), R9 (include the prefund debit before
  validation). Re-prove B-C1–B-C3 on the corrected table.
- **Falsifying test:** an independent re-enumeration from code finds zero
  transitions outside the rewritten table, and every row's equation reproduces
  against a live `handleOps` trace.

### B-02 — B-DRAIN identity is vacuous: SHORT_p ≡ 0, the halt can never fire
- **Finding:** As specified, `B_p` is defined as the expected balance, so
  `SHORT_p = max(0, X − X) ≡ 0` (S2 T-39; S3 BX-1). I-DRAIN
  (`SHORT_p ≤ H_p + W′`) is false for intra-bundle multi-revert — all validations
  in a bundle read pre-execution state, so one bundle can drain `N×W′` (honest
  bound ≈ `H_p + C_p`). The ~8%/~13-op masking bound is typical-case, not
  worst-case (worst case ~1 op masks 1 revert). Creep false-halt horizon ~4,050
  ops, unmeasured. Direct EntryPoint deposits bypass `IN_p`.
- **Fix:** Define `SHORT_p` from an independently measured quantity (not from the
  expected balance); re-derive I-DRAIN for the intra-bundle multi-revert case
  with the honest bound; close the direct-`depositTo` bypass or prove it
  unexploitable; measure the creep horizon.
- **Falsifying test:** a constructed multi-revert bundle drains at most the stated
  bound; a direct `depositTo` cannot mask a drain; the halt fires on a constructed
  drain and does not fire on a constructed benign creep sequence.

### B-03 — Combined withdrawal gate is algebraically false; ungated value-out paths
- **Finding:** The gate preserves `D_p − R_p ≥ H_p`, not `F_p − R_p ≥ H_p`; it
  permits draining the float to zero whenever `E_p ≥ H_p` (S3 counterexample).
  `withdrawFromEntryPoint` (`GasPassPaymaster.sol:974-980`) is ungated in shipped
  code and takes an arbitrary `to`. "Every value-out path" omits `withdrawStake`
  (arbitrary `to`, ungated — real money, 0.1–1.0 PHRS) and `withdrawNative`.
  B-CUSTODY / sponsor-gate are new unshipped code; the paymaster-field change
  while funded is ungated. The gate as specified makes the §3.3 full-drain
  procedure unexecutable through the same function.
- **Fix:** Correct the gate algebra to preserve `F_p − R_p ≥ H_p` (or prove the
  weaker invariant sufficient with an explicit float-floor rule); gate
  `withdrawFromEntryPoint`, `withdrawStake` and `withdrawNative` with the same
  combined gate + custody rule; define the full-drain procedure as a separate,
  explicitly gated path; gate paymaster-field changes while funded.
- **Falsifying test:** an attempted float-draining withdrawal reverts; an attempted
  `withdrawStake` to an arbitrary address reverts; the full-drain procedure
  executes exactly once through its own path with reservations settled first.

### B-04 — B-STALE measures "has anyone called it", not "is the monitor alive"
- **Finding:** `evaluateAndTrip()` is permissionless in shipped code, so anyone —
  including the drainer — can refresh `lastEvaluateAndTripAt` at trivial cost.
  The 2W_p factor is unjustified (up to 48h — the O-5 latency gap survives). The
  timestamp's storage and writer are unspecified (S2 Y-6). False-stale by an
  attacker correctly fails.
- **Fix:** Specify the writer and storage of the liveness timestamp; make the
  freshness signal unforgeable by the drainer (e.g. a monitor-signed heartbeat or
  an on-chain cadence check that a single permissionless call cannot satisfy);
  justify 2W_p or replace it with a measured bound.
- **Falsifying test:** an attacker calling `evaluateAndTrip()` repeatedly cannot
  keep the switch from firing while the monitor is down; the switch fires within
  the specified window on monitor outage.

### B-05 — B-CONFIGURE step 2 references non-existent policy fields; WORST_p uncomputable
- **Finding:** Step 2 references `pmVerificationGasLimit`, `pmPostOpGasLimit`,
  `maxFeePerGas` — no such fields exist in `SponsorshipPolicy`, so `WORST_p` is
  uncomputable as specified. Funding (B-FUND) never checks defender parameter
  values, so a unit can be funded with cap=0/threshold=0/window=0 — N7 not
  actually closed on-chain. Step 9 `resetCap()` contradicts §6's pause
  precondition. Ownership-transfer-to-timelock step unspecified.
- **Fix:** Derive `WORST_p` from fields that actually exist (or specify the new
  fields as code changes); add a funding-time check that defender parameters are
  non-zero and consistent (fail the funding otherwise); resolve the
  `resetCap()`/pause contradiction; specify the ownership-transfer step.
- **Falsifying test:** funding a unit with cap=0/threshold=0/window=0 reverts;
  `WORST_p` recomputes from shipped struct fields; `resetCap()` cannot execute
  while unpaused.

### B-06 — P-FREEZE-B inventory does not reproduce; critical setters missing
- **Finding:** "15" doesn't reproduce under any reading — row 15 names a
  non-existent setter (`setRequiresReservation`); row 3 is incoherent;
  `defender.setRegistry` (proven critical in 8.5.2 X-17) is missing; missed 16th+
  setters: `setReserver`, `transferOwnership`, `grantRole`, `setGuardian`,
  `setStream`/`clearStream`, `stream.setRegistry` (S3). S2 independently found
  ≥4 missing (`setReserver`, `setGuardian`, `setStream`/`clearStream`,
  stream-`setRegistry` spender side effect — Y-9). This is the same inventory
  error the design claims to fix.
- **Fix:** Re-enumerate ALL setters from shipped code (every `set*`, `grantRole`,
  `transferOwnership`, `revokeRole` in every contract in the B unit); freeze each
  security-critical one under the stated conditions; prove the enumeration complete
  by grep over the code.
- **Falsifying test:** an independent grep-based enumeration finds zero
  security-critical setters outside the freeze table; an attempted call to each
  frozen setter under the stated conditions reverts.

### B-07 — FRAME 6,545–6,644 exceeds the 5,000 bound; W′/H_p must be recomputed
- **Finding:** True `_postExecution` entry overhead measured 6,545–6,644 on every
  variant — FAILS FRAME ≤ 5,000 by 1,545–1,644. Consequence per the design's own
  criterion: `W′` → ~1,310,600 gas, `H_p` → ~0.04063 ether, H_MIN_FLOAT →
  0.013106 ether (+0.12%). The 8.5.2 "~5,000–5,267" figure was computed with the
  design's penalty formula, which over-counts the penalty by ~1,517.
  (S1, `PHASE_8_5_3B_G8_TEST_19B.md` §0 #5, #14.)
- **Fix:** Adopt the frame-direct FRAME value; recompute `W′`, `H_p`,
  H_MIN_FLOAT and every downstream constant; re-verify the floor headroom on the
  recomputed values.
- **Falsifying test:** test 19B re-run reproduces FRAME ≤ the newly adopted bound
  on all variants; the recomputed `H_p` covers the measured worst-case cost.

### B-08 — `updatePolicy` can invalidate W′/H_p/C_p and re-point with D_p > 0
- **Finding:** One call can raise `maxGasPerTx` (invalidating `W′`/`H_p`/`C_p`
  with no re-derivation), re-point the paymaster with `D_p > 0`, and re-point the
  sponsor with `D_p > 0`; the design's stated sponsor gate does not exist in code
  and has no enforcement site (S2 T-41).
- **Fix:** Gate `updatePolicy` so `maxGasPerTx` cannot rise while escrow is
  outstanding (or force re-derivation + re-funding check); forbid paymaster /
  sponsor re-pointing while `D_p > 0` (or specify the migration procedure that
  makes it safe); name the enforcement site for the sponsor gate.
- **Falsifying test:** `updatePolicy` raising `maxGasPerTx` with escrow outstanding
  reverts; re-pointing paymaster/sponsor with `D_p > 0` reverts.

### B-09 — Direct permissionless `depositTo` bypasses B-FUND gates and B-DRAIN IN_p
- **Finding:** `EntryPoint.depositTo(pm_p)` (`StakeManager.sol:63`) is
  permissionless; it moves `D_p` outside the §2 table, bypasses all B-FUND gates,
  and bypasses B-DRAIN's `IN_p` — masking a drain (S2 T-02; S3 B-FUND NOT PROVEN).
- **Fix:** Either make B-DRAIN's `IN_p` account for direct deposits (measure
  `D_p` deltas on-chain at evaluation time rather than trusting a ledger), or
  prove the bypass cannot mask a drain given the corrected B-DRAIN identity.
- **Falsifying test:** a direct `depositTo` followed by a drain is detected by
  B-DRAIN within the stated bound.

## P1 — must be resolved before implementation

### B-10 — B-CAP-RESERVE δ_race = 0 needs an unstated D-1 form
- **Finding:** Serialisation core is sound, but δ_race=0 needs an unstated D-1 form
  (requiresReservation=false policies bypass it); the decrement set lists only
  settle()/release (markFailed, releaseExpired, settle-revert, and the decrement
  site unspecified — strand vs double-count); no reserve-time cap admission check
  (cap-lock grief ≤1h); fallback δ_race bound rests on unenforced `U_p`
  (authorizeUser uncapped on-chain).
- **Fix:** State the exact D-1 form δ_race=0 depends on and enforce it; complete the
  decrement set with named sites; add a reserve-time cap admission check; cap
  `U_p` on-chain or re-derive the fallback bound without it.
- **Falsifying test:** a requiresReservation=false policy cannot create a race
  window; every reservation lifecycle end decrements exactly once; cap-lock grief
  is bounded as specified.

### B-11 — Theorems B-1 / B-2 / B-3 NOT PROVEN
- **Finding:** B-1: R9 omits the prefund debit (transient `−(prefund + w_i)` dip
  mid-bundle); R2/R3 equations wrong; induction list incomplete. B-2: write-set
  omits the shared registry global total that shipped `checkGlobalCaps` reads
  (S2 Y-8); the theorem must be restated — isolation holds against users /
  per-policy faults / code faults, NOT against the shared operator (S3). B-3:
  postOp-revert charge reachability NOT PROVEN (no trigger found).
- **Fix:** Re-prove B-1 on the corrected §2 table with the prefund debit included;
  complete the B-2 write-set and restate the theorem with the shared-operator
  qualification; either find a reachable postOp-revert trigger or restate B-3's
  scope.
- **Falsifying test:** the corrected induction holds on a live `handleOps` trace
  including a prefund-tight bundle; a shared-operator action that breaks isolation
  is either impossible or explicitly listed as a trust assumption.

### B-12 — Cross-policy (b) FAIL for stake; (c)(d)(e) qualified
- **Finding:** (b) one Paymaster CAN withdraw another policy's stake (FAIL);
  deposit/escrow PASS-conditional on B-CUSTODY shipping. (c) shared reserver can
  `markFailed` across all policies. (d) shared guardian/monitor; correlated
  B-STALE halt on monitor outage. (e) shared registry admin + shared timelock
  owner can change any policy's parameters.
- **Fix:** Close the stake-withdrawal path (same gate + custody as deposits);
  decide whether the shared-reserver / shared-guardian / shared-admin
  qualifications are acceptable and record them as explicit trust assumptions;
  if not acceptable, split the roles per policy.
- **Falsifying test:** an attempted cross-policy stake withdrawal reverts; the
  recorded trust assumptions match the code's role assignments.

### B-13 — Binding postOp figures refuted as measurements; 650k verdict reversed
- **Finding:** True binding postOp is 431,206 gas (+ debit → 441,556–465,906);
  the design's 612,104/624,104 overstate by ~158–171k because Method A
  (`gasleft()`-delta on a directly-called `postOp`) overstates the real cost by
  ~148k (frame) / ~159k (delta) — Foundry resets the warm/cold access list at
  each top-level call boundary, plus a ~21,100 direct-call frame surcharge.
  On the true frame basis even the 650k floor clears ≥10% (28.3–32.1%), reversing
  the design §2 verdict. 700k is retained regardless (uniformity + conservatism).
- **Fix:** Re-derive all Method A-based figures (binding postOp, 650k verdict,
  debit figures) on the true frame basis; state which figures are conservative
  bounds vs true costs.
- **Falsifying test:** test 19B re-run reproduces the frame-basis binding cost;
  no design figure cites a Method A delta as a true cost.

### B-14 — Penalty-identity gap G ≈ 54,000 — open anomaly, NOT PROVEN
- **Finding:** The penalty formula implies `executionGasUsed` ≈ 423,840 for the
  control vs ~369,978 frame-decomposed; constant across variants, unattributable
  to any measured frame. It affects no verdict (all are direct measurements), but
  the penalty's absolute level is not independently reproduced.
- **Fix:** Attribute the gap to a measured frame or state it as an explicit
  unmodelled term with a bound; re-verify no verdict depends on the penalty's
  absolute level.
- **Falsifying test:** the penalty formula reproduces the measured
  `executionGasUsed` on all variants within the stated tolerance.

### B-15 — PostOp-revert charge NOT PROVEN (no reachable trigger)
- **Finding:** No reachable postOp-revert trigger was found in real `handleOps`;
  deposit delta 0. Consistent with 8.5.2 §B.2. The reverted-postOp loss case that
  motivates the float rule has no demonstrated trigger.
- **Fix:** Either construct a reachable trigger (and measure the charge), or
  restate the float rule's justification without claiming a demonstrated
  reverted-postOp loss; keep the float rule as defence-in-depth with that
  framing.
- **Falsifying test:** a constructed trigger charges the deposit in live
  `handleOps`, or the design documents the float rule as unproven-defence with
  the trigger search recorded.

### B-16 — B-11 PASS as specified, but M7 has no enforcement site
- **Finding:** B-11 passes as specified (shipped exclusion list confirms
  reservation+defender are missing today). M7 pause-drain closure is NOT PROVEN:
  no enforcement site is specified anywhere in the package; `pauseStream` /
  `cancelStream` check only existence/cancelled/paused — no reservation state —
  and the stream controller holds no reference to the reservation contract.
- **Fix:** Name the enforcement site for M7 (contract + function + line in the
  implementation plan) and the check it performs; add the reservation-contract
  reference to the stream controller if the check lives there.
- **Falsifying test:** a pause/cancel with live reservations is blocked or the
  reservations are provably settled first.

### B-17 — Validation floor CONDITIONAL PASS; G-8-B suite incomplete
- **Finding:** True validation frame 256,877 + 6,400 escrow check → ~263,277,
  12.24% headroom at 300k — conditional on test 16B measuring ≤270,000 (not
  built). Tests 14B–18B, 20B–22B are not built (15B/17B must measure the shipping
  B binary — the floor numbers here are current-paymaster + probe debit, not B
  code).
- **Fix:** Build test 16B and the remaining G-8-B suite against the shipping B
  binary when it exists; re-verify the validation floor on the B binary.
- **Falsifying test:** test 16B measures ≤270,000; the full G-8-B suite passes on
  the B binary.

## P2 — resolve or explicitly accept with a recorded decision before implementation

### B-18 — Escrow ledger shape inconsistent; "already present" claim false
- **Finding:** Ledger shape differs between §0.2 (three counters) and §8 (single
  `escrowBalance`) of `PHASE_8_5_2_ESCROW_DESIGN.md`; §8's claim the ledger is
  "already present" in the paymaster is false (zero occurrences). Single-balance
  first debit measured 10,350–13,100 — refutes the design's 22,000.
- **Fix:** Pick one ledger shape, use it consistently across all docs, and correct
  the "already present" claim; re-derive the debit figure for the chosen shape.
- **Falsifying test:** a grep over the docs finds one ledger shape only; the
  debit figure reproduces for that shape.

### B-19 — G-8 test-19 harness was deleted from /tmp; rebuilt by this re-audit
- **Finding:** The original harness was deleted; Sergeant 1 rebuilt it disposable
  in `/tmp/853b-measure/` (backup `~/workspace/853b-measure-backup/G8Test19B.t.sol`).
  `/tmp` is ephemeral — the harness survives only via the backup. The repo has no
  19B tests (read-only audit; none were added).
- **Fix:** If the measurements must be reproducible later, move the harness into
  the repo as a documented, clearly-labelled measurement-only test (or keep the
  backup and record its location); do not let the only copy live in `/tmp`.
- **Falsifying test:** a fresh checkout + the recorded command reproduces the
  measurements.

### B-20 — B-C14's scope: the §2 table is wrong, not just incomplete (process note)
- **Finding:** The re-audit's B-C14 verdict is DISPROVEN, not NOT PROVEN. The
  design's own claims register (B-C1–B-C14) therefore cannot be used as a
  checklist for implementation readiness — B-C1, B-C2, B-C9 are downgraded to
  NOT PROVEN.
- **Fix:** Do not cite B-C1–B-C14 as established until the rewritten §2 table is
  re-audited; treat the register as open items.
- **Falsifying test:** a fresh independent re-audit of the rewritten table returns
  B-C14 PROVEN.

## Standing notes

- No live exposure today: design-only phase, no escrow funded, no deployment.
  The ungated withdrawal paths (B-03) are the highest-priority fix because they
  are reachable in shipped code today.
- The Option B topology itself survives (per-policy deposits structurally
  isolating; B-TOP proof sound). What fails is the specification of the mechanisms
  that are supposed to make B safe.
- The 8.5.2 review's provisional numbers that this re-audit corrects: FRAME
  5,000 → measured 6,545–6,644; binding postOp 612,104/624,104 → measured
  431,206 (+ debit 441,556–465,906); 650k floor "fails" → passes on frame basis;
  single-balance first debit 22,000 → measured 10,350–13,100.
