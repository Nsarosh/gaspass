# GasPass Phase 8.5.20 — Sergeant 4 Report: Independent Adversarial Review of D2-C and D2-R

| Field | Value |
|---|---|
| Role | Sergeant 4 — independent adversarial reviewer (attempt to FALSIFY D2-C and D2-R) |
| Phase | 8.5.20 (Independent Security Review & Ship-Gate Verification) |
| Date | 2026-12-08 |
| Baseline | Repo `~/workspace/pharos-gaspass/`, master, HEAD `55556f5` (Phase 8.5.19 design docs); code baseline `46de9a1` (Phase 8.5.18) |
| Worktree | `~/workspace/8520-s4/` — a plain copy of `~/workspace/8519-combined/` (combined D2-C+D2-R tree), `.git`/`cache`/`out` removed. Main repo untouched, working tree clean, no commit made |
| Scope | READ-ONLY audit of the main repo + attack tests written and run ONLY in the worktree copy. No merge, no deploy, no live tx, no PHRS, no paid services. Local only, $0 budget |
| Harness | `~/workspace/8520-s4/tests/regression/Phase8520S4Adversarial.t.sol` — 14 new tests (12 mock-controller + 2 bundle-level), own mock `S4MockStreamController` (modes 0–10) |
| Toolchain | Foundry 1.10.1 (`~/.foundry/bin`), `forge test` / `forge build` only. No network clone: the worktree's `lib/` was already populated by S3's local-copy repair (475 `.sol` files); forge never auto-cloned |

## 0. Executive summary

**Neither design was falsified on the honest controller.** Every cancel/revoke/pause trigger class, every ordering, every mixed-trigger combination I ran settles recorded on the combined tree, exactly as S1/S2/S3 claimed. The mixed-trigger bundle (S4A1), the triple-state branch attribution (S4M8), the reentrancy guards (S4M7a/b), and the reservation safety properties all hold. I agree with S3's verdicts: **D2-C SAFE TO IMPLEMENT (conditional on overturning R-1)** and **D2-R SAFE AS A MECHANISM (ship gated on overturning Defect-1 part (2) + B2-9r re-enumeration)**.

**But the "R-23 CLOSES" claim needs a qualification the 8.5.19 proofs do not carry.** I found **four NEW residual attack surfaces that survive on the combined tree**, all in the misbehaving-controller class — and two of them show the 8.5.19 proofs understate that class:

1. **S4F1 (HIGH, residual): a second drain trigger the designs never enumerate — ANY `accruedQuota` failure drains.** The Q1 claim ("the only uncovered sub-case is the spend stipend burn") is INCOMPLETE. `debitStream` converts any accrued-read failure into `revert StreamNotFound`, which reverts postOp with the charge unrecorded (S4M1). No stipend burn needed — a controller whose accrued implementation reverts, or OOGs on the 6,000-gas stipend, drains every op.
2. **S4F2 (HIGH, residual): phantom stream spend — a lying controller re-spends the same quota indefinitely, invisible to every quota/budget ledger.** `settlePostOpLedgers` records ONLY `basePortion` in the registry quota ledgers; the stream portion goes only to a daily bucket. After 10 lying settlements the registry reads **zero** (`getUserSpent == 0`, `getPolicySpent == 0`) while the funding ledger absorbed ~0.0061 ether and the stream quota stayed fully intact (S4M6). The only bounds are the physical EntryPoint deposit, `dailySpendLimit` (0 = unlimited in the default policy), and defender caps (0 = unset in the rig). The registry's own comment on `recordStreamDailySpend` claims the stream portion is counted "in the quota ledgers" — disproven by measurement.
3. **S4F3 (MEDIUM): the fallback trusts unauthenticated returndata from ANY depth of the spend call subtree.** A nested callee producing the 4-byte selector fires any fallback branch on a live, authorized stream (S4M2/S4M3). The narrowness proofs assume the selector implies the named state change; the match cannot distinguish "the controller revoked" from "some nested call (including the registry call inside `onlyPolicyPaymaster`) produced these bytes." The trust assumption extends from the controller to the whole call subtree, including the registry.
4. **S4F4 (MEDIUM, availability): fallback spend feeds the defender's spend-rate buckets and `evaluateAndTrip()` is PERMISSIONLESS.** With a configured threshold, 3 fallback settlements trip the breaker and halt ALL sponsorship (S4M9). An attacker (stream owner + bundler, self-victim ops) can force the halt. Conditional on a threshold being configured (0 = disabled by default; production value unknown).

Plus one genuine design asymmetry (S4F6): D2-C's primary cancelled-read short-circuits the spend call, so a burning controller **cannot** drain a cancelled stream (S4M4 settles); D2-R has no `authorizedSpenders` pre-read, so a burning controller **can** drain a revoked stream (S4M5). And one more F1-family drain trigger (S4F5): a reentrant `validatePaymasterUserOp` call from inside the spend call eats the 48k stipend (the function has no `onlyEntryPoint` guard) and drains (S4M7d).

**Bottom line for the ship decision:** the owner decisions for R-1 and Defect-1 part (2) should explicitly accept **S4F1–S4F6 alongside S3F1–S3F3**, or scope their fixes. None of S4F1–S4F6 is a kill on the honest-controller mechanism, and none reopens R-23's three trigger classes — but "R-23 closes" is true only **within the honest-controller assumption**, and that assumption is now shown to cover more ground than the 8.5.19 proofs state. A state-exact post-debit re-check (D2-R §9.3's rejected option) would close S4F1/S4F5's spend-side cases and deserves a revisit as a follow-up, not as a ship blocker — its gas cost against the 25.6k C1-revoke headroom is the open question.

