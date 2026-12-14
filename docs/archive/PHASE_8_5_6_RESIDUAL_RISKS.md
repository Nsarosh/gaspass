# Phase 8.5.6 — Residual-Risk Register

**Phase:** 8.5.6 Root-Cause Remediation & Security Architecture Closure.
**Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, HEAD `f776954` (Phase 8.5.7, DESIGN FAIL).
**Mode:** DESIGN ONLY. No production-contract or SDK changes. No deployment, no live transactions, no Mainnet, no PHRS. Budget $0.
**Status of the register:** R-01–R-40 (Phase 8.5.5) — **NONE CLOSED**. This document carries them forward with 8.5.6/8.5.7 status deltas, and adds R-41–R-50 plus the new 8.5.6 findings (S856-ARCH-03–06, S856-C1–C10, S856-T1–T10, S856-F1–F16, S856-V1–V9 — registers live in their own deliverables). The full R-01–R-40 text lives in `PHASE_8_5_5_RESIDUAL_RISKS.md`; this document does not duplicate it, it states what changed.

## 0. Verdict

**DESIGN FAIL — IMPLEMENTATION PROHIBITED.** The three stop-condition gaps remain NOT PROVEN / NOT PROVEN / REFUTED (O-E1 / U-7 / B2-9). No residual risk in this register authorises implementation. The only risk that moved to a better state in this phase is a *test* outcome (N10 exploitability REFUTED, CH-3 DELETED); no *system* risk was closed, because no code was changed.

## 1. Carry-forward: R-01–R-40 (8.5.5), with 8.5.6/8.5.7 deltas

| ID | Risk (short) | Status after 8.5.6 | Delta this phase |
|---|---|---|---|
| R-01 | O-E1: no A1-reachable trigger | Critical, OPEN | Unchanged. Float rule bounds the damage whoever pulls the trigger; no trigger claimed (closer (b), owner decision D-1). |
| R-02 | U-7: no closure in code | Critical, OPEN | Unchanged. Masking bound PROVEN under the SPECIFIED §7 treatment; 0 of 5 conditions met in shipped code. |
| R-03 | B2-9: enumeration REFUTED | Critical, OPEN | Worse: 41 channels now enumerated (CH-1–CH-41); N3/N5/N6 FAIL under B itself. |
| R-04–R-08 | (B-DRAIN/B-STALE/B-CONFIGURE/P-FREEZE-B/GATE-HOT — see 8.5.5 register) | OPEN | B-DRAIN as delivered REFUTED (was NOT PROVEN); B-CONFIGURE schema rebuilt from Solidity (SPECIFIED, not built); P-FREEZE-B headline corrected (103 mutating); GATE-HOT `E_p` resolved by dropping `E_p` (design restatement, not a code fix). |
| R-09 | GATE-HOT `E_p` defined twice | High, OPEN | Resolution specified (one `E_p` definition, N-CFG-3); re-derivation is a re-audit proof task, not claimed here. |
| R-10 | Masking bound vs D-4 margin (~15×) | Medium, OPEN | Resolution specified: D-4's 0.00403-ether margin superseded by the PROVEN bound (~0.0603 gross) — a restatement, not a code fix. |
| R-11/R-12 | N1/N2 (shared deposit / shared breaker) | Critical/High, OPEN | Unchanged: CLOSED-BY-ASSUMPTION only under B; procedure specified (ARCHITECTURE §5), T-N1 not run. |
| R-13/R-14/R-15 | N3/N5/N6 (reserver / token swap / NFT pause) | High/Medium, OPEN | Unchanged: FAIL under Option B itself. |
| R-16 | (see 8.5.5 register) | OPEN | Unchanged. |
| R-17 | N10 `withdrawStake` reentrancy | Medium, **CHANGED** | Exploitability **REFUTED by execution** (8.5.7 T-N10 6/6 PASS; canonical EntryPoint zeroes stake before transfer; `onlyOwner` blocks non-owner re-entry). The missing `nonReentrant` itself remains a PROVEN deviation (hygiene item). B-2″ clause (3) reentrancy half: PASS for the `withdrawStake` deviation. |
| R-18–R-21 | (see 8.5.5 register) | OPEN | Unchanged. |
| R-22 | N13/N15 unattributed inflows | High, OPEN | Unchanged: selfdestruct surplus unattributed (U-7-F9); reconciliation must compare EntryPoint raw native balance vs Σ deposits + Σ stakes; surplus quarantined, never spendable. Off-chain only. |
| R-23 | Pause-drain (custody bounds withdrawals, not charges) | Critical, OPEN | **Qualified, not closed:** F9 measured (real paymaster) — loss-making griefing at equal prices (~2.6:1 leverage, ~38% fee-spread break-even), bounded per epoch by the §9b halt. An operator willing to pay the griefing cost can still drain one bundle's worth per epoch. |
| R-24 | A5 monolith (≥8 key-holders conflated) | High, OPEN | Unchanged: split specified (A5a–A5k + A7, THEOREM_B2 §2); no timelock exists (R-26). |
| R-25 | 8.5.1-MED-1 (user order 2026-12-07 ~23:02 Dhaka: MUST-FIX before final submission) | Critical, OPEN | Unchanged: per-policy escrow or mandatory non-zero defender cap. Unaffected by this phase. |
| R-26 | Timelock does not exist | High, OPEN | Unchanged: P-FLOAT-5 and ARCHITECTURE §9 change 21 depend on it. |
| R-27 | Validation floor margin thin (~1,031 gas) | Medium, OPEN | Unchanged: 300k floor CONDITIONAL PASS; the lower-side check adds validation-path cost that 16B must measure. |
| R-28/R-29 | FRAME / 650k floor | Medium, OPEN | **Changed:** FRAME reconciled (constant 6,569; ≤5,000 bound REFUTED); 700k floor RETAINED on every basis; 650k passes frame / fails delta — do not lower. |
| R-30–R-37 | (see 8.5.5 register) | OPEN | Unchanged. |
| R-38 | Harnesses ephemeral in `/tmp` | Medium, OPEN | **Demonstrated live this phase:** a VM restart wiped `/tmp/s856-s1/`, `/tmp/s856-s2/`, `/tmp/s856-s3/`, `/tmp/855-oe1/`, `/tmp/u7-harness/`, `/tmp/s854-reaudit/`. S2/S3 test logs lost (TEST_RESULTS §0.2). Durable copies survive at `~/workspace/854-reaudit-backup/`, `~/workspace/855-backup/`, `~/workspace/856-s1-work/`. |
| R-39/R-40 | (see 8.5.5 register) | OPEN | Unchanged. |

