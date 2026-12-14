# Phase 8.5.20 — Coordinator Report: Independent Security Review & Ship-Gate Verification

| Field | Value |
|---|---|
| Phase | 8.5.20 (Independent Security Review & Ship-Gate Verification) |
| Date | 2026-12-08 |
| Baseline | Repo `~/workspace/pharos-gaspass/`, master, HEAD `55556f5` (Phase 8.5.19 design); design baseline `46de9a1` (Phase 8.5.18) |
| Scope | STRICTLY READ-ONLY audit. No production contracts modified, no merge, no deploy, no live tx, no PHRS, no Mainnet, no paid services, $0 budget |
| Sergeants | S1 six-report verification; S2 S3F1 threat model; S3 ship-gate verification; S4 independent adversarial review |
| Coordinator verification | My own runs, not carried (see §2). I did NOT re-run the full combined suite myself — S1 and S3 both reproduced 900/32/2 exactly, and S4 reconciled 931/36/2 arithmetically; that is sufficient |

## 0. Executive summary

**The 8.5.19 design verdict survives this review — and the residual set it rests on is materially larger than 8.5.19 stated.**

No sergeant falsified either design on the honest controller. Every material number in the six 8.5.19 reports reproduced exactly in independent runs (mine included). The combined tree closes R-23's three trigger classes (cancel, pause, revoke) for the honest controller. B2-9r's first clean re-enumeration over the D2 trees is banked (count 1 of 2).

But the review expanded the misbehaving-controller residual class from one named member (S3F1 stipend-burn) to a family of six, with **three new HIGH findings**:

- **S4F1 (HIGH, executed):** ANY `accruedQuota` failure drains — a second F1 trigger the designs never enumerate. The 8.5.19 Q1 claim ("the only uncovered sub-case is the spend stipend burn") is incomplete.
- **S4F2 (HIGH, executed):** phantom stream spend — a lying controller re-spends the same 0.1 ether quota across 10 settlements while every registry quota ledger reads zero; only the physical EntryPoint deposit bounds it.
- **S2F1 (HIGH, composition):** halt recovery walks into the F-S1-1 brick — the recovery top-up itself can permanently brick the paymaster if the rebaseline is missed.

Plus **S3F1 confirmed HIGH with an escalated threat model**: the burn is passive and triggerless (no trigger transaction, no bundler involvement, no validation-time signal), and key separation is the wrong shape of mitigation for a code trigger — it prevents only the single-key profitable form.

Plus two ship gates that **cannot be executed as specified**: C4 (the detector has no log-reading path at all) and SDK regen (neither generator reads the library artifact, so even the already-shipped D2-P event is absent from the SDK today).

**Overall verdict (see `PHASE_8_5_20_FINAL_VERDICT.md`): CONDITIONAL PASS.** Safe to proceed to implementation only after the owner overturns R-1 and Defect-1 part (2) AND explicitly accepts the expanded residual set. Not safe to deploy. R-23 remains OPEN until a post-merge re-audit proves both trigger classes closed on the shipped tree.

## 1. Sergeant reconciliation

### 1.1 Agreement matrix

| Question | S1 | S2 | S3 | S4 | Coordinator |
|---|---|---|---|---|---|
| 8.5.19 reports substantively correct? | Yes | Yes (S3F1 section) | Yes (all numbers exact) | Yes | **Yes — confirmed by my own runs (§2)** |
| D2-C safe as a mechanism (honest controller)? | Yes | n/a | Yes | Yes | **Yes** |
| D2-R safe as a mechanism (honest controller)? | Yes | n/a | Yes | Yes | **Yes** |
| Combined tree closes R-23 trigger classes (honest controller)? | Yes | Yes (orthogonal) | Yes | Yes | **Yes** |
| S3F1 persists on every tree? | Yes (141,060) | Yes (141,060, reproduced) | Yes (141,060 / 141,138) | Yes | **Yes — reproduced by me: 141,060** |
| Any ship gate CLOSED? | No | No | No (all 8 OPEN) | No | **No — all 8 OPEN** |
| B2-9r over D2 trees? | Scope question (L5) | n/a | **CONDITIONAL, 1 of 2** | Not re-enumerated | **CONDITIONAL, 1 of 2** |
| R-1 / Defect-1 part (2) overturned? | No | No | No | No | **No — owner decisions still required** |
| F-S1-1 (a) intact? | Yes | Yes | Yes | Yes | **Yes — zero new functions in either diff** |

