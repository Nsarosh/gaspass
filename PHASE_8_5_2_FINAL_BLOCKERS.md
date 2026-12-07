# Phase 8.5.2 — Final Blockers

- **Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, HEAD `c1184b9`.
- **Review verdict:** **FAIL — IMPLEMENTATION PROHIBITED** (see `PHASE_8_5_2_FINAL_ADVERSARIAL_REVIEW.md`).
- **Scope:** consolidated blockers from the final adversarial review. Each blocker names the failing property, the finding, the fix, and the falsifying test that would prove the fix. P0 = blocks any implementation. P1 = blocks acceptance of the affected property. P2 = must be fixed before implementation but does not alone block the property.

## P0 blockers

### B-1 — `withdrawFromEntryPoint` gate: wrong gate in the primary doc, omitted from the implementation spec
- **Property:** (4) Withdrawal isolation — FAIL.
- **Finding:** Escrow Design §§2, 9 state the gate as F-only (`amount ≤ deposit − totalEscrowOutstanding`); Accounting Model eq. 9 and RD-14 §3 specify F−R. RD-14 §4 proves the F-only gate leaves live reservations' revert exposure unbacked. The §8 implementation spec omits the gate entirely for the currently ungated live function (`GasPassPaymaster.sol:974–980`).
- **Fix:** reconcile the gate to F−R in every doc; add the gate (and the `creditEscrowFromFloat` F−R gate) to §8 as modifications of existing code.
- **Falsifying test:** fund `D = 3W'`, `E = 2W'`, one live reservation `R = W'`; owner calls `withdrawFromEntryPoint(to, W')` — must revert (F−R = 0); then the reserved op's `postOp` reverts — `F` must stay ≥ 0.
- **Refs:** `PHASE_8_5_2_FINAL_ADVERSARIAL_REVIEW.md` §4.1–4.2 (X-13, X-14).

### B-2 — Immutable `escrowPaymaster` silently defeated by paymaster migration
- **Property:** (5) P-FREEZE / pointers — FAIL.
- **Finding:** the immutable field can never follow a paymaster migration (RD-6 §6 contemplates A→B). After migration, defender/stream-controller freeze gates read the drained old paymaster's `totalEscrowOutstanding() == 0` forever — permanently unfrozen while B holds escrow — undetectable, since `pointerAgreement()` never checks `escrowPaymaster`. Same failure at deployment from a wrong constructor argument.
- **Fix:** either forbid paymaster migration without redeploying defender/stream controller with a new `escrowPaymaster`, or replace the immutable field with a frozen stored pointer; add `escrowPaymaster` agreement checks to `pointerAgreement()`.
- **Falsifying test:** deploy A + defender (`escrowPaymaster = A`); fund escrow on A; migrate to B per RD-6 §6; call `defender.setRegistry(attackerRegistry)` — must revert.
- **Refs:** Final Review §5.2 (X-17).

### B-3 — `pointerAgreement()` clause (iii) unimplementable; view enforces nothing
- **Property:** (5) P-FREEZE / pointers — FAIL.
- **Finding:** clause (iii) ("the registry's paymaster binding for every policy with `E_p > 0` equals `address(this)`") cannot be implemented — `_policies` is a mapping (`GasPassRegistry.sol:261`), no on-chain policy enumeration exists. The view enforces nothing and `fundPolicy` never checks it.
- **Fix:** drop or re-specify clause (iii) with an enumerable policy set; make `fundPolicy` check the agreement (or state explicitly it is a runbook-only diagnostic and name the on-chain check that replaces it).
- **Falsifying test:** attempt to implement clause (iii) against the registry as written — no enumeration exists; deploy with a miswired registry pointer and fund escrow — must be blocked on-chain.
- **Refs:** Final Review §5.3 (X-16).