**P0 list:** 17 → 15 (8.5.7: N10 exploitability REFUTED, CH-3 DELETED). O-E1 NOT PROVEN / U-7 NOT PROVEN / B2-9 REFUTED unchanged; none of the 12 re-audit closers satisfied; closer (b) stays the preferred O-E1 direction.

## 2. New risks (8.5.6)

| ID | Risk | Severity | Status / mitigation |
|---|---|---|---|
| R-41 | **Parallel implementation (Phase 8.5.8) with a non-compiling working tree.** The live `contracts/` were modified mid-phase by another agent (997 insertions, non-compiling at `GasPassPaymaster.sol:1331`). | Medium | OPEN. All 8.5.6 measurements are against pinned contracts (425d262/e6c549d state) and are unaffected — but no 8.5.6 claim applies to the 8.5.8 tree, and this phase did not review it. Any future phase must re-establish its evidence basis against the tree it actually measures. |
| R-42 | **S2/S3 test logs lost to the `/tmp` wipe.** Their results rest on the deliverables' records, not on re-readable logs. | Medium | OPEN. Mitigated prospectively: durable backups are now the rule (`~/workspace/856-s1-work/` for S1; `~/workspace/854-reaudit-backup/`, `~/workspace/855-backup/` for earlier phases). A future re-audit should re-execute S2/S3's tests from their deliverables rather than trust the log reference. |
| R-43 | **Pause-drain griefing economics (R-23 qualification).** Loss-making at equal prices, but an operator willing to pay ~131,675 gas (+ base+calldata) per 418,674 gwei drained can still grief one bundle's worth per epoch. | Critical | OPEN (see R-23). Mitigation is the §9b halt (per-epoch bound) + stream-owner ≠ bundler key separation (neither exists as delivered). |
| R-44 | **D-4's margin is unusable as a safety margin** (0.00403 ether, ~15× smaller than the PROVEN gross masking bound ~0.0603 ether). Any float sizing that used D-4 is under-provisioned by ~15×. | High | OPEN (as a code property). Resolved as a design restatement (FLOAT_PROOF §6): use the PROVEN bound. The re-derivation of D-4 against the proven bound is still owed. |
| R-45 | **D-10 reconstruction coefficients are ESTIMATED, not measured** (μ ≈ 0.020 worst-case / ≈ 0.001 refined; two independent calibrations F2 9,714 gas and prototype 6,776 gas/op, not a bound). | Medium | OPEN. Closes only via 15B/16B measurement on the shipping binary. |
| R-46 | **Liveness FAILs by design** (B-2″ clause 4): shared breaker, paymaster-wide pause, whole-bundle abort on halt. | High | OPEN by design. No fix is claimed; the weakened claim is the honest statement. Any liveness requirement stronger than this needs a redesign, not a patch. |
| R-47 | **No per-policy deployment procedure executed (T-N1 not run).** N1/N2 remain CLOSED-BY-ASSUMPTION. The procedure (ARCHITECTURE §5) is specified, not deployment-tested. | Critical | OPEN. 8.5.7's recommended first next step. |
| R-48 | **650k floor fails the delta basis** (7.62%/3.88% headroom). A future "optimisation" that lowers the floor to 650k would fail the conservative basis. | Medium | OPEN (as a process risk). Mitigation: GAS_FRAME §9 records the verdict RETAIN 700k with the per-basis table; do not lower. |
| R-49 | **preOpGas is nonce-dependent** (63,422 nonce 0 vs 46,322 nonce 1, Δ exactly 17,100 — S856-NEW-1, PROVEN). Any gas model assuming constant preOpGas mis-estimates the first op of an account by +17,100. | Medium | OPEN. Mitigation: calibrate per-nonce-state or carry the 17,100 in the epsilon budget. |
| R-50 | **Validation-aborted bundles do not consume their nonce** (S856-NONCE, PROVEN). Operator tooling around the halt must reuse the nonce (`haltedNonce = nonce − 1`); tooling that assumes consumption will fail with `AA25 invalid account nonce`. | Low | OPEN (liveness/UX, not soundness). |
| S856-ARCH-03 | Per-policy deployment multiplies the deploy-time attack surface: 4 contracts per policy, each with a constructor; a mis-wired unit (wrong pointer) is a cross-policy channel (N7). | Medium | OPEN. Mitigated by the §5 read-back verifications and the rule that a mis-wired unit is abandoned, never repaired in place. Residual is operator error at deploy time — the procedure is the control, and it is not yet tested (T-N1). |
| S856-ARCH-04 | Per-policy deployment multiplies PHRS deploy cost; if the deployer wallet runs out of testnet PHRS mid-procedure, a policy is left half-deployed. | Medium | OPEN. Mitigated by the ordering (funding is step 11, after all wiring) — a half-deployed unit holds no deposit. Residual is operational: T-N1 must measure the cost and name the PHRS source. |
| S856-ARCH-05 | The shared registry remains a single point of failure for ALL policies (policy records, counters, `recordSpend` caller gate). A registry bug affects every unit. | High | ACKNOWLEDGED, not fixed: splitting the registry per policy would fragment the `policyId` namespace and is rejected as disproportionate. The registry is the one shared component that must be correct; it is the highest-value re-audit target. |
| S856-ARCH-06 | Constructor-immutability means a mis-deployed unit cannot be repaired — it must be abandoned and re-deployed. If the deploy script has a systematic error, EVERY unit is mis-deployed. | Medium | OPEN. Mitigated by the §5 read-back verifications + the rule that funding never happens before verification. Residual: the verifications are only as good as the procedure's author — T-N1 is the control. |

