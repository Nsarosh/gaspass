# Quota Proof Report — GasPass Phase 8.5.78, Feature 5 (Sergeant S3)

**Worktree:** `~/workspace/8578-feature-expansion/worktree` (branch
`phase-8578-feature-expansion`, base HEAD `91998ce`)
**Suite:** `tests/quota-proof/` — `QuotaProofHarness.t.sol`,
`QuotaProofScenarios.t.sol`, `QuotaProofAdversarial.t.sol`,
`QuotaProofGas.t.sol`; Anvil simulation `scripts/QuotaProofSim.s.sol`
+ `scripts/run_quota_proof_anvil.sh`
**Evidence:** `s3/logs/quota_proof_rerun.log` (forge, 51 pass / 1 fail /
0 skip, 52 total), `s3/logs/anvil_sim.log`,
`s3/evidence/anvil/` (addresses, receipts, revert logs),
`s3/logs/qp03_diagnose.log` (trace of the QP03 live-feed defect),
`s3/logs/s1_integration_check.log` (S1's own test failing identically)
**Date measured:** 2026-12-10/11. Forge 1.10.1, solc 0.8.24, Anvil local only.
No live transaction, no deployment, no wallet use, no submission.

## Verdict summary (16 scenarios)

| # | Scenario | Forge | Anvil (real tx) | Verdict |
|---|----------|-------|-----------------|---------|
| 1 | Normal sponsorship succeeds | PASS | PASS (tx `0x0f33f3…`) | PASS |
| 2 | User quota exceeded | PASS | PASS (revert `InsufficientQuotaForReservation`) | PASS |
| 3 | Application quota exceeded | PARTIAL | n/a (engine-level only) | **PARTIAL — engine logic PASS, live settlement feed FAIL** |
| 4 | Global budget exhausted | PASS | PASS (revert `InsufficientBudgetForReservation`, both users) | PASS |
| 5 | Duplicate reservation | PASS | PASS (revert `ReservationAlreadyExists`) | PASS |
| 6 | Concurrent reservation race | PASS | PASS (revert `ReservationAlreadyExists`) | PASS |
| 7 | Replayed authorization | PASS | n/a (EIP-712, forge only) | PASS |
| 8 | Expired authorization | PASS | n/a (EIP-712, forge only) | PASS |
| 9 | Unauthorized contract | PASS | n/a (forge only) | PASS |
| 10 | Unauthorized function selector | PASS | n/a (forge only) | PASS |
| 11 | Cancellation and re-reservation | PASS | PASS (release tx + re-reserve) | PASS |
| 12 | Revocation during authorization lifecycle | PASS | n/a (EIP-712, forge only) | PASS |
| 13 | Policy isolation | PASS | n/a (forge only) | PASS |
| 14 | Monitor downtime | PASS | PASS (stranger sweep tx `0xb9a1ec…`) | PASS |
| 15 | PostOp failure and recovery | PASS | n/a (forge only) | PASS |
| 16 | Maximum budget boundary | PASS | PASS (boundary+1 reverts `InsufficientQuotaForReservation(1, 0)`) | PASS |

**15 of 16 scenarios PASS. Scenario 3 is PARTIAL:** the QuotaEngine's
app-budget enforcement logic is proven correct at the engine layer
(`check` → `(false, APP_BUDGET)`, `reserve` → `QuotaExceeded`, exact
`remaining()` arithmetic, app isolation), but the **live settlement feed
is dead**: after a real sponsored op settles, `engine.appSpent` stays 0
because the defender's `recordSpend` forward runs out of gas inside the
postOp stipends (trace: only **735 gas** reaches `QuotaEngine.consume`,
which reverts `OutOfGas`; the defender catches it as
`DefenderReportFailed(..., "recordSpend")`). The registry's own spend
still records correctly (I1 unaffected). S1's own
`test_sponsorBudget_enforcedEndToEnd` fails identically on this tree
(`engine consumed the settled cost: 0 != 970000000000000`), and S1 was
actively bisecting the stipend problem at 23:40 UTC (probe log
`s1/test_probe.log`: realistic first-write `consume` costs 88,010 gas vs
the 25,000 stipend; even an empty-body consume costs 23,852). The
defect is in S1's Feature 1 integration, not in the quota-proof suite:
raising the lib's 60k postOp defender stipend to 350k was tried and
reverted because it breaks the CH-48 burning-defender bound (measured
postOp 730,821 > 650,000). Until the feed is fixed, **no engine-level
budget (app, sponsor, window, target/selector) binds end to end** —
`check()` sees stale (zero) spend. See §3 and the S3 report for the full
root-cause analysis.

Constants used throughout: worst-case op cost `QP_WORST = 1,170,000 gwei`
(0.00117 ether); settled per op `QP_SETTLED = 0.00097 ether` (0.00032
actual + 0.00065 postOp reserve); tight cap 0.0015 ether.

## Anvil deployment (all scenarios share it)

Anvil chain id 31337, local only. Broadcaster/owner/sponsor = Anvil
account #0 `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`. Stranger (sweeper)
= account #1 `0x70997970C51812dc3A010C7d01b50e0d17dc79C8`.
`scripts/QuotaProofSim.s.sol` deploys: MockEntryPoint
`0x82e01223d51Eb87e16A03E24687EDF0F294da6f1`, GasPassRegistry
`0x2bdCC0de6bE1f7D2ee689a0342D76F52E8EFABa3`, SponsorshipReservation
`0xA4899D35897033b927acFCf422bc745916139776`, plus one defender +
paymaster per policy (registry F-U7-3: one policy per paymaster).
Policies: tight `0x0d1e46ca…`, default `0x9b102a7e…`, budget
`0x8ed8f790…`, mandatory `0x9bdca97a…`, boundary `0x4c186afb…`, sweep
`0x0f280cff…` (full values in `s3/evidence/anvil/addresses.txt`).
Users: `user 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC`,
`user2 0x90F79bf6EB2c4f870365E785982E1f101E93b906`.

Three setup bugs were found and fixed while building the runner (all in
my own scripts, no production code): (1) Anvil account #0's key as
remembered had a one-digit typo (`…bf4f3ff80` vs the true `…bf4f2ff80`,
proven by `cast wallet private-key --mnemonic "test … junk"`); the wrong
key derives `0x7f225583…`, which is not the owner, so every owner-only
setup call reverted `OwnableUnauthorizedAccount`. (2) The runner's
`WORKTREE` computation used `../..` instead of `..`, pointing at the
phase dir instead of the worktree. (3) The registry enforces one policy
per paymaster (`PaymasterAlreadyBound`), so the deploy script now mints
one defender + paymaster per policy, mirroring the harness's
fresh-unit pattern.

## Per-scenario evidence

### 1 — Normal sponsorship succeeds — PASS

- **Setup:** default policy; reserve `QP_WORST`, `markValidated`,
  validate, postOp (`QP_COST`).
- **Forge:** `test_QP01_normalSponsorshipSucceeds`. Events asserted:
  `ReservationCreated` + `ReservationValidated` + `SpendSettled(policy,
  user, h1, opSucceeded, 0.00032, 0, 0.00097, 0.00065)` +
  `ReservationSettled`. After: `userSpent == policySpent == 0.00097`,
  `reservedFor == 0`, live count 0, status Settled, `settledAmount ==
  0.00097`, `releasedAmount == 0.0002`, `shortfall == 0`.
  Gas: reserve 348,571; postOp 532,410.
- **Anvil:** reserve tx
  `0x0f33f34805c08a7f1b3f8feb7921e6fe1732e499df80f54517c08672f1403e07`,
  status `0x1`, gasUsed 344,514, block 20. Receipt
  `s3/evidence/anvil/receipt_qp01.json` (1 log: `ReservationCreated`).
  Before: `reservedFor 0, liveCount 0, remainingQuota 1e19`;
  after: `reservedFor 1.17e15, liveCount 1`, quota/budget views unchanged
  (spend-based views do not move on reserve — correct).

### 2 — User quota exceeded — PASS

- **Setup:** `perUserCap 0.0015 ether` (one worst case fits, two do not).
- **Forge:** 2nd reserve reverts
  `InsufficientQuotaForReservation(0.00117, 0.00033)`; after the 1st op
  settles, validation reverts `InsufficientQuota(0.00117, 0.00053)`.
  `remainingQuota` arithmetic exact.
- **Anvil:** 1st reserve tx
  `0xfd0878c6bb4f712778503527532299fd76020a55381c97441d5f10cdf0347e3b`;
  2nd reserve reverts
  `InsufficientQuotaForReservation(1170000000000000, 330000000000000)`
  (`s3/evidence/anvil/revert_QP02_second_reserve_over_quota.log`).

### 3 — Application quota exceeded — PARTIAL (engine PASS, live feed FAIL)

- **Setup:** policy registered in `QuotaEngine` under app
  `keccak256("quota-proof-app")`, app budget 0.0014 ether, defender
  wired, defender set as engine consumer.
- **Forge, Part A (engine level) — PASS:** `check()` before =
  `(true, OK)`; direct `engine.consume(policyId, user, 0.00097)` →
  `appSpent == 0.00097`; `check(QP_WORST) = (false, APP_BUDGET)`;
  `remaining().appRemaining == 0.00043 ether` (exact); `engine.reserve`
  over the budget reverts `QuotaExceeded(APP_BUDGET)`; spend under app A
  leaves app B's `appSpent == 0` (isolation).
- **Forge, Part B (live path) — FAIL (the finding):** after a real
  sponsored op settles (`registry.getUserSpent == 0.00097`),
  `engine.appSpent == 0`, not 0.00097. Trace
  (`s3/logs/qp03_diagnose.log`): the paymaster calls the defender's
  `recordSpend` with the lib's 60,000-gas stipend; the defender spends
  ~59,265 gas on its own bookkeeping, then forwards `consume` with
  **735 gas**, which reverts `OutOfGas`; the defender catches it and
  emits `DefenderReportFailed(policyId, user, "recordSpend")`.
  The registry spend still records (191,405 gas). Consequence: `check()`
  sees spent = 0, so the app budget cannot bind end to end — a second
  op validates when it should be denied. The same failure hits the
  sponsor budget, windows, and target/selector ledgers (all fed by the
  same forward). S1's own `test_sponsorBudget_enforcedEndToEnd` fails
  identically on this tree (`s3/logs/s1_integration_check.log`).
  S1's probe numbers: realistic first-write `consume` 88,010 gas,
  steady-state full `consume` 64,514, no-autoRelease steady 34,513,
  empty-body consume 23,852 — all against a 25,000 stipend, and all
  behind a 60,000 lib stipend the defender mostly consumes itself.
  S1's spec §9 describes raised stipends (150k/300k/250k/350k), but the
  code as it stands keeps the 8.5.76 values (60k/25k/100k/60k) because
  the raise breaks the CH-48 burning-defender bound (postOp 730,821 >
  650,000). This is an open S1 design problem, not a test artifact.
- **Anvil:** not run (engine-level only; the Anvil runner exercises the
  reserve-level scenarios).

### 4 — Global budget exhausted — PASS

- **Setup:** `sponsorBudget 0.0015 ether` shared across all users.
- **Forge:** 2nd reserve reverts
  `InsufficientBudgetForReservation`; cross-user: user2's reserve also
  blocked once user1 commits the budget.
- **Anvil:** 1st reserve tx
  `0x2f7c9c80525d6905359427ec667691bb2fc68931f90f5cce400c60c675489846`;
  2nd (same user) and 3rd (user2) both revert
  `InsufficientBudgetForReservation(1170000000000000, 330000000000000)`
  (revert logs `revert_QP04_second_reserve_over_budget_(same_user).log`,
  `revert_QP04_second_reserve_over_budget_(user2,_cross-user).log`).

### 5 — Duplicate reservation — PASS

- **Forge + Anvil:** 1st reserve tx
  `0xb84daf097948c1f0aef74824c872c22fd6c8cf3804f8559e6453e37e3477cc0b`;
  duplicate reserve of the same hash reverts
  `ReservationAlreadyExists(0x772d0b3e4848b867c32606e8fd0c32ea7221bc4afb726d9adb6910430fa9a4b3)`.

### 6 — Concurrent reservation race — PASS

- **Forge:** tight cap 0.0015 ether; two distinct hashes racing the
  same quota — the second reverts; the worst-case overshoot is bounded
  by one `maxSpendPerTx` (existing `ReservationRace.t.sol` pin).
- **Anvil:** 1st reserve tx
  `0x89d5a9cbc849012260cb40cfa64ac43c85e6517e0b3c339c1a46709c68ad5f3b`;
  same-hash race reverts
  `ReservationAlreadyExists(0x82a149d72c254ffab89779a47698abbd62f5f3ce18fac2a79da1abdead729427)`.

### 7 — Replayed authorization — PASS

- **Setup:** EIP-712 grant (domain `"GasPass Scoped Authorization"`,
  v1), sponsor key `0x4242`, grant-only policy (no registry
  authorization), `ScopedAuthorization` wired into the registry.
- **Forge:** register once (nonce 1) → granted. Identical
  re-registration reverts `NonceAlreadyUsed(sponsor, 1)`. Same nonce
  with a different payload (fresh signature, different expiry) reverts
  `NonceAlreadyUsed`. Forged signature (attacker key, fresh nonce 2)
  reverts `InvalidSignature(attacker, sponsor)`. Stored grant remains
  nonce 1; authorization unaffected by the attempts.

### 8 — Expired authorization — PASS

- **Forge:** registering an already-expired grant reverts
  `ExpiredGrant(expiry)`. A live grant expiring in 100 s clamps
  `validUntil` to exactly that expiry (asserted on the validation
  return). After the expiry passes, the stored grant still reports
  granted (stored-state views do no wall-clock comparison — S1 spec
  §7), but `validUntil` stays clamped in the past, so the op can never
  be included (EntryPoint AA32). Probe QP08b: an expired *reservation*
  blocks mandatory validation (`ReservationRequired`) until swept, then
  re-reservation works (fail-closed expiry analogue).

### 9 — Unauthorized contract — PASS

- **Forge:** op targeting `target2` (not in `allowedTargets`) reverts
  `TargetNotAllowed(target2)`.
- **Probe QP09b (EIP-712 layer):** a grant naming `target2` cannot be
  registered at all — reverts
  `ScopeOutsidePolicy(target2, foo.selector)`. A grant can only narrow
  a policy, never widen it.

### 10 — Unauthorized function selector — PASS

- **Forge:** op calling `target.payMe()` (selector not in
  `allowedSelectors`) reverts `SelectorNotAllowed(payMe.selector)`.
- **Probe QP10b (EIP-712 layer):** a grant naming `payMe.selector`
  cannot be registered — reverts
  `ScopeOutsidePolicy(target, payMe.selector)`.

### 11 — Cancellation and re-reservation — PASS

- **Forge:** `release()` frees the hold (status Released,
  `reservedFor == 0`, live count 0); a NEW hash re-reserves; the SAME
  hash can never re-reserve (terminal state, `ReservationAlreadyExists`).
- **Anvil:** reserve tx
  `0x692a1ec94c89996f8c7f66d66545a508c5f284430b96f03e0fd6c3e3faeb56a2`;
  release tx
  `0xe1c727ca003434ab0888c4b774e4d03170dcb32b26c33d7d5ec3e6ad69efe9c1`,
  status `0x1`, gasUsed 75,544; same-hash re-reserve reverts
  `ReservationAlreadyExists(0x5f976023…)`; new-hash re-reserve tx
  `0x6588cbc4b297f3022f84430aacef3314694feec905f3d53efac1d9d9ed82d1f0`.

### 12 — Revocation during authorization lifecycle — PASS

- **Forge (grant-only user):** grant registered → `isAuthorized` true
  → op validates and settles (`userSpent == 0.00097`). Sponsor revokes
  → `isAuthorizedScoped` false, `registry.isAuthorized` false →
  validation reverts `UserNotAuthorized(policyId, user)`; settled spend
  stays recorded. Re-registering the revoked grant reverts
  `NonceAlreadyUsed` (revocation does not free the nonce). A FRESH
  grant (nonce 2) restores access; a second op settles
  (`userSpent == 2 × 0.00097`). `registry.pausePolicy` kills the grant
  path: validation reverts `PolicyNotActive`.
- **Probes:** QP12a policy revoke mid-lifecycle — reserve reverts
  `PolicyNotActive`, validation reverts `PolicyNotActive`, settled
  spend stays recorded. QP12b reserver revoke — revoked reserver
  reverts `CallerNotReserver`; the user can still self-reserve.

### 13 — Policy isolation — PASS

- **Forge:** two policies on fresh per-policy units (A for user, B for
  user2). Spend/reservations on A never move B's quota, budget,
  aggregates, or `userSpent`; B's paymaster cannot settle A's
  reservation; a user unauthorized under B cannot validate there.
  App-level isolation also proven in QP03 (app B `appSpent == 0`).

### 14 — Monitor downtime — PASS

- **Forge:** expired hold still counted (fail-closed) and blocks
  mandatory validation until swept; the hour-epoch lag is pinned
  (QP14b): the view still reads valid while the stored epoch lags;
  admission stays closed by the `validUntil` clamp to the past expiry;
  `rolloverHour()` closes the view.
- **Anvil (no monitor runs at all):** reserve tx
  `0x036c4bc0f977a271e91a49a54b868b01f198559638ca902eb5112591aaa092ea`
  on the dedicated sweep policy; `+601 s` past the 600 s expiry,
  `reservedFor` still `1.17e15` (expired, unswept, fail-closed);
  stranger (account #1, never the reserver) runs the permissionless
  sweep tx
  `0xb9a1ec4090569fbf1755186b30d1b0e286cd848e7ea3f6b4caf368a9cc136fa2`,
  status `0x1`, gasUsed 61,101; `reservedFor` after sweep `0`.
  (First attempt failed honestly: the QP14 reserve initially targeted
  the tight policy, which QP06 had already committed — the reserve
  reverted and the sweep correctly reverted
  `InvalidReservationStatus(hash, 0)` for a nonexistent reservation.
  The runner now uses a dedicated sweep policy and fails loudly if a
  setup reserve reverts.)

### 15 — PostOp failure and recovery — PASS

- **Forge:** paymaster built on a registry whose `recordSpend` reverts
  (`MockForwardingRevertingRegistry`). postOp does NOT revert;
  `SpendRecordFailed` fires (loud failure, money path preserved);
  spend stays unrecorded in the registry; the reservation settle leg is
  **independent** of the registry record and still completes (status
  Settled, `settledAmount == 0.00097`, hold freed) — only the registry
  accounting is lost, visible solely via the event (monitor
  reconciliation duty). **New measured finding:** the paymaster's own
  `settled` idempotency mark is NOT set on this path (it is tied to the
  successful-record branch), so a postOp retry re-enters instead of
  short-circuiting — but the retry moves the funding ledger by exactly
  0 (`settledSpent` delta 0, measured), so no double-count is possible.
  Recovery = event-based reconciliation; `release()` on the settled
  reservation reverts `InvalidReservationStatus`.
- **Probe QP15b:** an op marked failed but actually included still
  records spend in full; only the secondary settle fails, loudly.

### 16 — Maximum budget boundary — PASS

- **Forge:** three boundary policies (`sponsorBudget == QP_WORST`,
  `perUserCap == QP_WORST`, `maxSpendPerTx == QP_WORST`). Reserve of
  exactly the boundary succeeds on each; reserve of boundary+1 wei
  reverts with free == 0 on the binding leg:
  `InsufficientBudgetForReservation(1, 0)`,
  `InsufficientQuotaForReservation(1, 0)`,
  `ReservationExceedsMaxSpend`. Gas at exact boundary: 350,568.
- **Anvil:** boundary reserve tx
  `0x7885f383fdfe1c61e8093fb1a76da136f4b5ff5515fdac8e26c9c6ce8a407ed6`;
  boundary+1 wei reverts `InsufficientQuotaForReservation(1, 0)` —
  the quota leg fires first (reserve checks quota before budget).

## What was NOT run

- Nothing in the 16 scenarios is NOT RUN anymore: the four stubs that
  were skipped in the first baseline (QP03/07/08/12) now execute against
  S1's landed contracts. QP03 is PARTIAL (see above), not NOT RUN.
- The **full battery** (whole-suite Foundry run, fuzz, invariant, SDK
  vitest, gas report, deployment config verification) has NOT been run
  by S3 yet: it waits for the coordinator's signal after S1/S2 report
  implementation done. S1 was still actively bisecting the stipend
  issue at 23:40 UTC and S2's report landed 23:06 UTC; running the
  final battery against a moving tree would measure the wrong thing.
  S1's own full run (23:36 UTC) reported 1,363 pass / 66 fail — S3 has
  NOT independently verified that number.

## Files

- Suite: `tests/quota-proof/QuotaProofHarness.t.sol`,
  `tests/quota-proof/QuotaProofScenarios.t.sol` (26 tests),
  `tests/quota-proof/QuotaProofAdversarial.t.sol` (13),
  `tests/quota-proof/QuotaProofGas.t.sol` (13)
- Anvil: `scripts/QuotaProofSim.s.sol`,
  `scripts/run_quota_proof_anvil.sh`
- Logs: `s3/logs/quota_proof_rerun.log`,
  `s3/logs/anvil_sim.log`, `s3/logs/qp03_diagnose.log`,
  `s3/logs/s1_integration_check.log`, `s3/logs/baseline_full_suite.log`
- Evidence: `s3/evidence/anvil/` (addresses, receipts, revert logs)
