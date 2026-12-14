# Phase 8.5.7 — Residual P0 Triage & Evidence Verification: Final Report

- **Repo:** `~/workspace/pharos-gaspass/`, base HEAD `7275456` (Phase 8.5.5, verdict DESIGN FAIL).
- **Mode:** READ-ONLY INSPECTION + LOCAL TESTS ONLY. Implementation NOT AUTHORIZED. Deployment / live transactions STRICTLY PROHIBITED. Mainnet PROHIBITED. Budget $0 — no PHRS, no paid services/APIs. No private keys, seed phrases, or wallet secrets.
- **Team:** coordinator + 3 sergeants (S1 T-N10, S2 T-N5b, S3 ledger/residual/gates/recommendation). Sergeant drafts in `/tmp/857-drafts/` (S1_TN10.md, S2_TN5B.md, S3_LEDGER.md, 647 lines) and harnesses in `/tmp/857-tn10/`, `/tmp/857-tn5b/` — ephemeral, will not survive a VM restart; the six deliverables in `phase-8.5.7/` are the durable record.

## 1. Executive verdict

**DESIGN FAIL — IMPLEMENTATION PROHIBITED.**

The two cheapest outstanding empirical tests are now both run and both settle in the favorable direction — T-N10 (6/6 PASS) and T-N5b (4/4 PASS), 10 test executions, 0 failures — but the final verdict remains FAIL because the three stop-condition gaps are untouched by them: **O-E1 NOT PROVEN / U-7 NOT PROVEN / B2-9 REFUTED**. No required security property that was unproven is proven by this phase; two specified tests are discharged, one channel is deleted as vacuous, and one reentrancy deviation is proven non-exploitable. That is triage progress, not closure.

## 2. What was run

| Test | Spec | Result | Invariant asserted |
|---|---|---|---|
| T-N10 — `withdrawStake` reentrancy | `PHASE_8_5_5_REGRESSION_TESTS.md` §3.3 (line 155); CHAN F-B29-10; LEDGER N10; RISKS R-17 | **PASS 6/6** — `forge test --match-contract TN10WithdrawStakeReentrancy` in `/tmp/857-tn10/` (live canonical EntryPoint v0.7.0 runtime bytecode etched, codehash pinned) | Cumulative withdrawals ≤ entitled stake; stake/deposit accounting exact after single-round, 5-looped, locked, second-paymaster, propagating-revert, and owner-contract reentrancy |
| T-N5b — `setTokenPolicy` no-op | `PHASE_8_5_5_REGRESSION_TESTS.md` §3.3 (line 156); CHAN F-B29-05; LEDGER N-B29-2 | **PASS 4/4** — `forge test --match-contract TN5bTest` in `/tmp/857-tn5b/` (shipped code) | Paymaster validation outcome (`validationData` + `context`) and registry entitlement outcome are a function of (`balanceOf`, `tokenExpiry`) and independent of `policyOf` for every writable value; sensitivity control proves non-vacuity |

**Total: 10 test executions, 0 failures.** Full commands, outputs, and attack traces are in `T_N10_EVIDENCE.md` and `T_N5B_EVIDENCE.md`.

## 3. What changed

| Item | Before (8.5.5) | After (8.5.7) |
|---|---|---|
| N10 exploitability | NOT PROVEN | **NOT EXPLOITABLE — drain REFUTED by execution.** Canonical EntryPoint zeroes the stake before the transfer; `onlyOwner` blocks non-owner re-entry. |
| N10 guard deviation | PROVEN (missing) | **PROVEN (missing), UNCHANGED.** Hygiene item: add `nonReentrant` for V-1/V-3 consistency (implementation NOT authorized here). Liveness side-effect: a reverting `to` bricks that one call (recoverable by retry). |
| CH-3 (NFT re-binding) | REFUTED as stated (grep proof) | **DELETED — vacuous, PROVEN by execution.** `policyOf` has zero on-chain readers; validation bit-identical across all rebinds. |
| F-B29-05 | REFUTED (as stated) | **PROVEN-vacuous-by-execution.** |
| Obligation N-B29-1 (T-N10 run) | SPECIFIED | **DISCHARGED.** |
| Obligation N-B29-2 (T-N5b run) | SPECIFIED | **DISCHARGED.** |
| B-2″ clause (3) reentrancy half | NOT PROVEN | **PASS for the `withdrawStake` deviation.** B-2″ itself stays SPECIFIED. |
| B-2″ clause (1) | Carried a CH-3 exception | **No longer needs a CH-3 exception.** Stays NOT PROVEN (N3/N5/N6 FAIL). |
| T-70 / T-B2-7 | Conditional on P-FREEZE-B freeze | **MOOT for CH-3.** (Freeze may still be required for N5.) |
| P0 list | 17 entries (3 gaps + 2 pending tests + 12 closers) | **15 entries** (3 gaps + 12 closers). |

