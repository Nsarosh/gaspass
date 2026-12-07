# Phase 8.5.5 — Final Report: P0 Proof-Gap Closure & Remediation

**Phase:** 8.5.5 (ordered 2026-12-08 ~03:07 Dhaka, user).
**Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, Pharos Atlantic Testnet ONLY, Chain ID 688689.
**Mode:** Remediation + reproducible testing ONLY. **Implementation Authorization: NOT GRANTED.** Deployment / live transactions: STRICTLY PROHIBITED. Budget $0 — no PHRS, no paid services/APIs. No Mainnet. No private keys, seed phrases, or wallet secrets. Repo has no remote — local commits only, never push.
**Coordinator + 3 sergeants.** All 3 sergeants DONE. The coordinator independently re-ran all three harnesses and reproduced their results exactly.

## Executive verdict

# DESIGN FAIL — IMPLEMENTATION PROHIBITED

The final verdict must remain FAIL because the stop condition triggers: **O-E1 is NOT PROVEN, U-7 is NOT PROVEN, and B2-9 is REFUTED.** No implementation or deployment is authorised by this phase. The only acceptable success condition was reproducible, adversarially tested evidence closing all three proof gaps; that condition was not met.

## The three gaps — one paragraph each

**O-E1 — NOT PROVEN (but closer).** The trigger class is now demonstrated twice independently in real `handleOps`: a mid-flight stream cancellation/pause makes op2's `postOp` revert `StreamDebitFailed`, the deposit is charged exactly the actual gas cost (418,674 wei in the re-audit probe; 406,483 / 406,679 gwei in Sergeant 3's variants), zero `SpendSettled` is emitted, and `PostOpRevertReason` is emitted. But the trigger is owner-gated (A5 — the stream owner is the deployer/admin EOA, which cannot submit UserOps) and therefore unreachable by the stated A1 adversary in the default deployment. Ten further candidate trigger classes were hunted to dead ends (T-12–T-15 plus the re-audit's T-1–T-11), and INNER_REVERT_LOW_PREFUND is proven unreachable (`pmPostOpGasLimit` ≥ 650k vs max `postOp` try 431k). Worse, B-DRAIN v2 as delivered is unimplementable as specified: the stored `SHORT_p` is unwritable, `resetCap()` cannot clear it, and D-3 omits the direct-deposit term. A §9b redesign (stateless validation-time gap check) is specified and proven to engage in a disposable prototype — that proves the redesign, not the delivered design. The honest path is closer (b): restate the float rule and carry B-DRAIN v2 as defence-in-depth. Two repo comments are also refuted as a side effect: canonical v0.7.0 calls `postOp` exactly once (no `postOpReverted` retry), and `PostOpReverted` is an error while `PostOpRevertReason` is the event.

**U-7 — NOT PROVEN (gap wider than stated).** The 8.5.4 closer (a) — a count-based (unmaskable) detector — is refuted as specified: no spec exists, BX-15 is a reservation-cap decrement set, `Deposited` carries no sender/amount, and EVM code cannot read events. Full closure within the current architecture is refuted: the shared deposit double-counts (`F_p + F_q = 20 ether` vs 10 real); a direct deposit inflates the GATE-HOT allowance by exactly X (9.95937 → 10.95937 ether); dust-splitting (25 × 0.0004 ether) evades any per-event rule; "masker cannot recover X" is false (arbitrary `to` in `withdrawFromEntryPoint`); `rebaselineDeposit()` as specified launders surplus; reconcile requires `R_p == 0` and is blockable forever via chained self-reservations; the guardian pause is paymaster-wide. One thing *was* proven: the masking bound (gross ≤ ~0.0603 ether at R1, net ≤ H). An enforceable treatment is specified (§7: two-sided validation check + ledger-based `min` withdrawal gate + enforced 1:1 topology or paymaster-granularity accounting) — specified, not built. **Bounded mitigation must never be labelled complete closure.**

**B2-9 — REFUTED.** The claim "CH-1–CH-11 is complete" is false. This phase's independent re-enumeration found eight channels outside CH-1–CH-11 (N1–N6, N8, N15) plus three corrections (CH-3 vacuous, CH-8 understated, N9/N11 unlisted); the 8.5.4 re-audit independently found fourteen (CH-12–CH-25). Three channels FAIL under the Option B topology itself: N3 (shared reserver — demonstrated: one key `markFailed`s any policy's reservations), N5 (global entitlement-token swap), N6 (NFT global pause). Two more FAIL under the shipped singleton topology and are closed only by assumption under B: N1 (shared deposit — demonstrated) and N2 (shared breaker — demonstrated). CH-3 is false as stated (`policyOf` has zero on-chain readers). The 8.5.4 package reasons about per-policy Option B units, but the shipped code and deploy script deploy singletons and no per-policy deployment procedure exists anywhere — several "CLOSED" verdicts are assumptions, not demonstrations. Theorem B-2′ is withdrawn and replaced by B-2″ (restated, not proven): (1) user/policy-fault isolation NOT PROVEN, (2) shared operator NO CLAIM, (3) shared stake PASS for money / NOT PROVEN for reentrancy, (4) solvency PASS / liveness FAIL by design, (5) EntryPoint/protocol NO CLAIM vs protocol faults / PASS for `msg.sender` keying. **New qualification from this phase:** the §6.1 pause-drain moves deposit value to the EntryPoint beneficiary (the bundler), bypassing GATE-HOT custody entirely — custody bounds withdrawals, not charges.