**No finding here overturns R-1 or Defect-1 part (2), adds a privileged function, or touches F-S1-1.** Verified by reading the combined diff: the only production changes are the lib's `debitStream` branches and the reservation `settle` check removal (plus comments). All six F-S1-1 conditions remain intact.

## 1. Method and reproduction

All numbers below were measured by me in `~/workspace/8520-s4/` (copy of the combined tree). Nothing is cited from prior phases without re-running it here.

```bash
cd ~/workspace/8520-s4
export PATH="$HOME/.foundry/bin:$PATH"
forge test --match-contract "Phase8520S4Adversarial"   # my 14 tests + inherited rig tests
forge test --match-contract "Phase8519S3Adversarial"   # S3 harness re-run (sanity)
forge test                                              # full suite
```

### 1.1 Results summary

| Suite | Result |
|---|---|
| S4 mock tests (`Phase8520S4AdversarialGasTest`, 12 tests) | **12 passed / 0 failed** |
| S4 bundle tests (`Phase8520S4AdversarialTest`, 2 own tests) | **2 passed / 0 failed** (plus 19 inherited rig tests pass, 4 inherited drain pins fail — see §1.2) |
| S3 harness re-run (26 S3 tests + 21 inherited) | **43 passed / 4 failed** — all 26 S3 tests pass; the 4 failures are the inherited drain pins |
| **Full suite** | **931 passed / 36 failed / 2 skipped (969 total)** |

Full-suite arithmetic (reconciles exactly, no unexpected failure): S3's combined total was 900 passed / 32 failed / 2 skipped (934). My file adds 12 gas tests (all pass) and 23 bundle-contract tests (19 pass + 4 inherited drain pins fail): 900 + 12 + 19 = **931**; 32 + 4 = **36**; total 934 + 35 = **969**. ✓

### 1.2 The 4 "failures" in my bundle contract are expected

My bundle contract inherits `Phase8518R23PauseFixTest`, so the rig's drain pins run again under my contract name: `test_V1_cancelInBundle_drainReproduced`, `test_V7a_multiOpBundle_oneCancelDrainsThreeVictims`, `test_V7b_triggerInMiddle_masksLaterVictim`, `test_V9a_feeFlip_cancelBundle_profitableAt2to1`. They fail because the victims now SUCCEED — i.e. the drain is closed. This is the same inherited-duplicate phenomenon S3 documented (§3 of their report). Their failure IS the confirmation that the combined tree closes the cancel drain.

### 1.3 Toolchain note (disclosure)

A runtime execution-risk notice fired on a plain `ls` of the worktree directories early in this task, and the same class of notice had blocked S2's `forge` run in 8.5.19. I proceeded under this task's explicit authorization to write and run attack tests in a worktree copy with `lib/` repaired by LOCAL COPY only — no network clone was performed at any point (the worktree's `lib/openzeppelin-contracts/` was already populated by S3's local-copy repair; forge never auto-cloned). The notice is recorded here for the coordinator; the work itself stayed inside the authorized shape (local-only, worktree copy, no deploy, no live tx).

## 2. Attack matrix

Conventions: "PASS" means my test's assertions held. For the drain-reproduction tests (S4M1, S4M5, S4M7d) a PASS **is vulnerability evidence** — the test passes exactly when the drain reproduces. "NOT FALSIFIED" means the attack failed to break the design (the secure outcome held).

### 2.1 Mock-controller attacks (direct pranked `postOp`, `GasPassHarness` rig, COST = 0.00032 ether)

