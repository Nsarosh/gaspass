# Phase 8.5.20 — Final Verdict: Independent Security Review & Ship-Gate Verification

| Field | Value |
|---|---|
| Phase | 8.5.20 (Independent Security Review & Ship-Gate Verification) |
| Date | 2026-12-08 |
| Baseline | Repo `~/workspace/pharos-gaspass/`, master, HEAD `55556f5` (Phase 8.5.19 design); design baseline `46de9a1` (Phase 8.5.18) |
| Scope | STRICTLY READ-ONLY audit. No production contracts modified, no merge, no deploy, no live tx, no PHRS, no Mainnet, no paid services, $0 budget |
| Reports | `PHASE_8_5_20_S1_REPORT.md`, `PHASE_8_5_20_S2_REPORT.md`, `PHASE_8_5_20_S3_REPORT.md`, `PHASE_8_5_20_S4_REPORT.md`, `PHASE_8_5_20_COORDINATOR_REPORT.md`, this file |

## 1. Executive verdict: CONDITIONAL PASS

**CONDITIONAL PASS.** The 8.5.19 design verdict survives: D2-C and D2-R are independently proven safe as mechanisms on the honest controller, the combined tree closes R-23's three trigger classes (cancel, pause, revoke) for the honest controller, every material number reproduced exactly, and B2-9r's first clean re-enumeration over the D2 trees is banked.

The conditions are substantive, not cosmetic. This review materially expanded the residual set the closure rests on — **three new HIGH findings** (S2F1, S4F1, S4F2), an escalated S3F1 threat model (passive, triggerless, key separation wrong-shaped), an executed defender-coupling availability attack, and two ship gates that cannot be executed as written (C4, SDK regen). **Nothing in this verdict authorizes merging, shipping, or deployment.** R-23 remains OPEN until a post-merge re-audit proves both trigger classes closed on the shipped tree.

**Explicit recommendation (§11): safe to proceed to implementation ONLY conditionally** — after the owner overturns R-1 and Defect-1 part (2) AND explicitly accepts the expanded residual set by name. Not safe to deploy.

## 2. Six-report verification matrix

All six 8.5.19 reports were verified by Sergeant 1 against actual source, tests, and commits, with independent re-execution; I confirmed the load-bearing items by my own runs (§8).

| # | Report | S1 verdict | Coordinator confirmation |
|---|---|---|---|
| 1 | `PHASE_8_5_19_D2C_DESIGN.md` | Substantively correct. 17/17 new tests pass (own run); fail-before 0/9 + 2/6 reproduced on baseline; C1-cancel 600,002 gas exact; sizes exact; R-1-C1..C7 replacement verified against code + tests. Minor: "15 lines" = 11 non-comment lines; full-suite total 837/21/2 stale (current worktree 871/34/2 — delta is exactly the later-copied S3 harness files). | Mechanism verified by S1's diff read + runs. I did not re-run the D2-C suite; S1's fail-before reproduction + exact gas/size matches are sufficient. |
| 2 | `PHASE_8_5_19_D2R_DESIGN.md` | Substantively correct. 27/27 new tests pass (own run) — closes the doc's own "UNVERIFIED" status. C1-revoke 586,543/624,399 measured (by S3 and S1). T1–T12 inventory verified in substance. Minor: full-suite total 866/2/2 stale the same way (902/13/2); revoke event full topic recorded for the first time (`0xf5635154…5908`). | Mechanism verified by S1's diff read + runs. |
| 3 | `PHASE_8_5_19_ADVERSARIAL_RESULTS.md` | Substantively correct. Matrix reproduced on all four trees; all C1 figures exact; S3M1 141,060 exact; S3A6 −447.4 gwei/episode exact. Caveats: "26/26 PASS" elides pass-by-reproduction (S3M1, S3M4); 141,060 is a harness-frame measurement, not the EntryPoint-charged amount. | S3M1 reproduced by me: 141,060 gas exact (C20-V1). S4's S3-harness re-run (43/47) agrees. |
| 4 | `PHASE_8_5_19_ACCOUNTING_PROOFS.md` | I-0–I-2, I-C1..C5, I-R1..R5, I-X1..X3 each rest on a verified mechanism + a re-run test. §5 "what is NOT proven" is accurate except it omits the defender coupling (S1-20-M1). F-S1-1: zero new functions in any diff. | Agreed. The defender coupling is now carried as S1-20-M1/S4F4 (MEDIUM, executed). |
| 5 | `PHASE_8_5_19_SIZE_AND_GAS_REPORT.md` | All sizes and C1 numbers re-measured exactly. Combined lib +181 B < +204 B sum (shared dispatch) confirmed. 700k NOT required follows. **One wrong causal claim:** M2 289,426 is the burning-rig M2 on every tree, not a combined-tree fixture effect (S1-20-L1); the clean-rig M2 is 281,465 on every tree. Verdict (PASS) unaffected. | Sizes re-measured by me: paymaster 24,562 B (14 B margin), lib 21,369 B, reservation 10,876 B — exact (C20-V4). S3 independently confirmed the M2 fixture explanation. |
| 6 | `PHASE_8_5_19_FINAL_RECOMMENDATION.md` | Combined full suite 900/32/2 reproduced exactly, failures verified name by name (21 D2-C + 2 D2-R + 8 duplicates + 1 R6). "Production master untouched" verified (only 6 report files). Ship gates 1–8 accurately enumerate the open work. Residual list omits the defender coupling; "R-23 closes when both halves ship together" is correctly conditioned elsewhere but could be misread in the §1 table. | Production-untouched verified by me (C20-V7). Combined suite reproduced exactly by S1 and S3 independently; S4 reconciled 931/36/2 arithmetically. |