## What was actually done (evidence, not claims)

| Work | Command / location | Result |
|---|---|---|
| Sergeant 1 — O-E1 harness | `cd /tmp/855-oe1 && forge test -vv` | **13 passed, 0 failed** (coordinator re-ran: same) |
| Sergeant 2 — U-7 harness | `cd /tmp/u7-harness && forge test -vv` | **10 passed, 0 failed** (coordinator re-ran: same) |
| Sergeant 3 — B2-9 harness | `cd /tmp/855-s3-work/repo && forge test --match-contract S3B29EmpiricalTest -vv` | **9 passed, 0 failed** (coordinator re-ran: same) |
| Controls re-run | `forge test --match-test "test_t4ext_streamCancelled(PostOpRevertsDirectly\|SettlesBaseOnly)|test_t4_handleOpsExecutesOpWithinValidUntil|test_t4ext_streamCancelledBetweenSimulationAndInclusion"` | **4 passed, 0 failed** |
| Re-audit probe re-run | `~/workspace/854-reaudit-backup/harness/tests/gas/S1Oe1Probe.t.sol` | **2 passed, 0 failed** |
| **Total executed this phase** | | **38 test executions, 0 failures** |

Several "passing" tests are falsification tests: they pass by demonstrating a violation (S2 tests 5–8; S3 tests 1–9). A passing test is NOT an integration proof, and a falsification test passing is evidence *against* the design. The closing tests cannot run: R-OE1-11 needs B-DRAIN v2 code that does not exist; F-U7-5/6/7 need the §7 treatment built; T-N1 needs a deployment procedure that does not exist; R-B29-12 needs an `F_p` ledger that does not exist. 19B was not re-run in this phase (last independent reproduction: re-audit S1, 11/11 PASS).

## What changed vs the 8.5.4 ledger (net)

- **PROVEN 38 → 39** (+1: the masking bound, gross ≤ ~0.0603 ether at R1, net ≤ H).
- **REFUTED 3 → 7** (+ D-3 as stated, CH-3, the `postOpReverted` retry, INNER_REVERT_LOW_PREFUND as a reachable trigger).
- **SPECIFIED 3 → 8** (+ B-2″, B-DRAIN §9b redesign, U-7 §7 treatment, F-U7-1–7, T-N10/T-N5b/T-N1).
- The 8.5.4 summary does not reproduce its own tables (89 rows counted vs 81 claimed; class counts sum to 78). This phase adopts the re-audit recount (89 rows) as the baseline.
- **None of the 12 re-audit closers (§16) is satisfied.** Closer 3 is partially advanced (trigger class demonstrated); closer 9 is partially done (recount adopted, D-3 and B2-9 relabelled). The rest are untouched.

## Deliverables (this phase — 7 files, repo root)

