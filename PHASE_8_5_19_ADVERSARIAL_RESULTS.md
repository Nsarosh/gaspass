# GasPass Phase 8.5.19 — Adversarial Review (Sergeant 3)

**Role:** Independent adversarial review of the D2-C (Sergeant 1) and D2-R (Sergeant 2) designs.
**Scope:** DESIGN + isolated prototype + verification ONLY. No merging, shipping, deployment, mainnet, PHRS, or keys.
**Baseline:** `~/workspace/pharos-gaspass/`, master, HEAD `46de9a1` (Phase 8.5.18, PARTIALLY MITIGATED).
Baseline re-verified by me: **Forge 841 passed / 0 failed / 2 skipped (61 suites)**; SDK vitest 142/142.
Baseline sizes: GasPassPaymaster **24,562 B (14 B margin to EIP-170 24,576 B)**,
GasPassPaymasterLib **21,188 B**, SponsorshipReservation **11,154 B**.

**Worktrees**
| Tree | Path | Branch / state |
|---|---|---|
| S3 (mine — harness + this report) | `~/workspace/8519-s3` | `phase-8.5.19-s3`, from `46de9a1` |
| Combined D2-C+D2-R (built by me) | `~/workspace/8519-combined` | `phase-8.5.19-combined`, from `46de9a1` |
| D2-C prototype (Sergeant 1) | `~/workspace/8519-d2c` | `phase-8.5.19-d2c`, commit `c2cc9bc` on `46de9a1` |
| D2-R prototype (Sergeant 2) | `~/workspace/8519-d2r` | UNCOMMITTED changes on `46de9a1` (read in place, not committed) |

**Attack harness:** `~/workspace/8519-s3/tests/regression/Phase8519S3Adversarial.t.sol`
(copied verbatim into the d2c, d2r and combined worktrees). Two contracts:
`Phase8519S3AdversarialTest is Phase8518R23PauseFixTest` (bundle attacks via etched real
EntryPoint v0.7.0) and `Phase8519S3AdversarialGasTest is GasPassHarness` (C1 gas + mock-controller attacks).
Every test asserts the SECURE outcome; a FAIL on a tree is vulnerability evidence on that tree.
Fail-before was confirmed on baseline (D2-C tests 2/17 pass, 15 fail with `StreamDebitFailed`;
D2-R tests 21/27 pass, R1–R5 + V15a fail with the drain reproducing).

**Submodule repair** (applied in every worktree I created): fresh worktrees have an EMPTY
`lib/openzeppelin-contracts/`; forge must NOT auto-clone from GitHub. Repaired with a local tar copy
only (`tar --exclude=.git -cf - .` from the main repo into the worktree). Verified 475 `.sol` files
each; `forge build` works.

---

## 1. Verdicts

### D2-C — SAFE TO IMPLEMENT, conditional on the owner overturning R-1
Agrees with Sergeant 1's claimed verdict. Every cancel-path attack I ran closes on the D2-C tree;
the reservation change (N-D2C-1) is genuinely safe (verified, §6 S3F6); C1-cancel passes with 50k
headroom; sizes pass (paymaster +0 B). The revoke path is out of scope for D2-C and still drains
there, exactly as expected. Residuals F1/F2/F3 persist (see §6) but are not D2-C regressions.

### D2-R — SAFE AS A MECHANISM; ship gated on the owner decision + B2-9r re-enumeration
Agrees with Sergeant 2's claimed verdict, with one upgrade: **C1-revoke is now measured and it
PASSES** (S2 left it unmeasured). On the D2-R-only tree: C1-revoke opSucceeded **586,543 gas**,
opReverted **624,399 gas** (25,601 headroom, the tightest C1 margin in the system). On the combined
tree: 581,735 / 619,591. The remaining ship blockers are the owner decision (overturning
Defect-1 part (2)) and the B2-9r re-enumeration over the D2 trees (§7) — both policy/process, not
mechanism. The coordinator's `_verifyR3Settled` fix is sound (pure refactor, §6 S3F9).