**Bottom line:** the six reports are substantively correct. No material technical claim was found wrong. The corrections are: one omitted residual (defender coupling), one misattributed comparison (M2), stale per-tree suite totals, "26/26" framing, and fixture/frame labels on gas figures. None changes any design verdict.

## 3. D2-C findings

**Verdict: SAFE TO IMPLEMENT, conditional on the owner overturning R-1.** Not falsified on the honest controller.

- **Mechanism verified (S1):** primary branch (cancelled-read → `StreamCancelledFallbackToBase` + return 0) + secondary selector branch (`StreamIsCancelled` `0xa209a345`, verified via `cast keccak`) + reservation `settle` no longer reverts `ReservationStreamCancelled` (N-D2C-1 genuine and correctly scoped). 17/17 new tests pass; fail-before 0/9 + 2/6 reproduced on baseline. C1-cancel 600,002 gas (49,998 headroom). Paymaster +0 B, lib +129 B, reservation −278 B.
- **R-1 replacement verified (S1):** R-1-C1..C7 each map to code + a passing test. What is genuinely given up is exactly what the report says: the loud-revert signal itself.
- **N-D2C-1 confirmed:** S3's 8.5.18 claim "N4 fixed for all three triggers" was never probed for cancel; the reservation `settle` revert is the proof. The removal's safety argument holds (caller gate intact, reserve check kept, status gate blocks double-settle).
- **New residuals applying to D2-C:** S4F1 (accrued-read drain — the `accruedQuota` leg has no fallback), S4F2 (phantom spend via lie-success), S4F4/S1-20-M1 (defender coupling — fallback volume can trip the breaker). **Positive asymmetry (S4F6):** D2-C's primary cancelled-read short-circuits the spend call, so a burning controller CANNOT drain a cancelled stream (S4M4 settles) — this protection does not extend to D2-R.
- **Coverage gap (S1-20-L4, now S4F1):** an `accruedQuota`-read failure is uncovered by any fallback; the proofs rest on "streams are never deleted", not on the 6,000-gas stipend.

## 4. D2-R findings

**Verdict: SAFE AS A MECHANISM; ship gated on the owner overturning Defect-1 part (2) + B2-9r re-enumeration + the conditions in §11.** Not falsified on the honest controller.