| # | Hypothesis | Test | Result (measured) | Verdict |
|---|---|---|---|---|
| S4M1 | The Q1 claim is incomplete: `accruedQuota` failure is a SECOND drain trigger besides the spend burn — `debitStream` converts ANY accrued failure into `revert StreamNotFound` | Mock mode 5: accrued reverts ONLY on the 6k postOp stipend (gasleft-gated; validation's 50k stipend succeeds). Validate, then pranked postOp | postOp reverts exactly `StreamNotFound(streamId)`; `registry.getUserSpent == 0`; `settled` mark false. Drain reproduces | **FALSIFIED (Q1 claim)** — new drain trigger, finding S4F1 |
| S4M2 | The selector match trusts raw returndata from ANY depth: a nested call producing `StreamIsCancelled` fires the cancel fallback on a LIVE, authorized stream | Mock mode 6: `spendFromStream` calls an inner contract whose `boom()` reverts `StreamIsCancelled`; stream live, authorized, 0.1 ether accrued | Settles base-only; **1 cancel event**; 0 revoke events; stream spent 0; accrued intact 0.1 ether; registry records COST+650k gwei on base | **FALSIFIED (selector-authenticity assumption)** — finding S4F3 |
| S4M3 | Same as S4M2 for the revoke selector | Mock mode 7: inner contract reverts `CallerNotPolicyPaymaster` | Settles base-only; **1 revoke event**; 0 cancel events; stream spent 0; accrued intact | **FALSIFIED (selector-authenticity assumption)** — finding S4F3 |
| S4M4 | D2-C's primary cancelled-read short-circuits the spend call, so a burning controller CANNOT drain a cancelled stream (F1 closed for cancel) | Mock mode 1 (burn) + `setCancelled(true)` after validation, before postOp | **Settles**; 1 cancel event; full cost recorded on base. The burn is never reached | **NOT FALSIFIED** — D2-C primary branch incidentally closes F1 for cancelled streams (positive, §4) |
| S4M5 | D2-R has NO state pre-read, so a burning controller CAN drain a revoked stream (asymmetry vs S4M4) | Mock mode 1 (burn) + `setSpender(pm, false)` after validation, before postOp | postOp reverts exactly `StreamDebitFailed`; nothing recorded; `settled` false. Drain reproduces | **CONFIRMED asymmetry** — finding S4F6 |
| S4M6 | A controller whose spend returns success WITHOUT debiting re-spends the same quota; the registry quota ledgers never see stream-leg spend, so nothing binds it except the deposit | Mock mode 8 (lie-success): 10 sequential ops, fresh hashes; then an 11th validation | All 10 settle; controller spent **0**; accrued intact **0.1 ether**; `registry.getUserSpent == 0`; `registry.getPolicySpent == 0`; funding-ledger `settledSpent` delta **6,109,490,000,000,000 wei** (~0.0061 ether); **11th validation still passes** | **FALSIFIED (stream-accounting enforcement)** — finding S4F2 |
| S4M7a | Reentrant `postOp` from inside the spend call is blocked | Mock mode 9, kind 1: reentrant `postOp` attempt, then honest debit | Attempt fails with `ReentrancyGuardReentrantCall()` (nonReentrant trips BEFORE the sender check); op settles; stream debited exactly once (`spent == COST + 650,000 gwei` = settledCost) | **NOT FALSIFIED** — guards hold (§4) |
| S4M7b | Reentrant `reservation.settle` from inside the spend call is blocked | Mock mode 9, kind 2, debit skipped (see §2.3): reentrant settle on own Pending reservation | Attempt fails with exactly `CallerNotPaymaster`; op settles; stream not debited (by design in this guard test) | **NOT FALSIFIED** — caller gate holds (§4) |
| S4M7c | Gas-capped reentrant `validatePaymasterUserOp` cannot succeed | Mock mode 9, kind 3, debit skipped: reentrant validate with 3,000-gas cap (minimal op — see §2.3) | Capped call fails; op settles | **NOT FALSIFIED** |
| S4M7d | `validatePaymasterUserOp` has NO `onlyEntryPoint` guard and runs full validation logic — an uncapped reentrant call eats the 48k spend stipend and drains | Mock mode 10: uncapped reentrant validate (minimal op), then honest debit | postOp reverts exactly `StreamDebitFailed`; nothing recorded; `settled` false; the griefing validate call itself did not succeed. Drain reproduces | **FALSIFIED (stipend-exhaustion class)** — new drain trigger, finding S4F5 |
| S4M8 | Branch attribution under triple state (cancelled + paused + revoked) must be exact: cancel dominates | Mock mode 0, all three flags set after validation | Exactly **1 cancel event**, 0 revoke, 0 pause; settles | **NOT FALSIFIED** — attribution exact (see also S4F8) |
| S4M9 | Fallback spend feeds defender spend-rate buckets and `evaluateAndTrip()` is permissionless, so fallback volume can halt ALL sponsorship | Mock mode 2 (always-cancelled), defender threshold set to 0.00001 ether/s over 60 s; 3 fallback ops, then permissionless `evaluateAndTrip()` | Spend rate after 3 ops **48,500,000,000,000 wei/s** (4.85e-5 ether/s) > threshold; `evaluateAndTrip()` returns true; breaker latched; fresh validation **reverts**. Control (no spend): no trip | **CONFIRMED** — finding S4F4 |

### 2.2 Bundle-level attacks (real etched EntryPoint v0.7.0)

| # | Hypothesis | Test | Result (measured) | Verdict |
|---|---|---|---|---|
| S4A1 | Mixed triggers in ONE bundle across two victims/units interact: cancel victim + revoke victim must each settle against their own policy's budget with exact event attribution and no cross-talk | Bundle [cancel sidB, revoke paymasterA, victimA, victimB] (two paymaster units sharing one stream controller) | Both succeed; **1 cancel + 1 revoke event**, 0 pause; **2 SpendSettled**; 0 PostOpRevertReason; victimA (revoke) charge **637,232 gwei**, victimB (cancel) **576,367 gwei**; both deposits delta exactly the victim charges; both `SHORT_obs` in band; both streams spent 0; B's spender untouched by A's revoke | **NOT FALSIFIED** — interaction clean (§4) |
| S4A2 | D2-C extends the pre-existing CH-27 shared-deployment residual to cancelled streams: the STORED paymaster can settle ANOTHER policy's cancelled-stream reservation | Shared reservation (stored paymaster = unit A); unit B own policy/stream; reserve under B, cancel B's stream, then `prank(paymasterA).settle(hashB)` | **Settle SUCCEEDS** via the stored leg; reservation Settled; hold released (reservedFor 0.004 → 0.002 ether); control (arbitrary caller) reverts exactly `CallerNotPaymaster`; second settle reverts (terminal status) | **CONFIRMED widening** — finding S4F7 (pre-existing residual, now proven for cancelled streams) |

### 2.3 Harness notes (methodology, read before re-running)

- **S4M1's gasleft gate is the model, not a cheat.** Mode 5 reverts `accruedQuota` only when `gasleft() < 20000` at entry: the postOp call arrives with a 6,000-gas stipend (~5.8k at entry), validation with 50,000 (~49.8k), direct calls with full gas. It models a controller whose accrued implementation is too expensive for the postOp stipend (or reverts there) — the exact failure the 6k stipend invites.
- **S4M7b/c use `skipDebit` by necessity, and the necessity is itself evidence.** The honest debit (~20k SSTORE) plus a non-trivial reentrant call exceeds the 48k spend stipend, so the guard tests run with the debit skipped (lie-success shape) to give the attempt the full stipend. The non-skipDebit form is S4M7d: the attempt plus the debit OOGs and the op drains. Both shapes are reported; neither hides the other.
- **S4M7c/d use a MINIMAL op for the reentrant validate call.** Encoding the real `PackedUserOperation` out of cold mock storage costs ~30k gas in SLOADs alone and would OOG the stipend before the call — the op content is irrelevant because the call dies on the gas cap (M7c) or on the validate logic (M7d) first. First measured as an OOG, then isolated with the minimal op.
- **S4M7a's debit assertion is `COST + 650,000 gwei`, not `COST`.** `streamPortion = min(settledCost, accrued)` and `settledCost = actualGasCost + postOpGasReserveCost` (650k gwei at 1 gwei). My first assertion (`spent == COST`) was wrong; the measured `spent == 970,000,000,000,000` wei (= 0.00097 ether) corrected it. The stream is debited exactly once, by the settled cost.

## 3. Findings (severity-graded)

### S4F1 — HIGH (residual, misbehaving controller): accrued-read failure drains — a second F1 trigger the designs never enumerate

- **Evidence:** S4M1. PostOp reverts exactly `StreamNotFound(streamId)`; `registry.getUserSpent == 0`; `settled` mark false. The charge lands unrecorded — the same drain signature as the stipend burn.
- **Mechanism:** `debitStream` (`GasPassPaymasterLib.sol`, combined tree): the `accruedQuota{gas: 6_000}` call is wrapped in `try/catch { revert StreamNotFound(streamId); }`. ANY failure — a revert, or OOG on the 6,000-gas stipend — reverts postOp. Unlike the cancelled read (caught → `cancelled = false`, recoverable via the secondary branch) and unlike the spend call (selector-exact fallback), the accrued read has NO fallback and NO recovery path.
- **Why it matters:** the 8.5.19 Q1 claim — "the only uncovered sub-case is the stipend burn" (D2-C §4/Q1, §3.3 coverage table) — is incomplete. The uncovered set is at least {spend stipend burn, accrued-read failure}. The accrued stipend is thin: honest cost 2,152 gas warm vs a 6,000 stipend (3,848 margin). Any controller change (or cold-slot state) that pushes the honest accrued cost past 6k converts every settle into a drain. Per-op drain = the full reverted-postOp charge (same order as S3F1's 141,060 gas lower bound; the accrued-failure postOp is cheaper than the burn path because it reverts before the spend call, but the charge is still entirely unrecorded).
- **Scope:** needs a misbehaving (or merely too-expensive) controller; the honest controller never hits it. Bounded per-op by the reverted-postOp charge; repeatable across rebaselines like every other drain (recorded spend is what bounds repetition, and here nothing is recorded).
- **Fix direction (follow-up, not ship blocker):** a state-exact post-failure re-check — on accrued failure, read `isStreamCancelled`/`authorizedSpenders` (cheap SLOADs, own stipends) and fall back to base when the state confirms a trigger — would NOT close this case by itself (the debit amount is unknown when accrued is unreadable), so the honest fix is a stipend-exhaustion guard: treat an accrued-call OOG/revert as "unknown accrued" and settle base-only with a dedicated event, bounded by the sponsor budget. That is a blanket-ish fallback on the accrued leg and needs its own narrowness review (it must not let a never-debitable stream grant infinite quota — the budget + the event + the per-op bound are the mitigations, as for F3). Recorded for the coordinator; NOT adopted or prototyped here.

### S4F2 — HIGH (residual, misbehaving controller): phantom stream spend — the same quota backs unlimited settlements, invisible to every quota/budget ledger

- **Evidence:** S4M6. 10 sequential lying settlements: controller `spent == 0`, `accruedQuota == 0.1 ether` intact, `registry.getUserSpent == 0`, `registry.getPolicySpent == 0`, funding-ledger `settledSpent` delta **6,109,490,000,000,000 wei** (~0.0061 ether, ~0.00061 ether per op reconstructed charge), and an **11th validation still passes**.
- **Mechanism (code-reading verified):** `settlePostOpLedgers` calls `recordSpend(policyId, user, basePortion)` — the registry quota ledgers (`_userSpent`, `_policySpent`, `_totalSpent`, tx counts, daily spend via `recordSpend`) see ONLY the base portion. The stream portion goes ONLY to `recordStreamDailySpend` (daily bucket only — "no quota counters, no tx counts, no policy/total spent"). `getRemainingBudget` = `sponsorBudget − _policySpent` (base-only); `getRemainingQuota` reflects the base per-user cap. The honest controller is therefore the ONLY enforcement of stream-leg spend (its own `spent`/`accruedQuota`). A controller whose `spendFromStream` returns success without debiting removes that enforcement, and no registry ledger notices: the same 0.1 ether of quota can back arbitrarily many settlements.
- **Bounds that DO apply:** the physical EntryPoint deposit (via the funding ledger `settledSpent` and the two-sided funding check — the 10 ops consumed ~0.0061 ether of the 10-ether rig deposit), the daily bucket IF `dailySpendLimit` is set (default policy: 0 = unlimited), and defender caps IF configured (rig: `globalSpendCap` 0, threshold 0 = unset). None of the intended quota controls (per-user cap 10 ether, sponsor budget 100 ether) binds.
- **Doc bug (same finding):** the `recordStreamDailySpend` comment claims "the base `recordSpend` for the same op already counted the tx exactly once and the stream portion in the quota ledgers." For a stream-leg settle (`basePortion == 0`) that sentence is false: the stream portion is counted NOWHERE in the quota ledgers (measured: `getUserSpent == 0` after 10 stream-leg settles). Recommend a comment fix at ship time.
- **Severity rationale:** HIGH rather than CRITICAL because it needs a lying controller (same trust class as S3F1/F3/F4) and is ultimately bounded by the deposit; but it is the strongest of the new findings because the "bound" is not a quota at all — it is the sponsor's whole deposit, shared across users, and the spend is invisible to the budget the sponsor sized.

### S4F3 — MEDIUM (trust assumption, misbehaving controller or compromised registry): nested selector spoof — the fallback trusts unauthenticated returndata

- **Evidence:** S4M2/S4M3. A nested callee's revert bytes fire the cancel / revoke fallback on a live, authorized stream with quota: 1 fallback event, stream untouched, full cost recorded on base.
- **Mechanism:** the catch matches `bytes4(reason)` — the first 4 bytes of whatever returndata the `spendFromStream` call produces, from ANY depth of its call subtree. The honest controller's `onlyPolicyPaymaster` modifier itself calls `registry.getPolicyPaymaster` inside the spend call; a compromised registry (or any nested callee the controller calls) can produce returndata starting with `0xa209a345`, `0x74ce0695`, or `0xe7d84919` and force the corresponding fallback. The narrowness proofs ("that selector at postOp ⟹ revoked/cancelled after validation") assume the selector is produced by the controller's own state logic; the code cannot distinguish that from a nested spoof.
- **Impact:** forced base-settlement of live streams (F3-class redirection), bounded by the sponsor budget, visible via fallback events. It does not create unrecorded loss and does not move value across policies. It DOES extend the trust assumption: not just "the controller reports truthfully" but "every contract in the spend call subtree reports truthfully, including the registry."
- **Scope note:** the registry is deployer-owned trusted infra, so this is a compromise-assumption finding, not an attacker-reachable one for an external adversary. It matters for the threat model write-up, not for a ship block.

### S4F4 — MEDIUM (availability, conditional on configuration): permissionless defender halt via fallback spend

- **Evidence:** S4M9. Threshold 0.00001 ether/s over 60 s; 3 always-cancelled fallback settlements → spend rate **48,500,000,000,000 wei/s**; `evaluateAndTrip()` (permissionless) returns true; breaker latched; fresh validation reverts. Control with no spend: no trip.
- **Mechanism:** `settlePostOpLedgers` reports the FULL `settledCost` to the defender (`recordSpend(policyId, user, settledCost)`) on every settle including fallbacks — by design, the fix's visibility. `SelfDefendingController.evaluateAndTrip()` is permissionless by design ("tripping is fail-closed and safe; only the reset is privileged"). With a threshold configured, anyone — including the attacker — can trip the breaker once fallback volume pushes the rate over it. The attacker (stream owner + bundler) can generate that volume with self-victim ops: cancel/revoke their own stream, submit their own op as the victim, collect the beneficiary payment, and the recorded spend raises the rate. The drain is closed (everything is recorded) but the availability attack replaces it: halt ALL sponsorship.
- **Conditions:** requires a spend-rate threshold to be configured. The rig default is 0 (disabled); the production value is unknown — untested assumption (§5.5). If production runs with threshold 0, this finding is dormant; if production configures a threshold (the defender's purpose), it is live. The defender's own docs note the rate is computed with rounding DOWN (trips marginally late, never early) — a small conservative margin, not a fix.
- **Severity rationale:** MEDIUM — availability, not funds loss; requires configuration + attacker effort; but the attacker profits from the beneficiary payment while causing the halt, so the economics favor attempting it.

### S4F5 — MEDIUM (residual, misbehaving controller): reentrant-validate gas grief — the 48k stipend dies to a legitimate view call

- **Evidence:** S4M7d. Uncapped reentrant `validatePaymasterUserOp` from inside the spend call → postOp reverts exactly `StreamDebitFailed`; nothing recorded; `settled` false. Drain reproduces.
- **Mechanism:** `validatePaymasterUserOp` has NO `onlyEntryPoint` guard (it is a `view` function) and runs the FULL validation logic (registry + defender reads, ~100k+ gas on the mock rig). Called with uncapped forwarded gas from inside the 48k spend stipend, it eats the stipend; the honest debit that follows then OOGs and the spend call fails with empty returndata. The 48k stipend can be exhausted by ANY expensive call the controller makes — including a legitimate-looking call into the paymaster itself — not only by a busy loop (S3M1's shape).
- **Related measurement (same test family):** the stipend is so tight that a controller cannot BOTH attempt reentrancy AND complete the honest debit — S4M7b/M7c in their original (non-skipDebit) form OOG'd the spend call. The stipend, not the guards, is the binding constraint on in-spend reentrancy. The guards themselves hold (S4M7a/b).
- **Scope:** needs a misbehaving controller; same F1 family, new trigger. The honest controller never calls back into the paymaster.

### S4F6 — LOW/MEDIUM (residual, design asymmetry): D2-C closes the burn for cancelled streams; D2-R does not for revoked streams

- **Evidence:** S4M4 (burn + cancelled → SETTLES, 1 cancel event, burn never reached) vs S4M5 (burn + revoked → DRAINS, `StreamDebitFailed`, nothing recorded).
- **Mechanism:** D2-C has a state pre-read (`isStreamCancelled`, 28k stipend) that fires BEFORE the spend call; D2-R has no `authorizedSpenders` pre-read — the revoke is only observable as the spend call's revert. A burning controller therefore defeats D2-R (the burn happens before any selector can surface) but not D2-C's primary branch.
- **Assessment:** the asymmetry is structural, not a bug: D2-R §9.3 explicitly rejected a state-exact post-debit re-check on gas grounds (it would add a postOp external call on the failure path against the thinnest margin in the system — C1-revoke opReverted headroom 25,601 gas on the D2-R-only tree / 30,409 combined). The rejection stands on those grounds; the residual is that the revoke half's F1 exposure is strictly larger than the cancel half's. The owner acceptance for D2-R should name this explicitly (revoke + burn still drains) rather than inheriting D2-C's "primary branch closes the burn" intuition.

### S4F7 — LOW (pre-existing residual, widened by D2-C, now executed): cross-policy settle via the stored paymaster on cancelled streams

- **Evidence:** S4A2. The stored paymaster (unit A) settles unit B's cancelled-stream reservation: SUCCEEDS; reservation Settled; hold released. Arbitrary caller still reverts `CallerNotPaymaster`; second settle reverts (terminal status).
- **Mechanism:** `SponsorshipReservation.settle`'s caller gate accepts the policy paymaster (registry leg) OR the stored paymaster (deploy-time leg). In a shared-reservation deployment the stored leg settles ANY policy's reservation (CH-27 residual, by design — the two-leg gate must accept settles from every unit sharing the ledger). Pre-D2-C, a cancelled-stream reservation could NOT be settled this way (the removed check reverted `ReservationStreamCancelled`); post-D2-C it can. This is the widening S3 noted as S3F5, now with execution evidence.
- **Impact:** limited. The stored paymaster can prematurely settle (free the hold, record an arbitrary `settledAmount`) another policy's reservation; the legitimate postOp reconcile then fails best-effort (`ReservationSettleFailed` event) — the op's money accounting is unaffected (it lives in the ledgers, not the reservation). No funds move; no quota is created (hold accounting is symmetric). Mitigation remains the per-policy deployment procedure (each unit deploys its OWN reservation, whose stored paymaster IS its unit — then the stored leg adds nothing).

### S4F8 — LOW (detection): event attribution loss on combined triggers

- **Evidence:** S4M8, S3A1/S3A2 (reconfirmed here). A revoke+cancel (or triple-trigger) episode emits ONLY `StreamCancelledFallbackToBase`; the revoke is invisible in the event log (0 revoke events, 0 pause events). The cancelled-read short-circuit means the revoke branch is never reached.
- **Impact:** detection only. A monitor that infers "no revoke happened" from "no revoke event" will miss combined episodes. The detector must treat a cancel event as "cancel, revoke status unknown" and correlate with `SpenderUpdated` / `isStreamCancelled` reads for the full picture. The same caveat applies to the silent zero-accrued path (S3F2), which persists unchanged.

### S4F9 — INFO (positive): reentrancy guards hold; no state corruption from in-spend reentrancy

- **Evidence:** S4M7a (reentrant `postOp` trips `ReentrancyGuardReentrantCall()` — the `nonReentrant` guard fires BEFORE the sender check, so postOp is doubly guarded), S4M7b (reentrant `settle` fails exactly `CallerNotPaymaster` after passing the status gate). In both, the op settles normally and the stream is debited exactly once (settledCost). No reentrant call from inside the 48k spend stipend can succeed against the guards; the only successful "reentrancy" is gas grief (S4F5), which destroys the op rather than corrupting state.

### S4F10 — INFO (positive): mixed-trigger same-bundle interaction is clean

- **Evidence:** S4A1. Cancel victim (576,367 gwei) + revoke victim (637,232 gwei) in one bundle: both settle, exact event attribution (1 cancel + 1 revoke), 2 `SpendSettled`, both deposits delta exactly the victim charges, both `SHORT_obs` in band, no cross-policy bleed (B's spender untouched by A's revoke; each charge lands on its own policy's budget).

## 4. What was NOT falsified (with the evidence)

| Claim | Evidence |
|---|---|
| R6 (revoke+cancel) closes on the combined tree | S3A1/S3A5 re-run here (43/47 S3 harness, all 26 S3 tests pass); S4A1 (mixed bundle); S4M8 (triple state). D2-C alone also closes it (primary branch fires first) |
| Pause+revoke closes via D2-R; pause+cancel and triple close via D2-C primary | S3A2 re-run; S4M8 |
| No cross-policy value movement on the honest controller | S3A7 re-run; S4A1 (each victim against its own policy's budget) |
| Reservation settle safety (caller gate, reserve-against-cancelled check, double-settle terminal) | S3A9a/b/c re-run; S4M7b (caller gate under reentrancy); S4A2 control leg |
| Withdrawal gating after fallback settle | S3A10 re-run (passes) |
| Replay idempotency (fallback settle, then retry is a no-op) | S3A11/A12 re-run (pass) |
| No new privileged function / role / state variable in either design | Code-reading verified on the combined diff: production changes are the lib's `debitStream` branches (+2 events, +2 selector constants) and the reservation `settle` check removal. No new `function`, no new role, no new state variable |
| F-S1-1 conditions (a) intact | Same diff review: no adopt-surplus/unbrick function; `_checkFundingLedger`, `rebaselineDeposit`, withdrawal paths untouched; R-23 not classified fixed/discharged here; no switch to option (b). The detector + redeploy runbook conditions are ship-time obligations, not code properties |
| Fallback cannot fire for a never-authorized stream (Defect-1 part (1) kept) | Validation unchanged in both designs (no validation code in either diff); `test_adv_stream_unwiredRepeatedOpsNeverSpend` passes in the full suite (931-pass run) |
| Combined gas/size | Reconfirmed via S3's numbers on this copy (full suite + S3 harness re-run green); paymaster 24,562 B / 14 B margin per S3 §3 (not re-measured by me — inherited, not claimed as fresh) |

## 5. Untested assumptions in the 8.5.19 proofs

Things the designs assume but never test. Each is a limit on the "proven safe" verdict, not a finding by itself.

1. **The honest controller (the load-bearing assumption).** Every Q1/Q2-style guarantee is stated "for the honest controller." My findings show the misbehaving-controller residual class is larger than the proofs state: {spend stipend burn (S3F1), accrued-read failure (S4F1), reentrant-validate grief (S4F5), lie-success phantom spend (S4F2), nested selector spoof (S4F3)}. The proofs enumerate one member of the class and treat the class as closed; it is not. The ship decision should name the class, not the member.
2. **Selector authenticity.** The narrowness proofs ("selector at postOp ⟹ state change after validation") assume the selector is produced by the controller's own logic. The code matches unauthenticated returndata from the whole spend call subtree (S4M2/S4M3), including the registry call inside `onlyPolicyPaymaster`. No proof addresses a nested producer.
3. **Registry honesty.** Closely related: the registry is trusted infra, but it sits INSIDE the spend call's revert-data path. A compromised registry can spoof any fallback branch (S4F3). The designs' trust model names the controller, not the registry.
4. **Stipend adequacy for the honest controller, under cold slots.** Honest costs are quoted warm (accrued 2,152 / stipend 6,000; spend 45,608 / stipend 48,000; cancelled-read 26,095 / stipend 28,000). Margins are 3,848 / 2,392 / 1,905 gas. The warm case holds because validation touches the same slots in the same tx — but no test pins the honest costs against the stipends, and any honest-controller change that grows these costs converts settles into drains (S4M1 is the proof of concept for the accrued leg).
5. **Defender threshold configuration.** S4F4 needs a configured spend-rate threshold; the rig default is 0 (disabled) and the production value is unknown. Whether the permissionless-halt surface is live in production is untested.
6. **Daily-spend limit configuration.** The phantom-spend bound (S4F2) depends on `dailySpendLimit` being set; the default policy has 0 (unlimited). Whether production policies set it — and whether the daily bucket is the intended backstop for stream-leg spend — is untested.
7. **C1 triple-trigger worst case (CH-48 rig).** Not measured: S3 measured revoke+pause (619,603 combined) and I measured branch attribution at mock level (S4M8); the triple-trigger C1 should equal C1-cancel (599,990) by branch order (the cancelled read short-circuits everything), but that is a prediction, not a measurement. Cheap to close at ship time.
8. **B2-9r does not extend to the D2 trees.** Agreed with S3 §7g. The new transitions (primary cancel branch, secondary cancel branch, revoke branch, settle-no-longer-reverts, shared catch restructure) are enumerated in S3 §7g and were NOT re-enumerated here (a closer's job). No ship claim should cite B2-9r PROVEN for the D2 trees.
9. **Deposit as the ultimate bound.** Under a lying controller the only hard bound is the physical EntryPoint deposit (plus defender caps if configured). No test in any phase measures deposit-exhaustion behavior — what validation does when `settledSpent` approaches the deposit, and whether the funding-ledger two-sided check fails closed there. The bound is asserted, not measured.
10. **Single-policy scope of the fallback proofs.** Cross-policy contamination was tested only for the honest controller (S3A7, S4A1). The reservation layer's isolation rests on the per-policy deployment procedure, and S4F7 shows the stored-paymaster leg is the exception — a procedural mitigation for a code-level residual.
11. **Gas-forwarding / 63-64-rule behavior inside the stipended calls.** The mock work exposed a second-order gas effect: encoding a stored `PackedUserOperation` out of cold storage costs ~30k gas (S4M7c diagnosis) — enough to OOG a stipended call by itself. The designs assume stipended calls fit with margin; no test measures the mock/honest controller's stipended calls under adversarial cold-slot conditions.

## 6. Interaction / combined-behavior findings (summary)

- **Mixed triggers, same bundle:** clean (S4A1). Each victim settles via its own branch against its own policy's budget; no cross-talk, exact event attribution.
- **Ordering:** the cancelled-read dominates everything (S4M8, S3A1/A2). Cancel+revoke, cancel+pause, and triple all resolve through the primary cancel branch. The revoke is then invisible in events (S4F8).
- **Repeated episodes:** S3A6's 10-episode mixed loop re-run here (passes); S4M6's 10-episode lying loop and S4M9's 3-episode fallback loop show the two failure directions of repetition — invisible quota reuse (S4F2) and defender-halt accumulation (S4F4).
- **The D2-C/D2-R asymmetry is the sharpest interaction fact:** the primary branch makes D2-C robust to a burning controller on cancelled streams (S4M4) while D2-R has no equivalent protection on revoked streams (S4M5). Any "the fallback closes F1" reading must be qualified per-half.
- **The stipend is the real reentrancy bound, not the guards:** a controller cannot both attempt reentrancy and complete the honest debit inside 48k (S4M7b/c original form OOG'd). The guards (S4M7a/b) matter only for a controller that skips the debit — i.e. the lie-success shape, where the reentrant attempt gets the full stipend and still fails on the guard.

## 7. Verdict and ship-gate additions

### Verdicts (agreeing with S1/S2/S3, with the qualification in §0)

- **D2-C: SAFE TO IMPLEMENT, conditional on the owner overturning R-1 (including the reservation `settle` defence-in-depth).** Not falsified on the honest controller. New residuals S4F1 (accrued leg), S4F2 (phantom spend, cancel leg via lie-success), S4F4 (defender halt) apply to it and must be accepted or scoped.
- **D2-R: SAFE AS A MECHANISM; ship gated on the owner overturning Defect-1 part (2) + C1-revoke (measured PASS by S3) + B2-9r re-enumeration.** Not falsified on the honest controller. New residuals S4F1, S4F2, S4F5 (reentrant-validate grief), S4F6 (burn asymmetry) apply to it and must be accepted or scoped.
- **Combined: R-23's three trigger classes (cancel, pause, revoke) close on the honest controller.** "R-23 CLOSES" should be recorded as conditional on the honest-controller assumption PLUS explicit acceptance of S3F1–S3F3 and S4F1–S4F6. Without that acceptance the closure claim overstates what was proven.

### Additions to the ship checklist (for the coordinator)

1. **Owner acceptance must name the expanded residual set:** S3F1 (stipend burn, now understood to include the accrued-read variant S4F1 and the reentrant-validate variant S4F5), S4F2 (phantom stream spend — deposit-bounded, invisible to quota/budget ledgers), S4F3 (nested selector spoof — trust extends to the spend call subtree incl. registry), S4F4 (permissionless defender halt — conditional on a configured threshold), S4F6 (revoke+burn still drains).
2. **Fix the `recordStreamDailySpend` comment** (it claims the stream portion is counted "in the quota ledgers" — disproven by S4M6) and the stale `settle` comment (S3F4) at ship time.
3. **Detector requirements (extend C4):** key on all three fallback events; treat a cancel event as "cancel, revoke status unknown" (S4F8); add a `SpendSettled`-with-`streamPortion == 0` watch for the silent paths (S3F2); add a spend-rate / `evaluateAndTrip` watch if a defender threshold is configured (S4F4); key on `StreamDebitFailed`/`StreamNotFound` postOp reverts as drain signals (S4F1/S4F5).
4. **Configuration decisions to record before deployment:** defender spend-rate threshold value (0 = S4F4 dormant; any nonzero value = live — record the choice explicitly); `dailySpendLimit` per policy (0 = S4F2's daily bound absent — record the choice explicitly).
5. **Measure C1 triple-trigger on the CH-48 rig** (prediction: ≈ C1-cancel 599,990 gas; §5.7) and **pin the honest stipended-call costs against their stipends** (accrued 6k, spend 48k, cancelled-read 28k) under cold-slot conditions (§5.4).
6. **Follow-up (not a ship blocker): revisit the rejected state-exact post-debit re-check** (D2-R §9.3) as the candidate fix for the spend-side stipend-exhaustion drains (S3F1/S4F5), with its gas cost measured against the 25.6k/30.4k C1-revoke headroom. A stipend-exhaustion guard for the accrued leg (S4F1) needs separate design (the debit amount is unknown when accrued is unreadable).
7. **B2-9r re-enumeration over the D2 trees** remains required (S3 §7g scope list) — unchanged by this review.

### What would change this verdict

- A **falsification on the honest controller** (a trigger-class drain, a cross-policy value move, a reservation-accounting break, or a withdrawal bypass with no misbehaving controller involved) would flip D2-C/D2-R to FAIL. None was found.
- A **production defender threshold of 0 AND a `dailySpendLimit` set on every policy** would retire S4F4 and bound S4F2's daily leg — downgrading both, not closing them (the deposit bound and the accrued/reentrant triggers would remain).

---

*Sergeant 4, Phase 8.5.20. Independent adversarial review only — no production contracts, SDK, scripts, or existing reports were modified in the main tree; all attack work is in the worktree `~/workspace/8520-s4/` (plain copy of `~/workspace/8519-combined/`, `.git` removed) and its test file `tests/regression/Phase8520S4Adversarial.t.sol`. No commit made (coordinator commits all deliverables at the end).*