No substantive contradiction between the four reports. Where sergeants overlapped, they converged (see §1.2). Where they diverged in grading, the divergence is resolved below.

### 1.2 Convergences (same finding, independent evidence)

1. **Defender coupling — S1-20-M1 = S4F4 (same phenomenon, two depths).** S1 found it by synthesis analysis (D2 converts drain into recorded spend, which feeds the defender's spend-rate buckets; the final recommendation's residual list drops it). S4 executed it (S4M9: 3 fallback settlements → spend rate 4.85e-5 ether/s vs 1e-5 threshold → permissionless `evaluateAndTrip()` halts all sponsorship). I record it once, as **MEDIUM, executed**: the fix's own visibility creates a permissionless availability attack, conditional on a configured defender threshold (default 0 = dormant; production value unknown). The ship decision must explicitly accept it or record the threshold choice.
2. **Accrued-read failure — S1-20-L4 = S2F4 = S4F1 (same finding, three depths).** S1 noted it as a proof gap (Low). S2 code-verified it as a second drain entry (MEDIUM, unmeasured). S4 executed it (S4M1: postOp reverts exactly `StreamNotFound`, nothing recorded) and graded it HIGH. I reproduced S4M1 myself (§2). The executed evidence controls the grade: **HIGH**. S2F4 is subsumed into S4F1 — one finding, not two.
3. **"26/26 PASS" framing — S1-20-L3.** S3's own report states S3M1/S3M4 pass by reproduction; the 8.5.19 coordinator docs carry the headline without the caveat. All sergeants agree the substance holds; the correction is reporting hygiene: quote as "26 own tests pass (incl. 2 pass-by-reproduction: S3M1, S3M4); file total 43/47 with 4 inherited drain pins failing because the drain is closed."
4. **M2 misattribution — S1-20-L1, confirmed by S3 §5.2.** 289,426 is the burning-rig M2 on every tree, not a combined-tree fixture effect; the clean-rig M2 is 281,465 on every tree. Verdict (PASS, 10,574 headroom) unaffected. S3 independently confirmed the same fixture explanation (D2-R tree prints 289,426 although D2-R touches no validation code).

### 1.3 Divergences resolved