- **Mechanism verified (S1):** one catch branch on the `CallerNotPolicyPaymaster` selector (`0x74ce0695`, verified) → return 0 + `StreamSpenderRevokedFallbackToBase`. Zero new functions. 27/27 new tests pass — this closes the doc's own "UNVERIFIED" status (verified three times over: S3, coordinator, S1). C1-revoke 586,543/624,399 on the D2-R tree — the tightest margin in the system (25,601 headroom); on the combined tree 581,735/619,591 (binding shipped margin is pause at 30,194, not 25,601). Paymaster +0 B, lib +75 B.
- **Narrowness verified (S1):** validation proves prior authorization (`_requireStreamWiring`); registry binding immutable (`PaymasterAlreadyBound`, `GasPassRegistry.sol:495`); no in-bundle op can change `authorizedSpenders`. The stated exception is exact (same selector also fires when the registry is unset/codeless — unreachable mid-flight; base-settle is still the correct outcome for an already-validated op).
- **T1–T12 inventory verified in substance (S1).** T12's cross-policy half is argued, not separately probed as a multi-policy test — but S3A7 passes and confirms per-policy budget settlement, the load-bearing half.
- **New residuals applying to D2-R:** S4F1, S4F2, S4F5 (reentrant-validate grief), S4F6 (revoke+burn still drains — D2-R has no `authorizedSpenders` pre-read, so a burning controller defeats it; the asymmetry is structural, and D2-R §9.3's rejection of the state-exact re-check stands on gas grounds but should be revisited as a follow-up, with its cost measured against the 25.6k/30.4k C1-revoke headroom).
- **State-exact re-check (S1 §3):** rejected on a gas argument that now has a number attached (25,601 gas headroom on the D2-R tree, 30,409 combined). I am not recommending the re-check — only that the ship decision record the trade explicitly: it is the only known closure for the stipend-burn *revoke* shape.

## 5. Combined-tree findings

**Verdict: R-23's three trigger classes (cancel, pause, revoke) close on the combined tree FOR THE HONEST CONTROLLER.** "R-23 CLOSES" must always be read with that condition plus the expanded residual acceptance (§10). As a shipped property: not yet — nothing is merged.

- **Closure verified (S1, S3, S4):** all 26 S3 own tests pass (incl. 2 pass-by-reproduction: S3M1, S3M4 — the harness file as run is 43/47, with 4 inherited drain pins failing because the drain is closed); combined full suite 900/32/2 reproduced exactly by S1 and S3, failures verified name by name (21 D2-C pins + 2 D2-R pins + 8 duplicates + 1 R6 pin failing because the victim succeeds); S3A5 (5 victims, revoke+cancel, 2:1 fees) passes, so the fee-flip profit is gone; S3A6 (10-episode mixed loop) passes at −447.4 gwei/episode.
- **Interaction is clean and slightly cheaper (S1, S4):** combined lib +181 B < +204 B sum; C1-cancel 599,990 vs 600,002; C1-pause 619,806 vs 624,635 (reservation `settle` no longer calls `isStreamCancelled`). Mixed-trigger same-bundle (S4A1: cancel victim 576,367 gwei + revoke victim 637,232 gwei) settles with exact event attribution and no cross-policy bleed. Triple state resolves through the primary cancel branch (S4M8) — with the caveat that the revoke is then invisible in events (S4F8).
- **The combined tree is the closest proxy for the ship tree — not the ship tree (S1).** Differences remaining: 23 pin updates, detector keys (C4), SDK ABI regen, S3F4 comment fix, and the combined worktree is uncommitted (staged D2-C + unstaged D2-R, no commit hash pins it). Every number must be re-measured on the merged tree (gate 8), and the merge must be committed and hashed *before* that re-run.
- **The combined tree does not change the residual set (S1):** S3F1 reproduces on combined (S3M1, 141,060 gas — reproduced by me); S3F2 reproduces (S3M4); S3F3 is real, visible, budget-bounded. The combined tree closes the three trigger classes, not the malicious-controller class.
- **Mutation sensitivity (S3):** killing the secondary cancel branch (selector swap, in a scratch copy) is caught by 4 independent tests (S3M2, S3M5, S3M6, `test_D2C_S3R13_cancelledReadFails_stillSettles`). The secondary branch is genuinely load-bearing and genuinely tested.

## 6. S3F1 threat model and residual risk

**S3F1 is CONFIRMED and stays HIGH. Not fixed, not downgraded, not accepted by any owner decision.** (S2, confirmed by S1, S3, S4, and my own reproduction.)

- **Reproduction:** S3M1 passes on the combined tree — reverted-postOp frame **141,060 gas** (measured lower bound; reproduced by S2, S3, and me exactly). Full-bundle drain ≈ 414,000 gas/op (derived estimate, ±10k). At 1 gwei ≈ 0.000414 ether/op: ~145 ops trip `H_halt` (0.06 ether), ~2,415 ops drain a 1-ether deposit. Per-episode loss bounded by `H_halt` + one charge (≈ 0.0604 ether at 1 gwei); **cumulative loss across halt→recover cycles is NOT bounded** (S1 proved 0.161688 ether over 2 pause episodes; the burn has the same shape).
- **Three escalations beyond the 8.5.19 write-up (S2):**
  1. **The burn is passive and triggerless.** Unlike pause/cancel/revoke, it needs zero trigger transactions; once a rogue controller is pointed at, normal sponsored traffic drains itself. No validation-time signal exists (a controller burning only `spendFromStream` passes validation cleanly).
  2. **Key separation is the wrong shape of mitigation for a code trigger.** It prevents only the single-key *profitable* form (forces collusion for trigger+collect). It does nothing against passive griefing, a single operator holding both keys (procedural, unenforceable — the beneficiary is a per-bundle `handleOps` parameter, not a registered identity), deployment-time substitution, or owner-key compromise via unfund→swap→refund. The paymaster cannot distinguish honest from rogue controller (same 6-function interface, no call-time codehash check). The shipped `GasStreamController.spendFromStream` itself cannot burn — the trigger requires a *different controller contract* at the pointer.
  3. **Recovery composes with the F-S1-1 brick (S2F1, HIGH).** Each episode ends in an `H_halt` trip; recovery needs an unfunded direct EntryPoint deposit + rebaseline; if that top-up exceeds δ = 0.001 ether and is not rebaselined promptly, it permanently bricks the paymaster for that policy. This composition is general to ANY halt trip, not only the burn.
- **D2-C/D2-R do not touch S3F1.** The burn produces empty returndata, which matches no fallback selector; no fallback branch ever fires. S3F1 is orthogonal to all three R-23 trigger classes.
- **Controls audit (S2):** implemented — `VerifyDeployment` codehash pin (C1, point-in-time at deploy), pointer freeze while funded (C2), `H_halt` upper halt (C3), guardian `pause()` (C4), `DetectBrickedPaymaster` point-in-time script (C5). Proposed/procedural only — live monitor (C6, runbook §8.4 makes it a MUST but no implementation exists; detection latency unbounded), post-swap re-verification discipline (C7; runbook §8.3 omits the controller — S2F6), key separation (C8). Not implemented — stipend-exhaustion guard (C10, a design task, not a ship-time patch).
- **Second drain entry (S4F1 / S2F4):** the 6,000-gas `accruedQuota` call is also fail-closed (`catch { revert StreamNotFound }`); a burn there drains with a smaller frame. Any future guard must cover both calls.
- **Ship-gate statement (S2):** S3F1 blocks any claim of safety against a malicious controller. Ship requires explicit owner acceptance naming the passive form, the per-episode bound, unbounded cumulative loss, and the S2F1 brick composition — with the live monitor and post-swap re-verification implemented first — or a separately reviewed stipend-exhaustion guard design. Key separation alone is not sufficient acceptance evidence.

## 7. B2-9r, C4 and SDK ship-gate status

- **B2-9r over the D2 trees: CONDITIONAL — count 1 of 2 (S3).** S3 re-derived the scope independently from the code diff (exactly 2 files changed, 0 new functions, 0 new errors, single `.call{value:}` at `GasPassPaymaster.sol:1902`, zero delegatecall/selfdestruct/transfer/send/tx.origin; selectors re-verified via `cast keccak`) and checked each of the 5 new transitions for a funding channel — **none found**. Fallbacks charge the same `settledCost` to the same base ledger, already admitted at validation; `SHORT_obs` unmoved. But B2-9r PROVEN requires two consecutive clean re-enumerations by the project's own rule; this is the first. **Gate 3 stays OPEN.** The second enumeration must be post-merge, over the merged tree, by an independent closer — and its scope must add the R-1-C4 postOp-retry inversion as an explicit 6th item (S1-20-L5). This enumeration covers the D2 delta only, against the Closer 15 inventory for the rest of the tree; it is not a from-scratch full re-enumeration.
- **Detector C4: OPEN — and restated (S3-8520-F1, MEDIUM).** Nothing added. The detector script is a point-in-time `view` state reader with **zero** log-reading references (confirmed by me: `grep -c getLogs/eth_getLogs/recordLogs` = 0). Adding event names to it cannot monitor events. Restated C4: ship a log-scanning monitor (three fallback topics + S3F2 key correlated with the pinned stream id) with rate-based alerting; treat a cancel event as "cancel, revoke status unknown" (S4F8); add `StreamDebitFailed`/`StreamNotFound` postOp-revert watches as drain signals; add a spend-rate / `evaluateAndTrip` watch if a defender threshold is configured (S4F4).
- **SDK regen: OPEN — and restated (S3-8520-F2, MEDIUM).** Nothing regenerated. Regen as specified cannot work: `generate-abis.mjs` loads registry + paymaster-errors only; `generate-inspection-abis.mjs` loads exactly 5 named artifacts — neither loads the lib artifact (confirmed by me, reading both generators in full). Even the already-shipped D2-P pause event is absent from the SDK today; a re-run would silently produce identical output. Restated gate 6: extend a generator to merge lib-artifact event fragments, or add hand-written `parseAbiItem` fragments beside `SPEND_SETTLED_EVENT`, plus a consuming query (feeds the C4 monitor). No funds at risk — monitoring blindness only.
- **All 8 ship gates OPEN** (see coordinator report §4 for the consolidated table). No gate is CLOSED; none failed on mechanism. Blocking order: owner decisions → pin updates + restated C4 monitor + restated SDK generator work → comment/hygiene → merged-tree re-run + second B2-9r count.

## 8. Runtime bytecode and gas-floor verification

Measured independently by S1 and S3 on all four trees; sizes re-measured by me on the combined tree (C20-V4). All figures match the 8.5.19 claims exactly.

| Contract | Baseline 46de9a1 | D2-C | D2-R | Combined | Δ combined |
|---|---|---|---|---|---|
| GasPassPaymaster | 24,562 | 24,562 | 24,562 | **24,562** | **+0** |
| GasPassPaymasterLib | 21,188 | 21,317 | 21,263 | **21,369** | **+181** |
| SponsorshipReservation | 11,154 | 10,876 | 11,154 | **10,876** | **−278** |
| GasPassRegistry / GasStreamController / SelfDefendingController | 16,937 / 5,947 / 10,893 | unchanged | unchanged | unchanged | +0 |

- **Paymaster 14 B EIP-170 margin preserved on every tree (+0 B).** Size strategy holds by measurement: thin dispatcher, lib pressure valve (3,207 B headroom combined), deletion offset (−278 B reservation). **No CI size tripwire exists** (S3-8520-F3, LOW — no `.github` directory at all); the 14 B margin is guarded only by the cliff test. Margin history 66 → 19 → 14 B with no early warning remains unaddressed. The 8.5.19 recommendation of a tripwire at 24,400 B is unimplemented.
- **Gas floors unchanged (postOp 650k, validation 300k), never lowered.** Worst C1 overall: D2-R-tree revoke opReverted **624,399** (25,601 headroom). Worst on the combined tree: pause **619,806** (30,194 headroom). C1-cancel 600,002/599,990; C1-revoke 586,543/624,399 (D2-R tree), 581,735/619,591 (combined); C1-pause 619,806 (combined). C2 validation M2 **289,426** on all three design trees (10,574 headroom, 3.5% — the thinnest validation margin in the system). **700k floor NOT required (5th ruling, concurring).** The forge-direct 688,393 window+burning-defender figure (Closer 14) remains a cold-access artifact measuring failed settlements, not a C1 case.
- **Full suites (independent runs):** baseline 841/0/2 (carried via arithmetic reconciliation); D2-C 871/34/2 (S1 — quoted 837/21/2 is stale, delta is the later-copied S3 harness files); D2-R 902/13/2 (S1 — quoted 866/2/2 stale the same way); combined **900/32/2** (S1 and S3, exact match; all 32 failures accounted for: 21 D2-C pins + 2 D2-R pins + 8 duplicates + 1 R6 pin). S4's tree: 931/36/2 (969) — reconciles exactly (900+12+19=931; 32+4=36). SDK vitest **142/142** (S1, S3, my run context). No previously-passing test newly fails.
- **Mutation testing (S3):** killing the secondary cancel branch is caught by 4 independent tests — the suite is mutation-sensitive for that branch.

## 9. All unresolved Critical/High/Medium findings

### Critical
**None.** No Critical finding was raised by any sergeant or by me.

### HIGH (4, all unresolved)

| ID | Finding |
|---|---|
| **S3F1** (carried, confirmed, escalated) | Stipend-burn drain persists on every tree including combined. Passive, triggerless; key separation wrong-shaped mitigation; per-op drain ≥141,060 gas; cumulative loss across halt→recover cycles unbounded. |
| **S2F1** (new) | Halt recovery walks into the F-S1-1 brick — the recovery top-up itself can permanently brick the paymaster if the rebaseline is missed. General to any halt trip. |
| **S4F1** (new) | Accrued-read failure drains — a second F1 trigger the designs never enumerate; Q1 claim incomplete. |
| **S4F2** (new) | Phantom stream spend — lying controller re-spends the same quota indefinitely; invisible to every quota/budget ledger; only the physical EntryPoint deposit bounds it. |

### MEDIUM (10, all unresolved)

| ID | Finding |
|---|---|
| **S3F2** (carried) | Silent zero-accrued settle; detector key has false positives, needs pinned-stream correlation. |
| **S3F3** (carried) | Misbehaving-controller redirection — real, visible, budget-bounded; trust extends to the spend call subtree (S4F3). |
| **S1-20-M1 / S4F4** (convergent) | Defender coupling / permissionless defender halt — fallback spend feeds spend-rate buckets; `evaluateAndTrip()` is permissionless; 3 fallback settlements trip the breaker and halt all sponsorship. Conditional on a configured threshold. |
| **S2F2** | No live detection of the burn; detection is point-in-time only; latency unbounded. |
| **S2F3** | Key separation overstated as *the* S3F1 mitigation. |
| **S3-8520-F1** | C4 as specified is insufficient — detector has no log-reading path; restate as a log-scanning monitor. |
| **S3-8520-F2** | SDK regen as specified cannot work — neither generator reads the lib artifact. |
| **S4F3** | Nested selector spoof — fallback trusts unauthenticated returndata from any depth of the spend call subtree, including the registry. |
| **S4F5** | Reentrant-validate gas grief — `validatePaymasterUserOp` has no `onlyEntryPoint` guard; uncapped reentrant call eats the 48k stipend and drains. |
| **S4F6** (LOW/MEDIUM per S4) | D2-C/D2-R burn asymmetry — burning controller cannot drain a cancelled stream but CAN drain a revoked stream. |

### LOW (unresolved; see coordinator report §3 for the full list)
S1-20-L1 (M2 misattribution), S1-20-L2 (stale suite totals), S1-20-L3 ("26/26" framing), S1-20-L5 (B2-9r scope missing retry inversion), S1-20-L6 (gas fixture discipline), S1-20-L7 (S3F2 detector false positives), S1-20-L8 (minor imprecisions), S2F5 (`ARCHITECTURE.md:173` wrong — confirmed by me), S2F6 (runbook §8.3 omits the controller), S3-8520-F3 (no CI size tripwire), S3F4 (stale `settle` comment), S3F5 (CH-27 widened), S4F7 (cross-policy settle via stored paymaster, executed), S4F8 (event attribution loss on combined triggers).

### Carried, unchanged
- **D-13 stays C, N-CFG-3 stays NP.** Neither design proves the degraded δ/2 bound.
- **F-S1-1 (a) explicit owner decision intact** — all 6 conditions hold; zero new functions in either diff; no adopt-surplus/unbrick path; R-23 not classified fixed/discharged here.
- **R-23 remains OPEN** — closes on the combined tree only for the honest controller, and only when both halves ship together plus the owner overturns plus the post-merge re-audit.

## 10. Exact owner decisions still required

1. **Overturn R-1 (D2-C)** — permit the D2-C fallback (primary cancelled-read branch + secondary `StreamIsCancelled` selector branch + `settle` no longer reverting on cancelled streams). R-1 invariants formally replaced by R-1-C1..C7.
2. **Overturn Defect-1 part (2) (D2-R)** — permit the D2-R fallback (`CallerNotPolicyPaymaster` catch branch → base-only settle).
3. **Accept the expanded residual set explicitly, by name** — S3F1 (naming the passive-triggerless form, the per-episode `H_halt` bound, unbounded cumulative loss, and the S2F1 brick composition), S4F1, S4F2, S4F3, S4F4/S1-20-M1, S4F5, S4F6, S3F2, S3F3. Key separation alone is not sufficient acceptance evidence for S3F1. Acceptance without the live monitor (C6) and post-swap re-verification (C7) implemented first is blind acceptance.
4. **Record configuration decisions before deployment** — defender spend-rate threshold value (0 = S4F4 dormant; nonzero = live); `dailySpendLimit` per policy (0 = S4F2's daily bound absent). Approve the restated C4 (log-scanning monitor) and restated gate 6 (generator extension) as the actual work items.
5. **Approve the merge (implementation)** — only after decisions 1–3. Deployment remains a separate decision after gate 8 (post-merge re-audit) and the second B2-9r count.

This review does NOT overturn R-1 or Defect-1 part (2) on the owner's behalf, does NOT assume owner acceptance of S3F1 or any other residual, and does NOT treat design proof as production proof.

## 11. Explicit recommendation: safe to proceed to implementation or not

**CONDITIONALLY YES — safe to proceed to implementation (merge) only if the owner decisions in §10 (items 1–3) are all made explicitly, on the record.**

- The mechanisms are proven safe within their stated scope (honest controller). Merging the code does not make anything worse — the code does what it claims, the numbers reproduce exactly, the tests are mutation-sensitive, and the merge is the step that makes the post-merge verification possible at all.
- **Without those decisions, NO.** Do not merge, do not ship, do not deploy. An implementation that proceeds on an assumed overturn or an assumed residual acceptance would silently convert a conditional design proof into an unconditioned shipped claim — exactly the failure this review exists to prevent.
- **Even with those decisions, this is not a deployment approval.** Deployment additionally requires: gates 4–8 executed in their corrected form (restated C4 monitor, restated SDK generator work, pin updates, comment/hygiene fixes, merged-tree full-suite + SDK re-run with C1 triple-trigger measured and honest stipended-call costs pinned under cold-slot conditions), the second consecutive clean B2-9r re-enumeration over the merged tree, the live monitor (C6) and post-swap re-verification (C7) implemented, and the configuration decisions in §10 item 4 recorded.
- **Follow-up (not a ship blocker):** revisit the rejected state-exact post-debit re-check (D2-R §9.3) as the candidate fix for the spend-side stipend-exhaustion drains (S3F1/S4F5), with its gas cost measured against the 25.6k/30.4k C1-revoke headroom; and scope a stipend-exhaustion guard design (C10) with its own adversarial review, reckoning explicitly with Defect 1. The accrued leg (S4F1) needs separate design.

**Stop condition:** stop after this report and commit. Wait for explicit owner review and decision. Do not proceed to implementation, merging, deployment, or submission on the basis of this review alone.

---

*Phase 8.5.20, Final Verdict. Read-only audit — the only files created by this phase are the six `PHASE_8_5_20_*.md` reports, committed together at the end.*