**New channels discovered: NONE.**

## 4. What did NOT change

- **O-E1 NOT PROVEN, U-7 NOT PROVEN, B2-9 REFUTED.** Neither test touches them.
- **None of the 12 re-audit closers is satisfied.** Closer 3 partially advanced, closer 9 partially done, rest OPEN.
- **Closer 9 is worse than "partially done" as stated:** the 8.5.5 ledger does not reproduce. The coordinator independently re-counted the 8.5.5 master table and confirmed **85 rows, not 89** (16 + 14 + 30 + 15 + 10), and the claimed headline **39 + 36 + 9 + 7 + 8 = 99 ≠ 89**. Do not quote the 39/36/9/7/8 headline. See `PROOF_LEDGER_UPDATE.md` §1.
- **N3/N5/N6 stay FAIL** under both topologies. **N1/N2 stay CLOSED-BY-ASSUMPTION (B) / FAIL (S)** — no per-policy deployment procedure exists; T-N1 has not run.
- **The masking bound does not close U-7** (gate (C)): PROVEN under the SPECIFIED §7 treatment, 0 of 5 conditions in U7 :283 met, no §7 mechanism exists in code.
- **B-2″ stays SPECIFIED** (gate (D)): verification requires a revised table + T-N1 + an independent third-party re-enumeration finding no further channel.
- **Closer (b) stays the preferred O-E1 direction** (gate (B)): restate the float rule; B-DRAIN v2 as defence-in-depth. Only a demonstrated A1-reachable trigger **plus** §9b implemented in the shipping paymaster and re-proven would justify otherwise.

## 5. Coordination with the parallel 8.5.6 team

Phase 8.5.6 (root-cause remediation) ran in the same repo throughout this phase. Its files were not touched; nothing was written to the repo root; no 8.5.6 claim was adopted into the 8.5.7 ledger rows. Two findings, verified by the coordinator by direct grep:

1. **Convergent independent runs.** The 8.5.6 team ran its **own** T-N10 variant (3 tests, canonical EntryPoint etched and codehash-pinned) and asserts its own T-N5b outcome — both converge in direction with the 8.5.7 runs (NOT EXPLOITABLE / no-op). Two independent executions agreeing strengthens both results. The authoritative 8.5.7 evidence remains the 6/6 and 4/4 runs recorded in this phase's evidence files.
2. **Internal inconsistencies inside 8.5.6's own drafts, flagged for its coordinator:**
   - `PHASE_8_5_6_PROOF_LEDGER.md:312–313` still lists N-B29-1 and N-B29-2 as SPECIFIED "not yet run", while its CHANNEL_INVENTORY / THEOREM / VALUE_OUT documents claim T-N10/T-N5b ran "this phase". The ledger was not updated to match the team's own test claims.
   - `PHASE_8_5_6_PROOF_LEDGER.md:230` carries the combined row B2-8 (CH-3 / CH-7) as CONDITIONAL PASS while its own note states "CH-3 itself REFUTED as stated (Annex A)" — a dual-status combined row of the class the re-audit flagged (S3-N7). With T-N5b now PROVEN, the CH-3 half should be DELETE / PROVEN-vacuous and the row split.
   - 8.5.6's CH-41 asserts a T-N10 outcome and its §2 asserts a T-N5b outcome; those were parallel-team claims written while 8.5.7 was running the tests. They converge with the 8.5.7 evidence and are noted, not adopted.

## 6. Recommendation for the next design-only phase