**By reference (registers in the sergeant deliverables):** S856-C1–C10 (CHANNEL_INVENTORY §9), S856-T1–T10 (THEOREM_B2 §7), S856-F1–F16 (BFUND_PROOF §7), S856-V1–V9 (VALUE_OUT — findings register), S856-CFG-01–09 + S856-CAUTION-1 (CONFIG_SCHEMA), S856-PREFUND / S856-NEW-1 / S856-NONCE / S856-F9 (FLOAT_PROOF §5, §9).

## 3. Owner decisions pending (blockers, not technical TODOs)

Six owner decisions with exact wording live in ARCHITECTURE §10 (D-1–D-6). No implementation step in ARCHITECTURE §9 may begin before D-1 and D-2 are recorded, because they determine whether the design is implementable at all:
- **D-1** — O-E1, closer (b): accept that no attacker-reachable trigger has been demonstrated; B-DRAIN v2 as defence-in-depth; float rule restated.
- **D-2** — U-7, bounded mitigation: accept the §7 treatment bounds masking error to ~0.0603 ether gross at R1, net ≤ H; full closure impossible under per-policy accounting over a shared deposit (hence B-1:1).
- **D-3** — O-F2, one `E_p` definition (`E_p := D0_p + N_p − X_p`, expected deposit only).
- **D-4** — B-PM fallback: judge per-policy deployment operationally feasible or not.
- **D-5** — Timelock `minDelay` and key roles.
- **D-6** — `FEE_CEILING` sizing constant.

## 4. What would close each P0 (sequencing — 8.5.7 recommendation, adopted)

1. **Per-policy deployment procedure + T-N1 (N-B29-7) first** — write the procedure against the actual shipped struct, execute T-N1 locally against two full Option B units so N1/N2 move from CLOSED-BY-ASSUMPTION to demonstrated.
2. **Owner decision on closer (b)** (D-1).
3. **§9b completion** (the B-DRAIN redesign as a buildable specification).
4. **§7 build-spec after 8.5.6 lands** (the U-7 treatment as a buildable specification + falsification tests F-U7-1–F-U7-7).
5. **Independent re-enumeration (gate D)** — a third party, not the author of the revision, finding no further channel.
6. **Closer 12: fresh independent re-audit** of the revised design.
7. **Only then any implementation decision.**

*End of residual-risk register. No repo file modified except this deliverable; no transaction, key, or PHRS used; $0.*