1. **S4F2 doc-bug attribution — CORRECTED by me (C20-1).** S4 claims the `recordStreamDailySpend` comment says the stream portion is counted "in the quota ledgers". I read the comment (`contracts/GasPassRegistry.sol`, interface ~115–124): it says the call "increments ONLY the stored-day `_dailySpent` bucket (no quota counters, no tx counts: `recordSpend` already counted the tx exactly once)". The comment is accurate as written — it explicitly disclaims quota counters, and the lib's own stipend comment (`GasPassPaymasterLib.sol:283`) explicitly handles the amount-0 stream-only split. **S4F2's mechanism stands (I reproduced S4M6: 6,109,890,000,000,000 wei absorbed, `getUserSpent == 0`), but the doc-bug sub-claim is a misreading and is withdrawn.** No comment fix is owed on that sentence. The finding is the phantom spend itself, not the comment.
2. **S2 full-bundle burn estimate (≈414,000 gas/op) vs S1-20-L6 frame caveat.** Both agree on the hard measured lower bound (141,060 gas, harness frame). S2's full-bundle figure is a derived estimate (±10k, labelled as such) from S1 V1's real-EntryPoint total plus the measured frame delta. I carry the **141,060 lower bound as the hard claim** and the ≈414,000 figure as a labelled estimate for economics only. The economics conclusion (∼145 ops to `H_halt` at 1 gwei) is robust to the estimate's uncertainty.
3. **D2-C/D2-R full-suite totals stale (S1-20-L2).** The 8.5.19 quotes (837/21/2, 866/2/2) do not reproduce from the current worktrees (871/34/2, 902/13/2); the delta is exactly the 47 S3-harness tests copied in later. The combined 900/32/2 reproduces exactly (S1, S3, and S4's arithmetic). Substance holds; future full-suite claims must state the worktree file set.
4. **S4F6 grade (LOW/MEDIUM).** S4 grades the D2-C/D2-R burn asymmetry LOW/MEDIUM. I keep S4's grade but require it to be **named explicitly** in the owner acceptance (revoke+burn still drains; cancel+burn does not), because it qualifies the revoke half's closure asymmetrically and the "primary branch closes the burn" intuition must not be inherited by D2-R.

### 1.4 What no sergeant found (and I did not find either)

- No falsification of either design on the honest controller.
- No new funding channel in the 5 D2 transitions (S3 §1.2).
- No cross-policy value movement on the honest controller.
- No reservation-accounting break, no withdrawal bypass, no reentrancy state corruption (S4M7a/b guards hold).
- No new privileged function, role, or state variable in either diff (zero new functions — F-S1-1 intact).

## 2. Coordinator independent verification (my own runs)

| # | Claim verified | My run / read | Result |
|---|---|---|---|
| C20-V1 | S3F1 stipend-burn reproduces on combined tree, 141,060 gas | `forge test --match-test test_S3M1_stipendBurn_stillDrainsOnEveryTree -vv` in `~/workspace/8519-combined/` | **PASS — log line "S3M1 reverted postOp gas (lower bound of the drain, gas): 141060" — exact match** |
| C20-V2 | S4F1 accrued-read failure drains | `forge test --match-test test_S4M1_accruedQuotaRevert_stillDrains` in `~/workspace/8520-s4/` | **PASS — drain reproduces (postOp reverts `StreamNotFound`, nothing recorded)** |
| C20-V3 | S4F2 phantom spend: 10 lying settlements, registry ledgers zero | `forge test --match-test test_S4M6_spendLiesSuccess_sameQuotaBacksManySettlements -vv` in `~/workspace/8520-s4/` | **PASS — settledSpent delta 6,109,890,000,000,000 wei (~0.0061 ether), `getUserSpent == 0` — matches S4's 6,109,490,000,000,000 within 400 gwei fixture variance** |
| C20-V4 | Sizes on combined tree | `forge build --sizes` in `~/workspace/8519-combined/` | **Paymaster 24,562 B (14 B margin), lib 21,369 B, reservation 10,876 B — exact match** |
| C20-V5 | Detector has no log-reading path (S3-8520-F1) | `grep -c getLogs/eth_getLogs/recordLogs scripts/DetectBrickedPaymaster.s.sol` | **0 — confirmed. The script is a point-in-time `view` state reader; C4 as worded cannot be implemented by editing it** |
| C20-V6 | SDK regen cannot work as specified (S3-8520-F2) | Read `sdk/scripts/generate-abis.mjs` + `generate-inspection-abis.mjs` in full; `grep` fallback events in `sdk/src/`, `app/src/` | **Confirmed. `generate-abis.mjs` loads registry + paymaster-errors only; `generate-inspection-abis.mjs` loads exactly 5 named artifacts (paymaster, controller, NFT, defender, EntryPoint) — neither loads the lib artifact. Zero fallback-event references in `sdk/src/` or `app/src/`, so even the shipped D2-P pause event is absent from the SDK today** |
| C20-V7 | Production untouched 46de9a1..55556f5 | `git diff --name-only 46de9a1..55556f5` | **Only the 6 report files. Zero contract/SDK/script changes** |
| C20-V8 | EntryPoint postOp called exactly once (S2F5) | Read `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` `_postExecution` L700–712 | **Confirmed: `if (mode != PostOpMode.postOpReverted)` guards the postOp call. `ARCHITECTURE.md:173` "retries postOp once" is wrong; drain math uses one frame** |
| C20-V9 | `recordSpend` called with basePortion only (S4F2 mechanism) | `grep recordSpend contracts/GasPassPaymasterLib.sol` | **Confirmed (:1033 `recordSpend{...}(ctx.policyId, ctx.user, basePortion)`). Stream portion goes only to the daily bucket** |
| C20-V10 | S4F2 doc-bug attribution | Read `recordStreamDailySpend` interface comment + lib stipend comment (:283) | **Corrected (C20-1): the comment says "no quota counters" explicitly. S4's paraphrase is a misreading; the finding's mechanism stands, the doc-bug sub-claim is withdrawn** |

Not re-run by me: the full combined suite (S1 and S3 both reproduced 900/32/2 exactly; S4 reconciled 931/36/2 arithmetically — sufficient, and a third ~7-minute run adds nothing). Baseline full suite (841/0/2) likewise carried via arithmetic reconciliation through all three trees (S1 §1).

## 3. Consolidated finding list (all unresolved unless marked)

### HIGH

| ID | Finding | Evidence |
|---|---|---|
| **S3F1** (carried, confirmed, escalated) | Stipend-burn drain persists on every tree including combined. Malicious controller burning the 48,000-gas `spendFromStream` stipend → postOp reverts `StreamDebitFailed`, nothing recorded. **Escalations from S2:** the burn is passive and triggerless (zero trigger transactions, zero bundler involvement, no validation-time signal — normal sponsored traffic drains itself); key separation is the wrong shape of mitigation for a code trigger (prevents only the single-key profitable form; nothing against passive griefing, a single operator holding both keys, deployment-time substitution, or owner-key compromise via unfund→swap→refund; the paymaster cannot distinguish honest from rogue controller — same 6-function interface, no call-time codehash check). Per-op drain lower bound 141,060 gas (measured, mine + S2 + S3); full-bundle ≈414,000 gas/op (derived estimate). ~145 ops trip `H_halt` at 1 gwei; cumulative loss across halt→recover cycles NOT bounded. | S3M1 reproduced by S2, S3, S4, and me (C20-V1) |
| **S4F1** (new) | Accrued-read failure drains — a second F1 trigger the designs never enumerate. ANY `accruedQuota` failure (revert, or OOG on the 6,000-gas stipend) → `debitStream` reverts `StreamNotFound` → postOp reverts, charge unrecorded. The 8.5.19 Q1 claim ("the only uncovered sub-case is the spend stipend burn") is incomplete. Honest accrued cost 2,152 gas warm vs 6,000 stipend (3,848 margin); any controller change pushing honest cost past 6k converts every settle into a drain. | S4M1 executed; reproduced by me (C20-V2). S2F4 subsumed (code-verified companion) |
| **S4F2** (new) | Phantom stream spend — a lying controller re-spends the same 0.1 ether quota indefinitely, invisible to every quota/budget ledger. `settlePostOpLedgers` records ONLY `basePortion` in the registry quota ledgers; the stream portion goes only to the daily bucket. After 10 lying settlements: controller spent 0, accrued intact 0.1 ether, `getUserSpent == 0`, `getPolicySpent == 0`, funding ledger absorbed ~0.0061 ether, 11th validation still passes. Only bounds: physical EntryPoint deposit, `dailySpendLimit` (0 = unlimited by default), defender caps (0 = unset by default). | S4M6 executed; reproduced by me (C20-V3); mechanism confirmed by code (C20-V9). Doc-bug sub-claim corrected (C20-1) |
| **S2F1** (new, composition) | Halt recovery walks into the F-S1-1 brick. After any halt trip, `rebaselineDeposit()` alone cannot recover (S1 N1–N7); recovery requires an unfunded direct EntryPoint deposit followed by rebaseline. If that top-up is not rebaselined promptly and exceeds δ = 0.001 ether, it becomes unaccounted surplus and **permanently bricks the paymaster for that policy** under the accepted F-S1-1 fail-closed rule. The drain's own recovery procedure is a brick vector. Note: this composition is general to ANY halt trip (pause/cancel/revoke/burn), not only the burn — S2 frames it via the burn, but the recovery path is shared. No runbook step currently names this tripwire. | Logic verified against N1–N7 + F-S1-1 brick condition; no new code proposed (no adopt-surplus/unbrick function) |

### MEDIUM

| ID | Finding | Evidence |
|---|---|---|
| **S3F2** (carried) | Silent zero-accrued settle — recorded but unobservable via events (no fallback event when accrued is 0). Detector key `SpendSettled(streamPortion == 0)` has false positives (live-but-drained streams settle the same way — S1-20-L7) and needs correlation with the pinned stream id. | Reproduced (S3M4) |
| **S3F3** (carried) | Misbehaving-controller redirection is real, visible via fallback events, budget-bounded. Trust assumption extends to the whole spend call subtree including the registry (S4F3). | Reproduced (S3M2/S3M3/S3M6) |
| **S1-20-M1 / S4F4** (convergent) | Defender coupling / permissionless defender halt. Fallback spend feeds the defender's spend-rate buckets; `evaluateAndTrip()` is permissionless by design. 3 fallback settlements → 4.85e-5 ether/s vs 1e-5 threshold → breaker latched, all sponsorship halted. Attacker (stream owner + bundler, self-victim ops) profits from the beneficiary payment while causing the halt. Conditional on a configured threshold (default 0 = dormant; production value unknown). The D2-R report listed it as F6 ("accepted") but the coordinator synthesis dropped it — the ship decision must explicitly accept it or record the threshold choice. | S4M9 executed |
| **S2F2** | No live detection of the burn. Runbook §8.4 makes live reconciliation a MUST, but no monitor implementation exists — only the point-in-time `DetectBrickedPaymaster` script, which reports halt/brick *state*, not the burn *cause*. Detection latency is unbounded by any implemented control. | Repo-wide grep by S2 |
| **S2F3** | Key separation overstated as *the* S3F1 mitigation. It prevents only the single-key profitable form; the mitigation that actually addresses a code trigger is code verification (C1/C7) plus monitoring (C6). Must not be cited as the S3F1 mitigation. | §4 analysis by S2, endorsed by me |
| **S3-8520-F1** | C4 as specified is insufficient. The detector script is a point-in-time `view` state reader with no log-reading path; adding event names to it cannot monitor events. C4 must be restated as shipping a log-scanning monitor (three fallback topics + S3F2 key correlated with the pinned stream id) with rate-based alerting. | Confirmed by me (C20-V5) |
| **S3-8520-F2** | SDK regen as specified cannot work by re-running the generators. Neither generator loads the lib artifact; even the shipped D2-P pause event is absent from the SDK today. A re-run would silently produce identical output. Fix: extend a generator to merge lib-artifact event fragments, or add hand-written `parseAbiItem` fragments beside `SPEND_SETTLED_EVENT`, plus a consuming query. No funds at risk — monitoring blindness only. | Confirmed by me (C20-V6) |
| **S4F3** | Nested selector spoof — the fallback trusts unauthenticated returndata from ANY depth of the spend call subtree. A nested callee producing the 4-byte selector fires any fallback branch on a live, authorized stream. Trust extends from the controller to every contract in the subtree, including the registry. Impact: forced base-settlement of live streams (F3-class redirection), budget-bounded, event-visible. No unrecorded loss, no cross-policy movement. | S4M2/S4M3 executed |
| **S4F5** | Reentrant-validate gas grief — `validatePaymasterUserOp` has no `onlyEntryPoint` guard and runs full validation logic (~100k+ gas). An uncapped reentrant call from inside the 48k spend stipend eats the stipend; the honest debit then OOGs and the op drains. The stipend, not the guards, is the binding constraint on in-spend reentrancy (guards hold: S4M7a/b). | S4M7d executed |
| **S4F6** (LOW/MEDIUM per S4) | D2-C/D2-R burn asymmetry. A burning controller CANNOT drain a cancelled stream (D2-C primary branch short-circuits the spend call — S4M4 settles) but CAN drain a revoked stream (D2-R has no `authorizedSpenders` pre-read — S4M5 drains). Structural, not a bug; D2-R §9.3 rejected the state-exact re-check on gas grounds (25,601 gas headroom on the D2-R tree). Must be named explicitly in the owner acceptance for D2-R. | S4M4/S4M5 executed |

### LOW

- **S1-20-L1** — M2 misattribution in the size-and-gas report (burning-rig vs clean-rig comparison). Verdict unaffected.
- **S1-20-L2** — D2-C/D2-R full-suite totals stale (837/21/2, 866/2/2 vs 871/34/2, 902/13/2); delta is exactly the later-copied S3 harness files.
- **S1-20-L3** — "26/26 PASS" framing elides pass-by-reproduction (S3M1, S3M4).
- **S1-20-L5** — B2-9r re-enumeration scope likely misses the postOp-retry inversion (R-1-C4). The second (post-merge) enumeration must include it as an explicit 6th item.
- **S1-20-L6** — Gas-number fixture discipline (466,358 vs 505,819; 141,060 is a harness-frame measurement, not the EntryPoint-charged amount).
- **S1-20-L7** — S3F2 detector key false positives (see S3F2 above).
- **S1-20-L8** — Minor numeric/doc imprecisions (immaterial).
- **S2F5** — `ARCHITECTURE.md:173` "retries postOp once" is wrong (confirmed by me, C20-V8).
- **S2F6** — Runbook §8.3 rotation discipline omits the stream controller (the one pointer whose substitution enables S3F1).
- **S3-8520-F3** — No CI size tripwire exists (no `.github` directory at all).
- **S3F4** — Stale `settle` comment at `SponsorshipReservation.sol:635` (ship-time doc fix).
- **S3F5** — CH-27 shared-deployment residual marginally widened by D2-C.
- **S4F7** — Cross-policy settle via the stored paymaster on cancelled streams (CH-27 widening, now executed via S4A2).
- **S4F8** — Event attribution loss on combined triggers (only the cancel event fires; revoke invisible).

### INFO / corrections

- **C20-1 (coordinator correction)** — S4F2's doc-bug sub-claim is withdrawn: the `recordStreamDailySpend` comment accurately states "no quota counters". The phantom-spend mechanism stands.
- **S3-8520-F4** — `ReservationStreamCancelled` is NOT a dead error (still reverted on the reserve path, `:958`).
- **S3-8520-F5** — Size strategy holds by measurement (thin dispatcher, lib pressure valve, deletion offset).
- **S1-20-I1/I2/I3** — No contradiction between the three 8.5.19 sergeant reports; D2-R "UNVERIFIED" banner now stale in a good way; ship-gate 8 is the load-bearing gate (merge must be committed and hashed before the final re-run).
- **S4F9/S4F10** — Positives: reentrancy guards hold; mixed-trigger same-bundle interaction is clean.

### Carried, unchanged

- **D-13 stays C, N-CFG-3 stays NP.** Neither design proves the degraded δ/2 bound.
- **F-S1-1 (a) explicit owner decision intact** — all 6 conditions hold; zero new functions in either diff; no adopt-surplus/unbrick path; R-23 not classified fixed/discharged here.
- **R-23 remains OPEN** — closes on the combined tree only for the honest controller, and only when both halves ship together plus the owner overturns plus the post-merge re-audit.

## 4. Ship-gate status (consolidated, all 8 OPEN)

| # | Gate | Status | What remains |
|---|---|---|---|
| 1 | Owner overturn R-1 (D2-C) | **OPEN** | Owner decision required (see §5.1) |
| 2 | Owner overturn Defect-1 part (2) (D2-R) | **OPEN** | Owner decision required (see §5.2) |
| 3 | B2-9r re-enumeration over the D2 tree | **OPEN — count 1 of 2 banked** | S3's first clean re-enumeration: no new funding channel in any of the 5 transitions. Second consecutive clean re-enumeration required post-merge, over the merged tree, by an independent closer. Scope must add the R-1-C4 postOp-retry inversion as an explicit 6th item (S1-20-L5). Verdict for D2 trees: CONDITIONAL |
| 4 | Detector C4 | **OPEN — and restated** | Nothing added. C4 as worded cannot be implemented (detector has no log-reading path — confirmed C20-V5). Restated: ship a log-scanning fallback monitor (three fallback topics + S3F2 key correlated with the pinned stream id) with rate-based alerting; treat a cancel event as "cancel, revoke status unknown" (S4F8); add `StreamDebitFailed`/`StreamNotFound` postOp-revert watches as drain signals (S4F1/S4F5); add a spend-rate / `evaluateAndTrip` watch if a defender threshold is configured (S4F4) |
| 5 | Pin updates, not deletions (21 + 2 tests) | **OPEN** | All 23 pins still fail on the combined tree. Updates must record the owner decisions (gates 1–2) that authorise the change |
| 6 | SDK ABI regen | **OPEN — and restated** | Nothing regenerated. Regen as specified cannot work (confirmed C20-V6). Restated: extend a generator to merge lib-artifact event fragments, or add hand-written `parseAbiItem` fragments beside `SPEND_SETTLED_EVENT`, plus a consuming query (feeds the C4 monitor) |
| 7 | Stale comment fix (S3F4) + `actualGasCost` hygiene | **OPEN** | S3F4 comment still at `SponsorshipReservation.sol:635`; `actualGasCost` still in `debitStream`'s signature, unused on the cancelled path. Both trivial; both unaddressed. Also fix `ARCHITECTURE.md:173` (S2F5) at the same time |
| 8 | Final full-suite + SDK re-run on the merged tree | **OPEN** | No merged tree exists. The merge must be committed and hashed *before* the re-run so the numbers are attributable to a commit (S1-20-I3). The re-run must also measure C1 triple-trigger on the CH-48 rig (S4 §5.7, prediction ≈ C1-cancel 599,990) and pin the honest stipended-call costs against their stipends under cold-slot conditions (S4 §5.4) |

No gate is CLOSED. No gate is NOT APPLICABLE. Blocking order: owner decisions (1–2 + expanded acceptance §5.3) → pin updates + restated C4 monitor + restated SDK generator work (5, 4, 6) → comment/hygiene (7) → merged-tree re-run + second B2-9r count (8, 3).

## 5. Exact owner decisions still required

### 5.1 Overturn R-1 (D2-C)
The owner must explicitly overturn the R-1 fail-closed decision (cancelled stream mid-flight reverts postOp) to permit the D2-C fallback: cancelled streams settle base-only via the primary cancelled-read branch and the secondary `StreamIsCancelled` selector branch, and `SponsorshipReservation.settle` no longer reverts on cancelled streams. R-1 invariants are formally replaced by R-1-C1..C7 (verified by S1). Without this overturn, D2-C cannot ship.

### 5.2 Overturn Defect-1 part (2) (D2-R)
The owner must explicitly overturn Defect-1 part (2) (revoked spender mid-flight reverts postOp) to permit the D2-R fallback: a `CallerNotPolicyPaymaster` revert in `debitStream` settles base-only. Without this overturn, D2-R cannot ship.

### 5.3 Accept the expanded residual set (explicit, by name)
The owner must explicitly accept — as disclosed residuals, not as fixed — the following, each named:
- **S3F1** stipend-burn drain, naming the passive-triggerless form, the per-episode `H_halt` bound (~0.0604 ether at 1 gwei), the unbounded cumulative loss across halt→recover cycles, and the **S2F1 brick composition** (recovery top-up can itself brick the paymaster).
- **S4F1** accrued-read drain (any `accruedQuota` failure drains).
- **S4F2** phantom stream spend (deposit-bounded only; invisible to quota/budget ledgers; `dailySpendLimit` bound absent unless configured).
- **S4F3** nested selector spoof (trust extends to the spend call subtree including the registry).
- **S4F4 / S1-20-M1** defender coupling and permissionless defender halt (conditional on a configured threshold).
- **S4F5** reentrant-validate gas grief.
- **S4F6** revoke+burn asymmetry (revoke half's F1 exposure is strictly larger than the cancel half's).
- **S3F2** silent zero-accrued settle and **S3F3** misbehaving-controller redirection (carried).
Key separation alone is **not** sufficient acceptance evidence for S3F1 (S2F3). Acceptance without the live monitor (C6) and post-swap re-verification (C7) implemented first is blind acceptance (S2 §7).

### 5.4 Configuration decisions to record before deployment
- Defender spend-rate threshold value: 0 = S4F4 dormant; any nonzero value = live. Record the choice explicitly.
- `dailySpendLimit` per policy: 0 = S4F2's daily bound absent. Record the choice explicitly.
- Approve the restated C4 (log-scanning monitor) and restated gate 6 (generator extension) as the actual work items.

### 5.5 Approve the merge (implementation)
Only after §5.1–§5.3. The merge itself is the implementation step; it is not authorized by this review alone. Deployment remains a separate decision after gate 8 (post-merge re-audit) and the second B2-9r count.

## 6. What would change this verdict

- A **falsification on the honest controller** (a trigger-class drain, a cross-policy value move, a reservation-accounting break, or a withdrawal bypass with no misbehaving controller involved) would flip this review to FAIL. None was found by any sergeant or by me.
- A **stipend-exhaustion guard design** (C10) with its own adversarial review could close S3F1/S4F1/S4F5's spend-side cases — but it is a design task, not a ship-time patch, and must reckon with Defect 1 (a blanket fallback reopens the fail-open). The accrued leg (S4F1) needs separate design (the debit amount is unknown when accrued is unreadable).
- **Production defender threshold of 0 AND a `dailySpendLimit` set on every policy** would retire S4F4 and bound S4F2's daily leg — downgrading both, not closing them.

## 7. Evidence trail (coordinator)

1. Read all four sergeant reports in full (§1 reconciliation above).
2. Verified HEAD `55556f5`, working tree (only the 4 untracked S1–S4 reports), and `46de9a1..55556f5` = 6 report files only (C20-V7).
3. Reproduced S3M1 (141,060 gas), S4M1 (accrued drain), S4M6 (phantom spend, 6,109,890,000,000,000 wei, `getUserSpent == 0`) by my own runs (C20-V1..V3).
4. Re-measured combined-tree sizes by my own build (C20-V4).
5. Confirmed S3-8520-F1 by grep (C20-V5) and S3-8520-F2 by reading both SDK generators in full (C20-V6).
6. Confirmed S2F5 by reading canonical EntryPoint v0.7.0 `_postExecution` (C20-V8).
7. Confirmed S4F2's mechanism by code read (C20-V9) and corrected its doc-bug sub-claim by reading the actual comment (C20-V10, C20-1).
8. Did NOT re-run the full combined suite (see header note); did NOT modify any production contract, SDK, script, or existing report; did NOT overturn R-1 or Defect-1 part (2); did NOT assume owner acceptance of S3F1.

---

*Coordinator, Phase 8.5.20. Read-only audit — the only files created by this phase are the six `PHASE_8_5_20_*.md` reports, committed together at the end. No implementation, merge, deployment, or submission follows.*