### B-4 — Configure script still implements the rejected defender derivation
- **Property:** (6) Defender accounting — FAIL.
- **Finding:** `ConfigureGasPass.s.sol:86–92, 337–390` implements the OLD derivation (cap = funded deposit, threshold = cap/window) with no validation; `_preChecks` (`:266–308`) never reads or validates defender values; Escrow Design §8 lists no script change. As specified, deployment configures exactly the unpassable derivation the 8.5.1-D audit rejected.
- **Fix:** carry the corrected derivation into the script with the stated rejections (cap `= D0 − H_MIN_FLOAT`, window ∈ [600, 86400] multiple of 60, threshold `= ⌊4·cap/(5·W)⌋`); correct the §5 test spec to "trips once window spend strictly exceeds 80% of cap"; correct the `+1` bucket slop claim.
- **Falsifying test:** run Configure with env values that violate the corrected derivation (threshold `> ⌊4·cap/(5·W)⌋`, threshold 0, cap `> D0 − H_MIN_FLOAT`, window outside [600, 86400] or not a multiple of 60) — the script must reject; then drain >80% of cap in-window — the trip must fire.
- **Refs:** Final Review §6.2–6.3 (X-19, X-20).

### B-5 — FRAME gap falsifies eq. 6 (`S′ ≤ W′` by construction)
- **Property:** (1) I-E2-R — NOT PROVEN.
- **Finding:** `actualGasCost_pre` includes ~1–3k gas of EntryPoint frame overhead (innerHandleOp frame + revert-path `UserOperationRevertReason` event + `_validatePrepayment` tail) bounded by no declared limit. `S′` can exceed `W′` by `FRAME × fee` at `fee = maxFeePerGas`, so scenario 5 (`InsufficientEscrow` at settlement) is reachable for tight escrow. Solvency-neutral (covered by the float lock); liveness-relevant.
- **Fix:** add a measured `FRAME` bound to `W′`; restate U-1 as two measurements (OVH upper bound; FRAME bound); fix the OVH definition (remove `INNER_GAS_OVERHEAD`, `EntryPoint.sol:41`).
- **Falsifying test:** fund exactly `W′`; settle a reverting op at `fee = maxFeePerGas` — settlement must succeed (no `InsufficientEscrow`).
- **Refs:** Final Review §1.1–1.2 (X-1, X-2, X-7).

### B-6 — C-4 cap vs D-7b contradiction (proven empirically)
- **Property:** (7) Gas floor — NOT PROVEN.
- **Finding:** a 500k-callGas op under the design's own escrowed caps reverts `MaxSpendPerTxExceeded` (0x70efcaf7); the 100k op on the same policy succeeds. Effective callGasLimit ceiling is ~100k, not 500k. The "lower the cap to 400k" fallback is vacuous; test 19 as specified is unconstructible on an escrowed policy.
- **Fix:** state the effective ~100k ceiling for escrowed policies; restate test 19's configuration; make the fallback non-vacuous.
- **Falsifying test:** `test_g8t19_d7b_cap` (harness `/tmp/852f-measure/tests/gas/G8Test19.t.sol`) — 500k op must validate under the stated caps, or the caps must be restated to match the ~100k reality.
- **Refs:** `PHASE_8_5_2_G8_MEASUREMENT.md` §A.6.

### B-7 — Ledger shape inconsistent; "(already present)" false
- **Property:** (7) Gas floor — NOT PROVEN.
- **Finding:** Escrow Design §0.2 specifies three counters; §8 specifies a single `escrowBalance`. The debit differs by ~5,200 gas between shapes; the design's +23k matches the single-balance shape, not the specified three-counter shape. §8's claim that the ledger is "already present" is false (zero escrow state in code — only a comment at `GasPassPaymaster.sol:375`).
- **Fix:** pick ONE ledger shape and re-derive the debit, binding path and floor from it; correct the "(already present)" claim.
- **Falsifying test:** implement the chosen shape; measure first-debit gas — must match the re-derived figure (three-counter ≈ 27,200; single-balance ≈ 22,000).
- **Refs:** `PHASE_8_5_2_G8_MEASUREMENT.md` §A.3 (X-5).