**Recommended: Per-policy deployment procedure + T-N1 (N-B29-7).** (Sergeant 3 recommendation, adopted by the coordinator.)

**Scope (design work; test execution local only):**
1. Write the per-policy deployment procedure: deploy N full Option B units (paymaster + defender + stream controller + reservation + registry binding), each with its own ownership split (A5 split by key-holder at deployment — closer 10's deployment half), one paymaster per policy, one defender per policy. The procedure must be written against the **actual shipped struct** (B-CONFIGURE v2 is FAIL — closer 7 is a dependency of this phase, not a separate phase: the procedure may not reference `maxUsers`, `feeCeiling`, or any field that does not exist).
2. Specify and locally execute T-N1: deploy two full Option B units and prove the N1 (shared deposit) and N2 (shared breaker) closures **by execution** (REG :157), so they move from CLOSED-BY-ASSUMPTION to demonstrated. Local/fork execution only — no Atlantic deployment, no PHRS, no wallet (R-31/R-33 still block live deployment).
3. Record the procedure's verdicts back into the ledger rows N1, N2 (and the B-2″ clauses (1)/(3) inputs) with the T-N1 evidence attached.

**Inputs:** CHAN (N1/N2 findings, §6(d)); THEOREM-856 §6 "Recommended topology" (input, not redo — take its topology as a starting point and do not re-derive it); `scripts/DeployGasPass.s.sol:290` (deploys ONE paymaster today — the fact the procedure must overturn); `PHASE_8_5_1` runbook (public-RPC workarounds, −32602); REG :157 (T-N1 spec); LEDGER §6 N-B29-7.

**Stop condition:** the phase succeeds only when the procedure is written AND T-N1 has executed locally against two full units with N1/N2 demonstrated (or a named blocker is returned to the owner — e.g. an ownership-split decision, or a design contradiction that makes per-policy deployment unstatable). Writing the procedure without running T-N1 is a partial result, not success: an unexecuted procedure is another assumption, and this programme's recurring failure mode is exactly that (assumptions recorded as closures).

**Must NOT do:** touch the 8.5.6 files; re-do the channel enumeration (8.5.6 owns the rebuild — consume it, don't duplicate it); implement B-DRAIN v2 or the §7 treatment (implementation NOT authorised; design only); claim N1/N2 closed before T-N1 runs; deploy to Atlantic or spend PHRS; re-open the closer-(b) decision (owner decision, gate (B)); write the procedure against the false B-CONFIGURE schema.

**Why this is the most valuable:** it is the only candidate that converts the two largest "CLOSED-BY-ASSUMPTION" items (N1 — Critical R-11, any allowlisted policy spends any other policy's funding; N2 — High R-12, one policy's spend trips the breaker for all) from assumption to demonstration, and it is a precondition for three other things: B-2″ clauses (1)/(3) (CHAN §6(d)), the §7 1:1 topology (U-7h — the treatment assumes one paymaster per policy, which no procedure currently produces), and R-25 / 8.5.1-MED-1 (the user-ordered MUST-FIX per-policy escrow needs per-policy units to exist). It is also the cheapest closure in the register that is not blocked on an owner decision or an external service — the procedure is writable from the repo as it stands.

**Ranked candidates (highest to lowest value):**
1. **Per-policy deployment procedure + T-N1** (N-B29-7; closers 5(d), 7-dep) — Highest. See above.
2. **Closer (b) float-rule restatement + §9b design completion** (N-OE1-1/N-OE1-2; closer 3) — High. Closes O-E1 honestly — but only via an owner decision (take closer (b) in writing), and OE1 :224 assigns the restatement to 8.5.6/parent. Ranked below #1 because it needs the owner's word first and its output is a restatement, not a new demonstration. If the owner takes closer (b), this jumps to #1 in execution order (it is the cheapest close in the programme).
3. **B-DRAIN §9b → delivered-design completion** (restated D-3 proof, `syncDeposits()` spec, §9b semantics as the delivered design; closer 2/11) — Medium-high. The design half of O-E1's "To PROVEN" leg. Ranked below #2 because without an A1 trigger it cannot close O-E1 either, and it overlaps 8.5.6's remediation scope (BFUND-856 §6) — coordinate before scoping, do not duplicate.
4. **§7 U-7 treatment build-spec + F-U7-1–7 build** (N-U7-1…7; closer 4) — Medium — DEFER. 8.5.6 BFUND §6 already specifies the root-cause remediation design (funding ledger, two-sided check, ledger gate, gated rebaseline). Re-scoping it now duplicates 8.5.6. Revisit after 8.5.6 lands: then the work is falsification-test build (F-U7-1–7) + 16B measurement, which is test work, and the owner decision (accept bounded mitigation vs fund the build) still gates it.
5. **FRAME/gas 14B–22B measurement program** (N-GAS-1; closer 11) — Medium — test work, not design. Needed for D-10 coefficients, D-4 re-derivation, validation floor. Ranked last among design candidates because it is measurement execution on the shipping binary (a test-phase item, like T-N10/T-N5b), not design; 19B (11/11) already stands. It can run in parallel with #1 without conflict.
— **B-CONFIGURE rewrite (N-CFG-1; closer 7) + P-FREEZE-B key fix (closer 8)** — Dependency, not a phase. Folded into #1 as a dependency. As standalone phases they do not move the stop condition.
— **Independent re-enumeration of the channel inventory (gate (D))** — Gating step, not a phase. Must come AFTER a revised table exists (#1 feeds it via T-N1; 8.5.6's rebuild is an input, not the verification). Do not commission it until the revised table is adopted, or it will re-enumerate a moving target.

**Sequencing note:** #1 → owner decision on closer (b) (#2) → #3 → (#4 after 8.5.6 lands) → independent re-enumeration (gate (D)) → closer 12 (fresh independent re-audit) → only then any implementation decision. The 12 closers remain the gate; this recommendation orders the work toward them, it does not waive any of them.

## 7. Exact files and commit hashes

- **Base commit:** `7275456` (Phase 8.5.5, 7 files, verdict DESIGN FAIL). `contracts/` unchanged by this phase.
- **This phase's commit:** one local commit containing exactly the 6 deliverables below, no push (repo has no remote). The hash is recorded in the coordinator's report to the parent agent and in `git log`.
- **Deliverables (all in `~/workspace/pharos-gaspass/phase-8.5.7/`):**

| # | File | Content |
|---|---|---|
| 1 | `T_N10_EVIDENCE.md` | T-N10 evidence report (spec, implementation, harness, command, output, verdict, attack traces) |
| 2 | `T_N5B_EVIDENCE.md` | T-N5b evidence report (spec, implementation, reader inventory, entitlement read set, command, output, verdict) |
| 3 | `CHANNEL_INVENTORY_UPDATE.md` | Inventory update: CH-3 DELETE, N10 exploitability REFUTED, B-2″ clause updates, 8.5.6 coordination flags |
| 4 | `PROOF_LEDGER_UPDATE.md` | Updated 87-row proof ledger with unique IDs (85 master + 2 addendum), counting reconciliation, N-B29-1/2 discharged |
| 5 | `RESIDUAL_P0_P1.md` | Residual P0 (15 entries) / P1 (20 entries) list, decision gates A–D with 8.5.7 outcomes |
| 6 | `FINAL_REPORT.md` | (this file) Executive verdict, files, commit hashes, recommendation |

- **Unchanged by this phase:** no repo file outside `phase-8.5.7/` was modified; the parallel 8.5.6 team's untracked files (7 by the end of this phase) were not read beyond the targeted overlap grep recorded in `CHANNEL_INVENTORY_UPDATE.md` §5, and were not modified. No deployment, no live transaction, no Mainnet, no PHRS, no keys, no paid services. $0.
- **Ephemeral supporting material (not durable):** sergeant drafts `/tmp/857-drafts/S1_TN10.md`, `/tmp/857-drafts/S2_TN5B.md`, `/tmp/857-drafts/S3_LEDGER.md`; harnesses `/tmp/857-tn10/` (test `tests/attacks/TN10WithdrawStakeReentrancy.t.sol`, 334 lines) and `/tmp/857-tn5b/` (test `tests/regression/TN5b.t.sol`). These will not survive a VM restart or a `/tmp` clear; the six deliverables above are the durable record.