| # | File | Size | Contents |
|---|---|---|---|
| 1 | `PHASE_8_5_5_OE1_EVIDENCE.md` | 40,698 B | O-E1 evidence and result (NOT PROVEN; trigger class demonstrated; S1-N1/N2/N3; §9b redesign) |
| 2 | `PHASE_8_5_5_U7_CLOSURE.md` | 33,195 B | U-7 evidence and result (NOT PROVEN; closer (a) refuted; §7 treatment specified; masking bound proven) |
| 3 | `PHASE_8_5_5_CHANNEL_INVENTORY.md` | 42,198 B | B2-9 inventory and theorem result (REFUTED; N1–N15; B-2″) |
| 4 | `PHASE_8_5_5_PROOF_LEDGER.md` | 26,398 B | Updated proof-obligation ledger (89-row baseline; 12 closers with status) |
| 5 | `PHASE_8_5_5_REGRESSION_TESTS.md` | 16,767 B | Regression test results (38 run / 17 specified; run-vs-specified table) |
| 6 | `PHASE_8_5_5_RESIDUAL_RISKS.md` | 12,986 B | Residual-risk register (R-01–R-40; none CLOSED) |
| 7 | `PHASE_8_5_5_FINAL_REPORT.md` | (this file) | Executive verdict, files, commit hashes, authorization recommendation |

Supporting (not deliverables): sergeant drafts `/tmp/855-drafts/S1_OE1.md` (595 lines), `/tmp/855-drafts/S2_U7.md` (1,443 lines), `/tmp/855-drafts/S3_B29.md` (1,105 lines); harnesses `/tmp/855-oe1/`, `/tmp/u7-harness/`, `/tmp/855-s3-work/repo/` (ephemeral — rebuild from the drafts if needed). Durable probe: `~/workspace/854-reaudit-backup/harness/tests/gas/S1Oe1Probe.t.sol`.

## Exact files and commit hashes

- **Base commit:** `e6c549d` (Phase 8.5.4 independent re-audit, 1,341 lines, verdict DESIGN FAIL). `contracts/` byte-identical to `425d262`.
- **This phase's commit:** one local commit containing exactly the 7 deliverables above, no push (repo has no remote). The hash is recorded in the coordinator's report to the parent agent and in `git log`.
- **Files added by this phase:** the 7 deliverables above. **No repo file modified.** No `contracts/`, `tests/`, `sdk/`, or `app/` file was changed. No deployment, no transaction, no wallet, no key, no PHRS.

## Implementation authorization recommendation

# NOT GRANTED — IMPLEMENTATION PROHIBITED

Do not implement, deploy, or submit. The three stop-condition gaps are unclosed, and the ledger is slightly worse than the re-audit recount (three items counted PROVEN/CONDITIONAL in 8.5.4 are now REFUTED as stated). The single most valuable next step is the cheapest test in the register: **T-N10** (settles `withdrawStake` reentrancy, runnable against shipped code now), followed by **T-N5b** (proves `setTokenPolicy` is a no-op on-chain). The decision that unblocks O-E1 is an owner decision, not a test: **take closer (b)** (restate the float rule; B-DRAIN v2 as defence-in-depth) or fund the hunt for an A1-reachable trigger. The decision that unblocks U-7 is likewise an owner decision: accept bounded mitigation as the final posture (recorded, not inferred) or fund the §7 treatment. Until the 12 closers in re-audit §16 are satisfied and a fresh independent re-audit passes the revised design, implementation remains prohibited.

## Unchanged blockers (carried forward)

1. **8.5.1-MED-1 MUST be fixed before the final submission** (user order 2026-12-07 ~23:02 Dhaka) — per-policy escrow or mandatory non-zero defender cap. No fix has shipped; no implementation is authorised.
2. Official competition link/source not verified.
3. Testnet-only deployer wallet not provided (secure channel, never chat).
4. PHRS funding not provided.
5. No JS-tracer Debug API endpoint (safe-mode bundling BLOCKED; ZAN probe: JS tracer rejected).
6. Public RPC lacks `debug_traceCall` (−32012) and rejects `forge script` (−32602).
7. T13 live safe-mode verdict BLOCKED. Legacy 84-byte flag flip needs an on-chain owner tx after deploy.
8. Git remote URL not provided (local commits only). ERC-1155 live mint/transfer/burn unproven. No live EntryPoint round-trip.

## Note on the parallel work

Phase 8.5.6 (Root-Cause Remediation & Security Architecture Closure, ordered 2026-12-08 ~03:30 Dhaka) runs in parallel in the same repo, in different files. This phase did not wait for it and did not touch its files. If a git commit transiently conflicts, re-check status and retry — do not force-push, reset, or touch the other agent's files.