### B-8 — G-8 tests 14–19 do not exist
- **Property:** (7) Gas floor — NOT PROVEN.
- **Finding:** `tests/gas/GasProfilesPhase84.t.sol` has exactly 13 tests; G-8 tests 14–19 exist only as a specification in `PHASE_8_5_2_GAS_BUDGET.md` §5. The design's acceptance gate is unrun; the validation floor (10.08%, conditional on test 16 ≤ 270,000) is a prediction, not a measurement. Test-14's 630,000 ceiling passes with only ~6–13k slack under the corrected binding.
- **Fix:** implement and run G-8 tests 14–19, in particular test 14 (ceiling) and test 16 (validation bound), against the corrected figures.
- **Falsifying test:** the G-8 suite itself, run against the corrected binding (617,304 central / 624,104 upper).
- **Refs:** `PHASE_8_5_2_G8_MEASUREMENT.md` §A.0, §A.5.

### B-9 — U-6 pending (owner decision)
- **Property:** scope — PENDING, not assumed.
- **Finding:** no owner decision is recorded anywhere in the repo. The narrowing to solvency-only isolation is honestly recorded but the decision question is mis-framed as binary; the real questions are quantitative (§4 of the U-6 record). Choosing B makes U-6 moot.
- **Fix:** owner answers the four quantitative questions in `PHASE_8_5_2_U6_DECISION.md` §4, or architecture B is adopted.
- **Refs:** `PHASE_8_5_2_U6_DECISION.md`.

## P1 blockers

### B-10 — Stream-drain misattribution: cancel does not drain; pause does; closed by droppable M7, not C-3
- **Property:** (2) Revert-drain — NOT PROVEN.
- **Finding:** on-chain re-validation re-pins a cancelled stream to `bytes32(0)` (`GasPassPaymaster.sol:2450–2460`), so the cancel variant settles base-only — C-3 closes no drain. The real drain is **pause** (`spendFromStream` reverts `StreamIsPaused`, `GasStreamController.sol:472`), closed by M7 — which the design labels droppable, which would resurrect a bounded owner-triggerable drain.
- **Fix:** make M7 non-droppable or record the pause-variant drain as an accepted residual with its exact bound (one `A_i` per live reservation); correct the C-3 attribution.
- **Falsifying test:** pause a linked stream between validation and inclusion; the op must not revert `postOp` with a deposit charge (M7) — or the residual must be bounded and recorded.
- **Refs:** Final Review §2.2 (X-3).