### Combined D2-C+D2-R — R-23 CLOSES when both halves ship together
All 26 adversarial tests pass on the combined tree. All C1 variants fit under 650k (worst:
pause 619,806, 30,194 headroom). Paymaster stays at **24,562 B** (14 B margin preserved).
The merge is clean and benign — the combined lib is **cheaper than the sum of the parts**
(+181 B vs +129+75=+204 B) because the shared `if (reason.length >= 4)` catch restructure
saves bytes and gas. **R6 (revoke+cancel) closes** — proven by the R6 pin failing on the combined
tree (§3). R-23 should be considered CLOSED conditional on the owner overturning R-1 and
Defect-1 part (2), and on B2-9r re-enumeration over the D2 trees, with F1/F2/F3 as accepted
residuals (not as R-23).

---

## 2. Claims verification (sergeants' own trees)

### D2-C claims — all confirmed
- New tests **17/17 pass** in `~/workspace/8519-d2c/`.
- Sizes: paymaster 24,562 B (+0), lib 21,317 B (+129), reservation 10,876 B (−278). Match.
- Full suite **837 passed / 21 failed / 2 skipped**. The 21 failures are exactly S1's enumerated
  list, verified via `forge test --rerun`: 6 R-1 pins, 9 related cancel pins, 4 8.5.18 cancel
  drain pins, 2 reservation settle pins.
- C1-cancel re-measured by my harness: **599,990 gas** (S1 claimed 600,002; −12 gas, immaterial),
  50,010 headroom.
- C1-pause on the D2-C tree: **619,809 gas** vs 8.5.18's 624,635 (−4,826): the reservation
  `settle` no longer makes the `isStreamCancelled` external call. Both pass.

### D2-R claims — all confirmed
- New test contract **27/27 pass** in `~/workspace/8519-d2r/` (R1–R6 + inherited V-tests;
  R6 passes as the drain pin on this tree).
- Full suite **866 passed / 2 failed / 2 skipped** — exactly the 2 Defect-1 part (2) pins
  (`test_stream_revokingSpenderFallsBackToBase`,
  `test_regression_stream_revokedSpenderPostOpReverts`).
- Sizes: paymaster 24,562 B (+0), lib **21,263 B (+75)**, reservation 11,154 B (unchanged). Match.
- C1-revoke **measured by me** (was UNMEASURED in S2's doc §8): opSucceeded 586,543,
  opReverted 624,399 — PASS, 25,601 headroom.
- SDK untouched by both designs (`git diff --stat -- sdk/` empty in both trees); the 142/142
  claim is inherited from baseline, not re-measured (no SDK code changed).

---

## 3. Combined tree

Built by me at `~/workspace/8519-combined/`: D2-C via `git checkout c2cc9bc -- contracts/ tests/`,
then D2-R's lib change hand-merged (event `StreamSpenderRevokedFallbackToBase`, selector constant
`CALLER_NOT_POLICY_PAYMASTER_SELECTOR = 0x74ce0695`, catch restructured to a single
`if (reason.length >= 4)` with three selector branches: pause, cancel, revoke). D2-R test files
copied in (`Phase8519D2RRevokeFix.t.sol` + flipped `Phase8518R23PauseFix.t.sol`). The merge was
clean — no conflicts, no forced resolution. Builds cleanly.

### Sizes (combined)
| Contract | Bytes | Δ vs baseline | Limit / note |
|---|---|---|---|
| GasPassPaymaster | 24,562 | +0 | 14 B margin to 24,576 — preserved, still a cliff |
| GasPassPaymasterLib | 21,369 | +181 | cheaper than +129+75=+204 (shared length check) |
| SponsorshipReservation | 10,876 | −278 | D2-C settle simplification |

### Full suite (combined): 934 total = 900 pass / 32 fail / 2 skip
All 32 failures are accounted for — **no unexpected failure**:

