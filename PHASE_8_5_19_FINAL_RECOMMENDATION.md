# Phase 8.5.19 — Final Recommendation (Coordinator)

**Phase:** 8.5.19 (R-23 D2-C / D2-R Remediation Design Authorization).
**Baseline:** commit `46de9a1` (Phase 8.5.18, PARTIALLY MITIGATED).
**Status:** DESIGN ONLY. No production contract modified; no merge, no
ship, no deployment, no PHRS. Prototypes live in isolated worktrees
only. This phase stops here — implementation/merging waits for explicit
owner approval.

## Verdict

# D2-C and D2-R independently proven safe.

Both designs are proven safe as mechanisms, each on its own tree and
both together on the combined tree. R-23 closes when both halves ship
together. Shipping is NOT authorized by this verdict: it additionally
requires the owner to overturn R-1 (D2-C) and Defect-1 part (2) (D2-R),
plus the ship gates in §4.

## 1. What was proven (coordinator-verified, not carried)

| Claim | Evidence (coordinator's own runs unless marked) |
|---|---|
| D2-C closes the cancel half | 17/17 new tests re-run PASS (d2c worktree); C1-cancel 600,002 gas (S1) / 599,990 (S3); paymaster +0 B |
| D2-R closes the revoke half | 27/27 new tests re-run PASS (d2r worktree); full suite 866/2/2, the 2 failures exactly the Defect-1 part (2) pins; paymaster +0 B, lib +75 B |
| C1-revoke measured (was UNMEASURED) | S3: 586,543 / 624,399 on the D2-R tree; coordinator re-measured 581,735 / 619,591 on the combined tree — both PASS |
| Combined tree closes R-23 | S3 26/26 adversarial tests re-run PASS; R6 (revoke+cancel) closes — proven by the R6 pin failing because the victim succeeds; combined full suite 900/32/2, all 32 failures accounted for |
| Combined sizes fit | Paymaster 24,562 B (+0 B, 14 B margin preserved); lib 21,369 B (+181 B, cheaper than the +204 B sum); reservation −278 B |
| Combined gas fits 650k | Worst combined C1 is pause at 619,806 (30,194 headroom); worst across all trees is D2-R-tree revoke opReverted at 624,399 (25,601 headroom); 700k NOT required (4th ruling) |
| F-S1-1 intact | Zero new functions in either diff (S3 finding (g)); all six explicit-owner-decision conditions hold; no privileged adopt-surplus/unbrick function introduced |
| No withdrawal bypass | Neither diff touches any withdrawal path; funding ledger and registry agree on every settled op (accounting proofs §2–§4) |
| No silent loss | Every fallback settlement is observable via `SpendSettled` + fallback event + `settled` mark; retries are idempotent no-ops |

## 2. The three sergeant verdicts (reconciled)

- **S1 (D2-C): SAFE TO IMPLEMENT**, conditional on the owner
  overturning R-1. Confirmed in full by the coordinator (17/17) and
  by S3 (all cancel-path attacks close; N-D2C-1 reservation change
  genuinely safe).
- **S2 (D2-R): SAFE AS A MECHANISM, NOT safe to ship yet.** The
  "not yet" rested on two things: the owner decision (still open) and
  C1-revoke unmeasured. The second is now closed — S3 measured it and
  the coordinator re-measured it on the combined tree. Only the owner
  decision remains for D2-R's mechanism itself.
- **S3 (adversarial): D2-C SAFE (conditional), D2-R SAFE AS A
  MECHANISM, combined R-23 CLOSES.** Confirmed in full by the
  coordinator (26/26 re-run; combined sizes and C1-revoke
  re-measured). No contradiction between the three reports was found;
  S3's one correction of S2 (C1-revoke measured) and S1's one
  correction of S3b (N-D2C-1: the reservation fix) are both recorded
  as corrections, not contradictions.

## 3. Residuals (what shipping does NOT fix)

- **S3F1 HIGH — stipend-burn drain persists on EVERY tree including
  combined.** A malicious controller that burns the 48,000-gas
  stipend (empty returndata, no selector) still drains; measured
  reverted-postOp gas 141,060 (per-op drain lower bound). Requires a
  malicious controller; key separation is the only mitigation. This is
  the one remaining R-23-shaped hole after both halves ship, and it
  must stay in the threat model — R-23's closure is conditional on the
  honest-controller assumption, exactly as D2-P's was.
- **S3F2 MEDIUM — silent zero-accrued settle.** Accrued 0 +
  cancelled-read false settles base-only with no fallback event on any
  tree. Recorded but unobservable via events. Mitigation: the
  detector should also key on `SpendSettled` with `streamPortion == 0`.
- **S3F3 MEDIUM — misbehaving-controller redirection is real.**
  Visible via fallback events and budget-bounded (`InsufficientBudget`
  on a 0.002-ether budget).
- **S3F4 LOW — stale `settle` comment** in the D2-C tree still claims
  a revert on cancelled streams. Ship-time doc fix.
- **S3F5 LOW — CH-27 shared-deployment residual marginally widened**
  by D2-C.
- **D-13 stays C, N-CFG-3 stays NP.** Neither design proves the
  degraded δ/2 bound; neither may be cited as proving it.
- **B2-9r does NOT extend to the D2 trees.** Fresh re-enumeration over
  the shipped D2 tree is required before any ship claim (scope: 5 new
  transitions, enumerated in the adversarial report).
- **F-S1-1 (a) remains an explicit owner acceptance, not a fix.**
  Unchanged by this phase.

## 4. Ship gates (all must clear before merging/shipping)

1. **Owner decision: overturn R-1** (lib + reservation `settle`
   defence) for D2-C, accepting the one-`maxSpendPerTx` per-op
   overrun bound and residual F1.
2. **Owner decision: overturn Defect-1 part (2)** for D2-R.
3. **B2-9r re-enumeration over the D2 tree** (combined).
4. **Detector C4:** add `StreamCancelledFallbackToBase` (D2-C) and
   `StreamSpenderRevokedFallbackToBase` (D2-R) to the detector, plus
   the S3F2 `SpendSettled(streamPortion == 0)` key.
5. **Pin updates (not deletions):** the 21 D2-C reversed pins + the 2
   D2-R reversed pins must be updated to assert the new behaviour,
   recording the owner decisions that authorize the change.
6. **SDK ABI regen** (neither fallback event is in the generated
   ABIs yet).
7. **Stale comment fix** (S3F4) and the `actualGasCost` hygiene note
   (S1 §9).
8. **Final full-suite + SDK re-run on the merged tree** (the merged
   tree is the combined tree + the pin updates; its numbers must be
   re-measured, not carried from the prototype trees).

## 5. Final summary (as required by the brief)

- **Audited commit:** `46de9a1` (design baseline). Prototype commits:
  D2-C `c2cc9bc` (worktree `~/workspace/8519-d2c/`); D2-R uncommitted
  (worktree `~/workspace/8519-d2r/`); combined uncommitted (worktree
  `~/workspace/8519-combined/`); adversarial harness worktree
  `~/workspace/8519-s3/`. Production master untouched.
- **Exploit reproduction (from 8.5.18, preserved):** cancel 382,607
  gas; in-bundle pause 392,496; out-of-band pause 417,045; two-episode
  loss 0.161688 ether; 5-victim equal-fee attacker gain +140,584 gwei;
  spender-revoke 395,111 gas, repeatable. All three trigger classes
  close on the combined tree (S3 26/26 + coordinator re-run).
- **Actual sponsor economic loss and beneficiary value:** on the
  baseline the drain's per-episode loss is up to `H_halt` + one op
  charge, with the beneficiary receiving the full charge while the
  ledgers record nothing. On the combined tree every charge is
  recorded (accounting proofs §4), so the loss becomes a visible,
  budget-bounded cost, not an unaccounted drain.
- **Attacker privilege requirements:** stream owner only (pause /
  cancel / revoke are all stream-owner actions — S1 privilege matrix,
  unchanged by either design). No guardian, reserver, or ordinary-user
  privilege is required; the operator-as-beneficiary needs no
  privilege beyond submitting the bundle.
- **Changed contract files (prototypes only):**
  `contracts/GasPassPaymasterLib.sol` (D2-C +129 B, D2-R +75 B,
  combined +181 B), `contracts/SponsorshipReservation.sol` (D2-C
  −278 B). Paymaster +0 B on every tree. No production file changed.
- **Full test results:** baseline 841/0/2; D2-C tree 837/21/2 (21 =
  reversed pins); D2-R tree 866/2/2 (2 = reversed pins);
  combined 900/32/2 (32 = 21 + 2 + 8 duplicates + 1 R6 pin failing
  because the drain is closed); S3 adversarial 26/26 on combined
  (coordinator re-run: 43/47 in that file, the 4 failures being
  inherited drain pins failing because the victims now succeed).
  SDK vitest 142/142 throughout.
- **Gas and size margins:** paymaster 24,562 B (14 B margin);
  worst combined C1 619,806 (30,194 headroom under 650k); worst
  overall C1 624,399 (25,601 headroom); validation M2 289,426
  (10,574 headroom under 300k). See the size-and-gas report.
- **Regressions:** none unexpected. The only failing tests on any
  prototype tree are the pins the designs reverse by design, the
  inherited duplicates, and the R6 pin (which fails because the drain
  it pins is closed).
- **Remaining attack paths:** stipend-burn (S3F1, HIGH); silent
  zero-accrued detection gap (S3F2); misbehaving-controller
  redirection (S3F3, bounded + visible).
- **F-S1-1 conditions:** all six intact (see accounting proofs §3,
  I-R4, and S3 finding (g)).
- **Is R-23 genuinely fixed?** As a *design*: yes, conditional on
  both halves shipping together plus the owner overturning R-1 and
  Defect-1 part (2). As a *shipped property*: not yet — nothing is
  merged, and the ship gates in §4 are open. R-23 remains OPEN until
  both trigger classes are independently proven closed on the shipped
  tree, which requires a post-merge re-audit.

## 6. Stop condition

Stopped after the reports, per the brief. No implementation merged, no
deployment, no submission, no PHRS spent. Awaiting explicit owner
approval before implementation or merging.