### B-11 — Intra-bundle variant open for legacy policies
- **Property:** (2) Revert-drain — NOT PROVEN.
- **Finding:** `_isAllowedTarget` (`GasPassPaymaster.sol:2196–2205`) hard-excludes paymaster/registry/EntryPoint/stream controller but **not** the reservation contract; C-7 is enforced only at `createPolicy`/`updatePolicy`; funding never checks `allowedTargets`; migration is unenforced off-chain. A pre-C-7 policy with the reservation contract allowlisted can be funded and attacked intra-bundle.
- **Fix:** hard-exclude the reservation contract (and defender) in `_isAllowedTarget` — 2 lines, validation-time, unconditional.
- **Falsifying test:** pre-C-7 policy with reservation contract allowlisted, funded with escrow; two-op bundle (op 1 releases op 2's reservation, op 2 settles) — op 1 must fail validation (`TargetNotAllowed`).
- **Refs:** Final Review §2.3 (X-4).

### B-12 — Early trip rests wholly on off-chain monitoring; reverted-postOp drain invisible to defender
- **Property:** (6) Defender accounting — FAIL.
- **Finding:** nothing on-chain calls `evaluateAndTrip` (repo-wide grep: zero callers); the Configure script states it (`ConfigureGasPass.s.sol:91–93, 350–352`). If the monitor is down, no trip fires, ever. Reverted-`postOp` drain never touches `_totalSpent`/`_spendPerMinute` (the `postOp` frame rolls back), so total deposit loss (settled + reverted) has no defender bound — only the float-lock plus an off-chain top-up duty. Tier 1/Tier 2 / dead-man's-switch design appears in none of the six 8.5.2 docs (0 hits); O-5 latency gap unaddressed (PAGE after 3,600 s staleness, halt up to 1 h, drain in minutes).
- **Fix:** re-state the monitor-liveness design in the 8.5.2 docs or record its absence as an open gap; state plainly that the early trip rests on off-chain monitoring and that total deposit loss has no defender bound.
- **Falsifying test:** monitor down for one full window; drain >80% of cap in-window via settled spend — no on-chain halt occurs (demonstrates the property is monitor-dependent, not on-chain).
- **Refs:** Final Review §6.4–6.5 (X-22).

### B-13 — Defender parameter setters unfrozen; backstop silently disableable while `E > 0`
- **Property:** (5)/(6) — FAIL.
- **Finding:** `setGlobalSpendCap`, `setSpendRateThreshold`, `setSpendRateWindow` (`SelfDefendingController.sol:646–670`) are admin-only with no bounds checks and not covered by P-FREEZE. An admin can set cap = 0, threshold = 0 or window = 0 and silently disable the backstop while escrow is outstanding. If the defender is `address(0)` at funding time, validation skips the cap entirely (`GasPassPaymaster.sol:1667`).
- **Fix:** freeze (or bound on-chain) the defender parameter setters while `E > 0`; add the funding-time defender check (Open Risks R4).
- **Falsifying test:** with `E > 0`, call `setGlobalSpendCap(0)` as admin — must revert; fund escrow with defender `address(0)` — must revert.
- **Refs:** Final Review §5.6, §6.5 (X-23, X-24).

### B-14 — M-P timelock has no on-chain anchor; setter inventory miscounted; `setSpender` scope inconsistent
- **Property:** (5) P-FREEZE / pointers — FAIL.
- **Finding:** no timelock contract exists; nothing requires the owner to be the timelock, so an EOA owner can call the setter directly the moment `E == 0`. Setter inventory says "eight" vs 9 in code and in the §4 table. M2 freezes `setRegistry`/`setSpender`; §4/§8 list only `setRegistry`.
- **Fix:** anchor M-P's timelock to an on-chain ownership requirement or drop the timelock claims; reconcile the inventory (9) and the `setSpender` scope across docs.
- **Falsifying test:** EOA owner calls a pointer setter directly with `E == 0` while a timelocked migration is pending — must be blocked if the timelock is claimed.
- **Refs:** Final Review §5.4–5.5 (X-18, X-21).

### B-15 — RD-4's second check adopted nowhere; M3 aggregates can diverge; E7 vacuous
- **Property:** (4)/(5) — FAIL.
- **Finding:** RD-4's second check (withdraw reverts when `E_p > 0` and reservation layer absent) appears in neither the Accounting Model nor §8. M3's duplicate float-lock aggregates (`_totalFloatLocked`, `_floatLockedByPolicy`) duplicate `_reservedByPolicy` with only a test assertion keeping them in sync. E7 references a reservation-contract flag that does not exist.
- **Fix:** adopt or explicitly reject RD-4's second check; mandate structural aliasing for the M3 aggregates (same storage as `_reservedByPolicy`); remove or specify E7.
- **Falsifying test:** fund escrow with `reservation == address(0)`; call `withdrawEscrow` — must revert if the second check is adopted; mutate one aggregate path and assert the other diverges (must be impossible by construction).
- **Refs:** Final Review §4.3–4.4, §3 (X-15, X-24, X-10).

### B-16 — Admin withdrawal of sponsors' escrow to arbitrary `to`
- **Property:** (4) Withdrawal isolation — FAIL (custody, not conservation).
- **Finding:** `withdrawEscrow(policyId, amount, to)` takes an unrestricted `to`; the registry admin can withdraw any policy's entire unreserved escrow to any address, with no timelock and no restriction that `to == sponsor`. Accounting is preserved (both sides move equally), but the custody hole is in tension with the MED-1 threat model ("a single admin/owner error").
- **Fix:** restrict `to == sponsor`, or timelock, or record as an accepted custody risk.
- **Falsifying test:** admin calls `withdrawEscrow(P, U_p, attackerAddress)` — must revert (if restricted) or be recorded as accepted.
- **Refs:** Final Review §4.5.

## P2 blockers

### B-17 — Float sizing unjustified for concurrent users; top-up procedure unspecified
- **Property:** scope / liveness.
- **Finding:** H_MIN_FLOAT = 10×WORST covers exactly one user's maximum reservation load; there is no system-wide cap on live reservations. The float top-up duty has no owner, funding source, response time, or monitoring. One user's 9 zero-cost reservations can block all users for ≤1 h per cycle (measurement doc §B.1).
- **Fix:** quantify the float sizing for the expected concurrent-user count; specify the top-up procedure.
- **Refs:** `PHASE_8_5_2_U6_DECISION.md` §§2–4; `PHASE_8_5_2_G8_MEASUREMENT.md` §B.3.

### B-18 — Fourth architecture (per-policy float partitions) unevaluated
- **Property:** scope.
- **Finding:** Theorem 2 proves strict isolation impossible for a SHARED float; a PARTITIONED float is a different design the 8.5.2 docs dismiss as "not specified" rather than proving impossible or pricing the pooling-vs-partitioning tradeoff.
- **Fix:** evaluate it before accepting solvency-only isolation under A-P (or adopt B, which moots it).
- **Refs:** `PHASE_8_5_2_G8_MEASUREMENT.md` §C.3; `PHASE_8_5_2_U6_DECISION.md` §5.

### B-19 — Documentation accuracy: EntryPoint citations offset ~700 lines; stale v0.6 retry claims; E8 formula incomplete
- **Property:** documentation (substance verified correct).
- **Finding:** all 8.5.2 EntryPoint line citations are offset ~700 lines vs the installed v0.7.0 source. Stale v0.6 retry claims remain in the paymaster `_debitStream` docstring (`GasPassPaymaster.sol:2017–2045`), the `postOp` idempotency comment (`:1838–1841`), and test 8 (`GasProfilesPhase84.t.sol:206`). The E8 formula omits the D-7b `>cap` conjunct.
- **Fix:** re-base all citations; correct the stale claims when the code is next touched; complete the E8 formula.
- **Refs:** Final Review §§1, 3, 7 (X-6, X-9, X-12).

### B-20 — Cap "last reset" undefined; window lower bound / multiple-of-60 unenforced; best-effort `recordSpend` undercount unbounded
- **Property:** (6) Defender accounting — FAIL (contributing).
- **Finding:** no cap-reset procedure, trigger, role, or condition is specified; after owner float withdrawals the cap is stale-high. No on-chain lower bound or multiple-of-60 enforcement on the window. `defender.recordSpend` is inside try/catch (`GasPassPaymaster.sol:1941–1945`), so `_totalSpent` can undercount by `Σ unrecorded`, unbounded in the design.
- **Fix:** define the cap-reset procedure; enforce the window bound on-chain or in the script; bound the undercount term.
- **Refs:** Final Review §6.5 (X-24).

## Blocker counts

| Severity | Count | IDs |
|---|---|---|
| P0 | 9 | B-1 – B-9 |
| P1 | 7 | B-10 – B-16 |
| P2 | 4 | B-17 – B-20 |
| **Total** | **20** | |

## Path forward

1. **Revise the design** per `PHASE_8_5_2_FINAL_ADVERSARIAL_REVIEW.md` §11 (P0 items 1–10, then P1 items 11–18), then **re-review** before any implementation. The core accounting survives — the revision is specification-level, not a new mechanism set — but the re-review must re-test every property, because the fixes touch the load-bearing gates.
2. **Or adopt architecture B** (independent paymaster + deposit per policy), the reviewer's recommendation for the likely deployment: it sidesteps B-2, B-3, B-5 (FRAME gap is A-P-specific), B-6/B-7/B-8 (the 700k/debit/G-8 debate), B-10/B-11 (shared-float drains) and B-17/B-18 (U-6 moot) structurally — but B still needs D-1 within each policy, the defender per policy, measured floors (S3-R2, currently projections), and an explicit funding plan for P stakes/deposits/floats on a faucet-constrained testnet.
3. **Neither path authorises implementation.** Both require the work above plus a fresh independent review of the revised design or of the B implementation plan.