| Group | Count | Tests |
|---|---|---|
| D2-C reversed pins (S1's list) | 21 | 6× `r1_*`, 9 cancel pins, 4 8.5.18 drain pins, 2 reservation settle pins |
| D2-R reversed pins (Defect-1 part (2)) | 2 | `test_stream_revokingSpenderFallsBackToBase`, `test_regression_stream_revokedSpenderPostOpReverts` |
| Inherited duplicates | 8 | V1, V7a, V7b, V9a each run in 2 extra contracts (D2-R's child + my S3 child, both inheriting `Phase8518R23PauseFixTest`) — same pins, re-run under inheriting contracts |
| R6 residual pin | 1 | `test_R6_revokePlusCancel_stillDrains_residualPin` — **fails because the drain is CLOSED**: the victim SUCCEEDS on the combined tree, so the pin asserting `success=false` fails. This failure IS the proof R6 closes. |

Arithmetic check: baseline 841 passed; combined loses the 23 reversed pins from the pass set
(841−23=818), adds 17+27+47=91 tests (D2-C 17, D2-R 6 own + 21 inherited, S3 26 own + 21
inherited), and 9 of the added tests fail (R6 + 8 duplicates): 818+91−9=900. ✓
No previously-passing test newly fails.

### (a) R6 — CLOSED on the combined tree (and on D2-C alone)
- Combined tree: D2-R contract's R6 pin fails with "victim op must report success=false" —
  the victim succeeds. S3A1 (revoke+cancel, §4) passes. S3A5 (5 victims, revoke+cancel, 2:1 fees)
  passes — the fee-flip profit is gone.
- D2-C-only tree: S3A1 passes — the D2-C primary branch fires first (cancelled read → fallback),
  so the revoke never matters. D2-C alone also closes R6.

---

## 4. Attack results — S3 harness matrix (26 tests)

Command (each worktree):
`forge test --match-contract "Phase8519S3AdversarialTest|Phase8519S3AdversarialGasTest"`

| Test | Attack | Baseline 46de9a1 | D2-C only | D2-R only | Combined |
|---|---|---|---|---|---|
| S3A1 | revoke+cancel, one victim | FAIL (drain) | PASS | FAIL (cancel) | **PASS** |
| S3A2 | pause+revoke+cancel triple trigger | FAIL (drain) | PASS | FAIL (cancel) | **PASS** |
| S3A3 | revoke+cancel + reservation | FAIL (drain) | PASS | FAIL (cancel) | **PASS** |
| S3A4 | victim BEFORE triggers (control) | PASS | PASS | PASS | **PASS** |
| S3A5 | 5 victims, revoke+cancel, 2:1 fees | FAIL (drain) | PASS | FAIL (cancel) | **PASS** |
| S3A6 | 10-episode mixed loop (cancel→revoke→pause) | FAIL (drain) | FAIL (ep.1 revoke) | FAIL (cancel) | **PASS** |
| S3A7 | two policies, shared controller, revoke A only | FAIL (A drains) | FAIL (A revoke) | PASS | **PASS** |
| S3A8 | revoke AFTER postOp (next validation denies) | PASS | PASS | PASS | **PASS** |
| S3A9a | direct settle by non-paymaster | PASS (reverts) | PASS | PASS | **PASS** |
| S3A9b | reserve against cancelled stream | PASS (reverts) | PASS | PASS | **PASS** |
| S3A9c | double-settle after cancel | FAIL (stays Pending) | PASS | FAIL (cancel) | **PASS** |
| S3A10 | withdrawal gating after fallback settle | FAIL (drain) | PASS | FAIL (cancel) | **PASS** |
| S3A11 | revoke fallback, retry is idempotent no-op | FAIL | FAIL (no D2-R) | PASS | **PASS** |
| S3A12 | pause+revoke fallback, retry idempotent | FAIL | FAIL (no D2-R) | PASS | **PASS** |
| S3G1 | C1-revoke, burning defender, opSucceeded | FAIL (`StreamDebitFailed`) | FAIL | PASS | **PASS** |
| S3G2 | C1-revoke, burning defender, opReverted | FAIL | FAIL | PASS | **PASS** |
| S3G3 | C1-cancel, burning defender, opReverted | FAIL | PASS | FAIL (cancel) | **PASS** |
| S3G4 | C1-pause, burning defender, opReverted | PASS | PASS | PASS | **PASS** |
| S3G5 | C1-revoke+pause, burning defender, opReverted | FAIL | FAIL | PASS | **PASS** |
| S3G6 | direct revoke-fallback postOp gas table | FAIL | FAIL | PASS | **PASS** |
| S3M1 | mock controller burns whole 48k stipend, empty returndata | PASS = drain reproduces | PASS = drain reproduces | PASS = drain reproduces | **PASS = drain reproduces** |
| S3M2 | always-cancelled controller redirects all spend to base | FAIL | PASS | FAIL (cancel) | **PASS** |
| S3M3 | always-revoked controller redirects all spend to base | FAIL | FAIL (revoke) | PASS | **PASS** |
| S3M4 | lie: status reads live, stream cancelled internally, zero accrued | PASS = silent | PASS = silent | PASS = silent | **PASS = silent** |
| S3M5 | lie with accrued: secondary cancel branch catches it | FAIL | PASS | FAIL (cancel) | **PASS** |
| S3M6 | redirection bounded by sponsor budget (`InsufficientBudget`) | FAIL | PASS | FAIL (cancel) | **PASS** |

Notes on the matrix:
- **S3M1 "PASS" means the attack SUCCEEDS** (the stipend-burn drain reproduces) — it is
  vulnerability evidence, not a pass. It passes on EVERY tree including combined (finding S3F1).
- **S3M4 "PASS" means the silent zero-accrued settle reproduces** — finding S3F2, also on every tree.
- S3A6 on the combined tree: total charged 4,854,888,000,000,000 wei over 10 episodes;
  SHORT_obs delta −4,474,000,000,000 wei = **−447.4 gwei/episode**, in band with the pause
  (−446/episode) and cancel (−445/episode) residues measured previously. ~2,235 episodes to
  reach −δ. No residue accumulation.
- S3A7 (cross-policy isolation): two paymaster units sharing one stream controller; revoking
  policy A's spender leaves policy B's victim debiting its stream normally. T12 ("one revoke
  drains many policies via a shared paymaster") is unreachable — `setPolicyAllowed` reverts
  `PaymasterAlreadyBound` for a second policy on one paymaster (verified empirically).
- Harness corrections made during the work (not design flaws): (1) "Stack too deep" fixed by
  extracting assertion tails into `_verify*` helpers (coordinator's R3 pattern); (2) S3A7
  rewritten as two paymaster units sharing one controller (one paymaster serves exactly one
  policy); (3) mock struct destructure bug — `spent` is the 4th field of `MockStream`, not the
  5th; (4) S3A10 SHORT_obs assertion compared post-withdrawal to the pre-bundle value instead
  of the post-settle value; (5) S3A7 registry assertion — see S3F7 below; (6) S3A6 reworked to
  reset (re-authorize / unpause) the stream between revoke/pause episodes instead of always
  creating a fresh one, because `setStream` is frozen while funded unless the current link is
  cancelled (Change-8 freeze, S3F8).

---

## 5. Gas — (e) combined C1 worst cases

Command: `forge test --match-contract "Phase8519S3AdversarialGasTest" -vv` (log lines carry the numbers).
Floor: 650,000 gas. All measurements use the burning-defender worst-case unit
(reservation + 0.01-ether burn after an 8-entry spend, same rig as 8.5.18 C1).

| Case | D2-R-only tree | D2-C-only tree | Combined tree | Floor headroom (combined) |
|---|---|---|---|---|
| C1-revoke, opSucceeded (S3G1) | 586,543 | — (no D2-R) | 581,735 | 68,265 |
| C1-revoke, opReverted (S3G2) — binding | 624,399 | — (no D2-R) | 619,591 | 30,409 |
| C1-cancel, opReverted (S3G3) | — (no D2-C) | 599,990 | 599,990 | 50,010 |
| C1-pause, opReverted (S3G4) | 624,664 | 619,809 | 619,806 | 30,194 |
| C1-revoke+pause, opReverted (S3G5) | 624,411 | — (no D2-R) | 619,603 | 30,397 |
| Direct revoke fallback, opSucceeded (S3G6) | 505,819 | — | 505,869 | — |
| Direct revoke fallback, opReverted (S3G6) | 518,326 | — | 518,376 | — |

**All C1 variants fit under 650k on every tree where their fallback exists. Worst case on the
combined tree is C1-pause at 619,806 (30,194 headroom); worst overall is C1-revoke opReverted
on the D2-R-only tree at 624,399 (25,601 headroom).** The combined tree is slightly cheaper
than the D2-R-only tree on revoke/pause because the shared catch restructure saves gas.
(S2's direct-postOp figure of 466,358 was measured on a different fixture without a reservation
layer; my S3G6 rig wires a reservation, hence 505,869 — both well under the floor.)

---

## 6. Findings

### S3F1 — HIGH (residual, pre-existing): F1 stipend-burn drain persists on ALL trees including combined
A malicious controller that burns the whole 48k `spend` stipend and returns empty returndata
still makes `postOp` revert `StreamDebitFailed` with NO settlement recorded (S3M1 passes on
baseline, D2-C, D2-R and combined). Measured reverted-postOp gas (lower bound of the per-op
drain): **141,060 gas** (combined; 141,138 on D2-C; 141,060 on D2-R). The per-op drain is the
full reverted-postOp charge (~141k gas × gas price) with nothing recorded against any ledger.
Condition: requires a malicious/misbehaving controller — the honest controller never burns the
stipend. Not introduced by either design; neither design claims to fix it. Ship decision must
accept this residual or add a stipend-exhaustion guard (out of scope for 8.5.19).

### S3F2 — MEDIUM (pre-existing detection gap): F2 silent zero-accrued path
A stream that reports cancelled with zero accrued settles silently with ZERO fallback events of
any kind (S3M4 passes on all trees: settles recorded, no event). A cancelled-stream settle is
indistinguishable from a normal settle in the event log when nothing has accrued. Pre-existing,
not introduced by either design. Observability gap, not a funds loss.

### S3F3 — MEDIUM (bounded): F3 misbehaving-controller redirection is real
An always-cancelled / always-revoked controller redirects ALL stream spend to base, with
fallback events firing (S3M2/S3M3 pass on the trees with the corresponding fallback). The
redirection is VISIBLE (fallback events) and BOUNDED by the sponsor budget: S3M6 shows the
second validation reverting `InsufficientBudget` on a 0.002-ether budget. Requires a malicious
controller; the spend cannot exceed the policy budget.

### S3F4 — LOW (doc): stale `settle` comment in the D2-C tree
`SponsorshipReservation.sol` (~line 635) still says: "Reverts on terminal status (second settle
= replay), on a cancelled stream (R-1, defence in depth behind the paymaster's own check), and
on an unknown hash." The code no longer reverts on a cancelled stream. Ship-time doc fix
needed (same class as S1's F9).

### S3F5 — LOW (residual widening): CH-27 shared-deployment residual marginally widened by D2-C
The stored paymaster could already settle ANY policy's reservation on a shared ledger for live
streams; D2-C extends that to cancelled streams. Low severity; the per-policy deployment
procedure is the mitigation. Note: the `settle` status check runs FIRST, before the caller gate.

### S3F6 — INFO (verified safe): N-D2C-1 reservation change opens no new path
Removing `ReservationStreamCancelled` from `SponsorshipReservation.settle` is genuinely safe:
- CallerNotPaymaster gate intact — direct settle by a non-paymaster still reverts (S3A9a).
- Reserve-against-cancelled-stream check kept (S3A9b).
- Double-settle blocked by the status gate (S3A9c passes on D2-C and combined; the second
  settle reverts `InvalidReservationStatus`).
- Settle still requires Pending/Reserved status + a paymaster caller + a known reservation;
  the settled cost is already in the quota ledgers, so availability moves by exactly `-(settled)`
  net across the lifecycle. S3A3 and S3A10 confirm reservations settle AND free quota on the
  cancel/revoke fallback paths.

### S3F7 — INFO (harness correction, not a design flaw): quota-ledger over-record is by design
My first S3A7 assertion assumed `registry.getUserSpent(policy) == UserOperationEvent.actualGasCost`.
That is wrong. The registry deliberately records `settledCost = actualGasCost(pre-postOp) +
650,000 gwei reserve` for the QUOTA ledgers (Finding 1 / O-E1: "quota can only deplete faster
than the deposit, never slower"), while the funding ledger `settledSpent` records the
RECONSTRUCTED true charge (`_reconstructSettledCharge`). Measured: registry(policy A) 920,153
gwei vs UOE 637,186 gwei; difference 282,967 = 650,000 − actual postOp gas (367,033). The
corrected assertion (registry within [UOE cost, UOE cost + 650k]) passes on all trees. Both
designs are consistent with this pre-existing documented behavior.

### S3F8 — INFO (pre-existing operational constraint): `PointersFrozenWhileFunded` blocks re-linking after revoke/pause
`setStream` calls `_requirePointersNotFrozen()` UNLESS the currently-linked stream is cancelled.
After a revoke or pause episode the link is not cancelled, so the paymaster cannot be re-linked
to a fresh stream while funded; the operator must re-authorize / unpause the stream (or unfund
to re-link). Pre-existing Change-8 freeze, not introduced by either design. My S3A6 loop hit
this and was reworked to reset the stream between episodes.

### S3F9 — INFO (verified sound): coordinator's `_verifyR3Settled` fix
The R3 test failed to compile with "Stack too deep"; the coordinator extracted its assertion
tail into a `_verifyR3Settled` helper (`Phase8519D2RRevokeFix.t.sol:208`). Verified sound: pure
extraction, same assertions in the same order over the same values, behaviour unchanged; R3
passes with it.

### S3F10 — INFO (positive): the combined merge saves bytes and gas
The shared `if (reason.length >= 4)` + single `bytes4 sel` catch restructure makes the combined
lib +181 B vs the +204 B sum, C1-cancel 599,990 vs S1's 600,002 (−12 gas), and C1-pause
619,806 vs 8.5.18's 624,635 (−4,829 gas, because reservation `settle` no longer calls
`isStreamCancelled`). The interaction is benign and slightly cheaper.

---

## 7. Known-weak points (a)–(g), answered

**(a) R6 / combined tree — CLOSED.** See §3. The R6 pin fails on the combined tree because the
victim succeeds; S3A1 and S3A5 pass. D2-C alone also closes R6 (primary cancelled branch fires
first).

**(b) F1 / F2 size — both real, measured.** F1: stipend-burn drain reproduces on every tree
including combined; per-op drain lower bound **141,060 gas** of reverted postOp with no
settlement recorded (S3F1). F2: silent zero-accrued settle confirmed on every tree; zero
fallback events (S3F2).

**(c) F3 redirection — real, visible, budget-bounded.** Always-cancelled / always-revoked
controllers redirect all stream spend to base; fallback events fire; the second validation
reverts `InsufficientBudget` on a 0.002-ether budget (S3F3).

**(d) N-D2C-1 reservation change — genuinely safe.** Verified in §6 (S3F6): caller gate intact,
reserve check kept, double-settle blocked, quota freed correctly.

**(e) Combined gas — all C1 variants under 650k.** See §5. Worst: pause 619,806 (30,194 headroom);
revoke opReverted 619,591 (30,409); cancel 599,990 (50,010).

**(f) Combined size — paymaster 24,562 B ≤ 24,576 B.** 14 B margin preserved (§3). The margin is
unchanged-thin: any future paymaster change is still a cliff.

**(g) Previously closed findings — none reopened by either design.**
- **F-S1-1:** NOT reopened. Neither design adds any function (zero new `function` lines in
  either contracts diff); no privileged adopt-surplus/unbrick function; no new entry points;
  SDK untouched. All 6 owner conditions (a) remain intact.
- **D-3:** already REFUTED/DELETED in Phase 8.5.13. Neither design reintroduces an executable
  D-3 definition — they add fallback branches, not a D-3 definition. Nothing to reopen.
- **B2-9r:** PROVEN for the `46de9a1` tree only (Closer 15, count 2 of 2). It does NOT extend
  to the D2 trees. The designs add new transitions that were NOT in the Closer 15 enumeration:
  (1) debitStream primary: cancelled stream → emit `StreamCancelledFallbackToBase`, return 0
  instead of reverting `StreamDebitFailed`; (2) debitStream catch: `StreamIsCancelled` selector
  → same fallback; (3) debitStream catch: `CallerNotPolicyPaymaster` selector → emit
  `StreamSpenderRevokedFallbackToBase`, return 0; (4) `SponsorshipReservation.settle`: no longer
  reverts `ReservationStreamCancelled` — settles a reservation whose stream is cancelled
  (Pending/Reserved → Settled, quota freed); (5) combined: the three catch branches share one
  `if (reason.length >= 4)` + single `bytes4 sel` read. **Re-enumeration over the D2 trees is
  REQUIRED before any ship claim.** I did not re-enumerate B2-9r myself (that is a closer's job);
  the list above is the re-enumeration scope.
- **U-7:** not bypassed. Reservation `settle` still requires the settler to be the policy's
  paymaster (registry leg or stored leg); S3A9a confirms the `CallerNotPaymaster` gate; the
  status check runs first. D2-C removes only the cancelled-stream check, not the caller check.
- **Previously closed CH findings:** the combined full suite's 32 failures are exactly the
  reversed pins + inherited duplicates + R6 (§3); the pass-count arithmetic (841−23+91−9=900)
  shows **no previously-passing test newly fails**.

---

## 8. Reproduction

```bash
export PATH="$HOME/.foundry/bin:$PATH"
# Baseline (untouched master): forge test            # 841/0/2
# D2-C tree:   cd ~/workspace/8519-d2c   && forge test   # 837/21/2
# D2-R tree:   cd ~/workspace/8519-d2r   && forge test   # 866/2/2
# Combined:    cd ~/workspace/8519-combined && forge test # 900/32/2 (see §3)
# Harness only (any tree):
forge test --match-contract "Phase8519S3AdversarialTest|Phase8519S3AdversarialGasTest"
# Gas numbers (log lines):
forge test --match-contract "Phase8519S3AdversarialGasTest" -vv
# Sizes:
forge build --sizes
# Failure list (combined):
forge test --rerun
```

**Preserved R-23 evidence (not downgraded):** real EntryPoint cancel trigger 382,607 gas;
in-bundle pause 392,496 gas; out-of-band pause 417,045 gas; two-episode loss 0.161688 ether;
five-victim equal-fee attacker net gain 140,584 gwei; spender-revoke third drain trigger
395,111 gas (S2 rig) / 392,193 gwei (S1 rig), repeatable. The combined tree closes all three
trigger classes (cancel, pause, revoke) in-bundle and out-of-band; the only remaining drain
is the malicious-controller stipend burn (S3F1).

**Selectors verified with `cast keccak`:** `StreamIsPaused()` 0xe7d84919;
`StreamIsCancelled()` 0xa209a345; `CallerNotPolicyPaymaster(address,bytes32)` 0x74ce0695.
Event topic `StreamCancelledFallbackToBase(bytes32,uint256)` = 0x38e50b68…;
`StreamSpenderRevokedFallbackToBase` topic prefix 0xf5635154…

**Ship-time checklist (both designs):** (1) owner overturns R-1 and Defect-1 part (2);
(2) B2-9r re-enumeration over the D2 trees (scope in §7g); (3) fix the stale `settle` comment
(S3F4); (4) accept residuals S3F1/S3F2/S3F3 or scope their fixes; (5) paymaster margin is 14 B —
any further paymaster change needs a size check first.
