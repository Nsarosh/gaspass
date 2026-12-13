# QuotaEngine Specification — Hierarchical Sponsorship Quota Engine

Phase 8.5.78, Feature 1 — Sergeant S1. Implementation: `contracts/QuotaEngine.sol`.
Integration: `contracts/SelfDefendingController.sol` (`quotaEngine` pointer,
`checkQuota` consult, `recordSpend` forward). Tests:
`tests/unit/QuotaEngine.t.sol`, `tests/integration/QuotaEngineIntegration.t.sol`,
`tests/invariants/QuotaEngineInvariants.t.sol`, `tests/attacks/QuotaEngineAdversarial.t.sol`.

## 1. Purpose

The existing system enforces quotas only at the POLICY level (`maxSpendPerTx`,
`perUserCap`, `sponsorBudget` per policy, daily limits, rate windows). A
sponsor with many policies had no way to cap their TOTAL spend, no way to
group policies into an application budget, no weekly/monthly windows, no
concurrent-reservation accounting, no per-target/per-selector SPEND caps, and
no per-sponsor freeze. The QuotaEngine adds all of those as a separate
contract, enforced on the validation path through the defender — with ZERO
bytes added to `GasPassPaymaster.sol` or `GasPassPaymasterLib.sol` (the
paymaster is 1,056 B under the EIP-170 limit live: 23,520 B).

## 2. Hierarchy and quota dimensions

Checked top-down by `check(policyId, user, worstCaseCost)` /
`checkScoped(policyId, user, worstCaseCost, target, selector)`. Every level
is `spent + committed + worstCaseCost <= cap`. **Cap 0 = UNSET** (that level
does not bind). A policy that was never registered in the engine is NOT
governed: `check` returns `(true, REASON_OK)`.

| # | Dimension | Key | Spent source | Committed source |
|---|-----------|-----|--------------|------------------|
| 0 | Global freeze | — | — | deny |
| 0 | Sponsor freeze | sponsor | — | deny |
| 0 | Policy freeze | policyId | — | deny |
| 1 | Max spend per op | policyId | — | `policyMaxSpendPerOp` |
| 2 | Sponsor-global budget | sponsor | engine `sponsorSpent` | `_committedSponsor` |
| 3 | Application budget | appId | engine `appSpent` | `_committedApp` |
| 4 | Per-policy budget | policyId | **registry** `getPolicySpent` | `_committedPolicy` |
| 5 | Per-user total cap | (policyId, user) | **registry** `getUserSpent` | `_committedUser` |
| 6 | Daily user window | (policyId, user) | **registry** `getDailySpent` | `_committedUserWindow[DAILY]` |
| 7 | Weekly user window | (policyId, user) | engine bucket `[WEEKLY][currentWeek]` | `_committedUserWindow[WEEKLY]` |
| 8 | Monthly user window | (policyId, user) | engine bucket `[MONTHLY][currentMonth]` | `_committedUserWindow[MONTHLY]` |
| 9 | Daily sponsor window | sponsor | engine bucket `[DAILY][currentDay]` | `_committedSponsorWindow[DAILY]` |
| 10 | Weekly sponsor window | sponsor | engine bucket `[WEEKLY][currentWeek]` | `_committedSponsorWindow[WEEKLY]` |
| 11 | Monthly sponsor window | sponsor | engine bucket `[MONTHLY][currentMonth]` | `_committedSponsorWindow[MONTHLY]` |
| 12 | Concurrent reservations | (policyId, user) | live count vs `maxConcurrentReservations` | — |
| 13 | Concurrent reservations (sponsor) | sponsor | live count vs `sponsorMaxConcurrentReservations` | — |
| 14 | Per-target spend cap | (policyId, target) | engine `targetSpent` | `_committedTarget` |
| 15 | Per-selector spend cap | (policyId, selector) | engine `selectorSpent` | `_committedSelector` |

Levels 14–15 are enforced ONLY by `checkScoped` / `reserve` (the caller
supplies target/selector). The defender's `checkQuota(policyId, user,
worstCaseCost)` has no target/selector, so on the validation path the
aggregate caps (levels 2–13) are the enforcement and the reservation path
enforces per-target/selector caps. This is a documented limitation, not an
oversight: the paymaster's own check 6 already restricts the op to the
policy's allowlisted targets/selectors, so the engine's per-target/selector
caps are an additional spend bound on top of an already-restricted set.

### 2.1 Single source of truth

- Policy spent, user spent, daily user spent are DERIVED from the registry
  ledgers (`getPolicySpent`, `getUserSpent`, `getDailySpent`). The engine
  never writes those; it cannot drift from the authoritative settlement
  accounting (I1 wei-exact).
- Sponsor spent, app spent, weekly/monthly buckets, per-target/selector
  spent, and all committed counters are ENGINE-OWNED, updated only by
  `consume()` / `reserve()` / `release()` / `releaseExpired()` /
  `consumeReservation()`.
- `consume()` updates ONLY ledgers whose caps are configured (unconfigured
  scopes are skipped — gas discipline, and it keeps unconfigured ledgers at
  exactly zero).

## 3. Accounting semantics (normative)

- **Validation counts committed reservations as spent.** `check` evaluates
  `spent + committed + worstCaseCost <= cap` at every level. A reserved op
  therefore cannot be double-admitted by a second validation.
- **Settlement (`consume`) is BOOKKEEPING, not enforcement.** It never
  reverts for an in-range amount (checks happen at validation). It
  auto-releases committed reservations for the (policy, user) up to the
  settled amount (aggregate counters only — individual reservation records
  are NOT touched), so a reserved op's settlement converts committed ->
  spent instead of double counting. Any leftover committed amount
  (settled < reserved) stays committed in the AGGREGATE counters until the
  reservation expires or is released — the fail-closed direction (it can
  only deny later ops, never over-admit). The EXACT path,
  `consumeReservation(reservationId, settledAmount)`, removes the
  reservation's FULL commitment and adds the settled spend: the unspent
  reservation headroom was never spent, so releasing it is exact
  accounting, not a leak.
- **Saturating arithmetic.** All `spent + committed + worstCaseCost`
  additions go through `_addCapped` (saturates at `type(uint256).max`
  instead of overflowing). No revert on overflow, ever.
- **Strict isolation.** Every ledger is keyed by its own scope. Spend under
  policy A never changes policy B's counters — except through a SHARED
  ancestor (same sponsor / same app) by design. Proven by
  `tests/invariants/QuotaEngineInvariants.t.sol` (two-sponsor ghost model)
  and the unit isolation tests.
- **No unbounded loops.** No function iterates over a dynamic set.

## 4. Windows and epochs

- Daily = UTC calendar day, aligned with the registry's `currentDay`.
- Weekly = rolling 7-day epoch (`currentWeek = currentDay / 7`).
- Monthly = CALENDAR month (UTC), via the Howard Hinnant civil-from-days
  algorithm (`monthIndex(timestamp) = year * 12 + (month - 1)`, pure,
  fuzz-tested for monotonicity and known values, e.g. 2026-01-01 ->
  24312).
- Windows use STORED epochs (`currentDay` / `currentWeek` / `currentMonth`,
  permissionless monotone `rolloverDay()` / `rolloverWeek()` /
  `rolloverMonth()` — same pattern as `GasPassRegistry.currentDay`,
  Phase 8.3 R5). Validation reads stored buckets only, never live
  `block.timestamp` arithmetic, so validation and settlement agree.
  Stale buckets fail closed (a stale bucket still counts its old spend
  until rolled over). **Operational dependency: the monitor/SDK must call
  the rollovers**; an un-rolled bucket can only deny, never over-admit.

## 5. Reservations

`reserve(reservationId, policyId, user, amount, target, selector, expiresAt)`:
caller must be an authorized reserver (`isReserver`), the policy's sponsor,
or an admin. The scoped check runs FIRST: a reservation that would breach
any cap (including per-target/selector and concurrency) is refused with the
failing level's error (`QuotaExceeded(reason)`, or the specific
`AmountExceedsMaxSpendPerOp` / `TargetCapExceeded` / `SelectorCapExceeded` /
`ConcurrentReservationsExceeded` errors), so committed totals can never
exceed the caps by construction.

- `reservationId` is caller-chosen (bytes32); duplicates revert
  (`ReservationAlreadyExists`). Expiry in the past reverts
  (`ReservationExpiryInPast`).
- `release(reservationId)`: reserver, user, policy sponsor, or admin.
- `releaseExpired(reservationId)`: PERMISSIONLESS — anyone may sweep an
  expired reservation (same pattern as `SponsorshipReservation.releaseExpired`).
  A live reservation cannot be swept this way (`ReservationNotActive`).
- `consumeReservation(reservationId, settledAmount)`: authorized consumer
  (the settlement feed) or admin. Converts the FULL commitment to spent at
  the settled amount (see §3).
- Expiry does NOT auto-change a reservation's status and does NOT gate
  settlement: a reservation record stays `Active` until released, expired,
  or consumed. Expiry gates only the permissionless sweep. A stale
  `Active` record keeps its commitment counted (fail-closed) until swept.

## 6. Freeze

- `freezeGlobal()` / `unfreezeGlobal()` — admin only.
- `freezeSponsor(sponsor)` / `unfreezeSponsor(sponsor)` — the sponsor
  themself or an admin.
- `freezePolicy(policyId)` / `unfreezePolicy(policyId)` — the policy's
  sponsor or an admin.
- Freeze is a DENY: `check` returns `(false, REASON_FROZEN_*)` when any
  applicable freeze is active. It never bypasses anything.

## 7. The concurrent-validation bound (documented, not hidden)

`check` is a VIEW of current state. Two validations that both run BEFORE
either op settles cannot see each other, so on an OPT-IN policy (no
mandatory reservation) N concurrent ops can each validate and each settle
up to `maxSpendPerOp`. The overspend is bounded by
**(N−1) × maxSpendPerOp** — the same bound model as the pre-existing
system. On the MANDATORY-RESERVATION path the closure is EXACT: the first
op's `reserve()` commits its worst case, and the second validation counts
that commitment and FAILS. Both shapes are proven in
`tests/attacks/QuotaEngineAdversarial.t.sol`
(`test_twoUnreservedValidations_bothPass_boundedByMaxSpendPerOp`,
`test_reservation_closesConcurrentBypassExactly`).

## 8. Enforcement points (integration)

The defender is the validation enforcement point; the REGISTRY is the
settlement-feed point. The paymaster is untouched (0 bytes).

- `SelfDefendingController.checkQuota(policyId, user, worstCaseCost)`:
  after the halted/registry/paymaster guards, and BEFORE its own
  `base == type(uint256).max` early return, it consults the engine FIRST
  (gas-capped 125,000, `QUOTA_ENGINE_CHECK_CALL_GAS` — Sergeant 2b,
  was 60,000): `engine.check(...)`.
  Fail-closed on false, on revert, and on a codeless engine pointer
  (the code checks `quotaEngine.code.length == 0` and returns false —
  a non-zero codeless address can only deny, never admit). The pointer
  is admin-set, 0 = disabled. A maximally configured check costs
  111,476 gas (reservation mode) / 95,532 (reservations-never) and
  fits this stipend (see §9, Sergeant 2b) — it did not fit the old
  60,000 stipend, which deadlocked maximal configurations.
- `SelfDefendingController.recordSpend(policyId, user, settledCost)`:
  does NOT forward to the engine (its 60k lib stipend cannot carry
  the engine's consume — see §8b). It updates only the defender's own
  ledgers.
- `GasPassRegistry.recordSpend(policyId, user, amount)`: the settlement
  feed — see §8b below.
- `setQuotaEngine(address)` (defender) — admin only; `address(0)`
  disables the engine CHECK and restores the pre-8.5.78 defender
  validation behaviour exactly. The settlement feed is a SEPARATE
  wiring (registry pointer); unwiring the defender does not stop the
  feed (proven by `test_unwireEngine_restoresOldBehavior`).
- `setQuotaEngine(address)` (registry) — admin only; `address(0)`
  disables the settlement feed. A codeless non-zero address reverts
  (`QuotaEngineNotContract`).

## 8b. Settlement feed — the REGISTRY (not the defender)

`GasPassRegistry.recordSpend(policyId, user, amount)` — after its own
bookkeeping (`emit SpendRecorded`) — forwards `engine.consume(policyId,
user, amount, address(0), bytes4(0))` BEST-EFFORT (gas-capped 210,000
— Sergeant 2b, was 150,000,
`QUOTA_ENGINE_CONSUME_CALL_GAS`, try/catch + loud `QuotaEngineConsumeFailed`
event). The registry's `quotaEngine` pointer is admin-set, `address(0)` =
disabled. The engine must authorize the REGISTRY as a consumer
(`setConsumer(address(registry), true)`).

WHY THE REGISTRY AND NOT THE DEFENDER (measured, 2026-12-11): the
defender's `recordSpend` is called by the lib with a 60k stipend, and the
engine's `consume` costs 64,514 gas sponsor-only steady-state (88,010
first-write; 243,164 fully-configured first-write) — the forward OOG'd on
EVERY postOp there (caught + loud event, settlement survives, but the
engine never learned about settled spend). Raising the lib's defender
stipend to 350k broke the CH-48 burning-defender bound (measured postOp
730,821 > 650,000) and panicked the burning-defender stream-fallback
tests (C1/D2C/S3G) — so the lib's defender stipend stays at 60k and the
feed lives here, inside the lib's 400k registry stipend, where it fits.
The defender's `recordSpend` deliberately does NOT forward (that would
double-count). A failed consume NEVER reverts postOp/settlement — same
class as the existing `SpendRecordFailed`. Target/selector are unavailable
on this path (`recordSpend` carries no callData), so per-target/selector
spent is not updated from `recordSpend` (aggregate counters are; see
§2.1 and §10). Only the BASE portion is forwarded (the stream portion is
debited from the stream, not recorded here — the engine's spent stays
consistent with the registry's own base-only ledgers).

## 9. Gas / stipends (measured 2026-12-11, cold-ish direct calls)

| Call | First-write | Steady-state | Stipend |
|------|-------------|--------------|---------|
| `engine.check(...)` fully configured | — | 107,855 | 60,000 (`QUOTA_ENGINE_CHECK_CALL_GAS`) — DOES NOT FIT |
| `engine.check(...)` realistic (sponsor budget + daily window) | — | 57,109 at HEAD f56148a (8.5.81: 57,087; was 59,234) | 60,000 — fits (2,891 gas margin) |
| `engine.check(...)` sponsor-only | — | 46,494 | 60,000 — fits |
| `engine.consume(...)` fully configured | 243,164 | 123,464 | 150,000 (registry forward) — steady fits, first-write does NOT |
| `engine.consume(...)` realistic (sponsor-only) | 88,010 | 64,514 | 150,000 — fits |
| `defender.recordSpend` (no engine) | 91,882 | 49,179 | 60,000 (lib) — steady fits; first-write does NOT (pre-existing) |
| `registry.recordSpend` engine wired, realistic | 288,941 | 169,244 | 400,000 (lib) — fits |
| `registry.recordSpend` engine wired, fully configured | 376,729 | 278,129 | 400,000 (lib) — fits (23k margin) |

Stipend changes in this phase (all CONSTANT-ONLY — no contract grows
by a byte from a constant value):
- Lib `VALIDATION_DEFENDER_CALL_GAS`: UNCHANGED at 100,000.
- Lib `POSTOP_DEFENDER_RECORD_SPEND_CALL_GAS`: UNCHANGED at 60,000.
- Lib `POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS`: 196k -> 400k. The
  stipend must cover the TOTAL recordSpend call (own work + forward),
  because the forward lives INSIDE recordSpend: if the total exceeded
  the stipend, the WHOLE call would revert and the registry would lose
  the spend recording (that is what happened at 250k in testing — the
  integration tests went red with the engine unfed). 400k covers the
  measured fully-configured first-write total (376,729). Worst-case
  postOp with an engine wired is ~570k, inside the 650k postOp
  allocation. With no engine wired the registry uses exactly what it
  used before (the forward is skipped), so the CH-48 burning-defender
  postOp (649,123 vs the 650k allocation) is unchanged — verified by
  the regression re-run (see `s1/S1_Report.md`).
- Lib `POSTOP_REGISTRY_GET_AUTH_CALL_GAS`: 6k -> 10k. The registry's
  `getAuthorization` now also consults the optional scoped-auth pointer
  when no registry grant exists (one extra storage read on the revoked
  / never-authorized path); at 6k the R9 revocation-detection call OOG'd
  and the tripwire event was silently skipped. The granted path is
  unchanged (it returns before touching the pointer).
- Defender `QUOTA_ENGINE_CHECK_CALL_GAS`: 60,000 (unchanged value).
- Registry `QUOTA_ENGINE_CONSUME_CALL_GAS`: 150,000 (new).

REJECTED stipend raises (measured, then reverted — see the git history
of this phase for the evidence): lib validation defender stipend 100k
-> 250k and lib postOp defender stipend 60k -> 350k. The postOp raise
broke the CH-48 burning-defender bound (postOp 730,821 > 650,000) and
panicked the burning-defender stream-fallback tests (C1/D2C/S3G
arithmetic panics); the validation raise shifted the A7/A8 burn
observations. Both were reverted; the full suite returned to baseline
(see §12 and `s1/S1_Report.md`).

The fully-configured deadlock: a fully configured engine's `consume`
needs 243,164 gas first-write and the forward stipend is 150k — every
forward OOGs and rolls back, so the engine's ledgers stay zero forever
and the forward can never bootstrap past its own first-write cost. The
check still works via the registry-derived levels and via reservations.
Feeding a fully configured engine would need a forward stipend above
~250k and a lib registry stipend above ~470k, pushing worst-case postOp
over the 650k allocation — not done. Pinned by
`test_gas_registryRecordSpend_fullyConfigured` (it must NOT be "fixed"
by weakening it).

Phase 8.5.77 re-measurement (S1, post-QE-1 fix, same tests):
`check()` fully configured 107,767 (was 107,855); `consume()` fully
configured 244,067 first-write / 124,367 steady (was 243,164 /
123,464); realistic `consume()` 88,832 / 67,723 (was 88,010 / 64,514);
`registry.recordSpend` fully configured 376,729 / 269,629 (was 376,729
/ 278,129). The QE-1 snapshot adds ~900 gas to `consume()` and
~800 gas to the realistic path; `check()` is 88 gas cheaper. The
deadlock conclusion is UNCHANGED: the fully-configured check still
exceeds the 60k stipend and the fully-configured first-write consume
still exceeds the 150k forward stipend. The owner gas-budget decision
is still required (postOp above 650k, or a stipend redesign).

Phase 8.5.81 re-measurement (S1 FINAL A-Z, same tests): registration
struct packing (`sponsor`+`registered` one slot) + field-read
optimisations across registry/scoped/stream/reservation. Realistic
`check()` 57,087 (was 59,234 — margin 766 -> 2,913 gas, ~3.8x);
fully-configured `check()` 105,686 (was 107,767, still > 60,000);
fully-configured `consume()` 243,636 first-write / 123,936 steady
(was 244,067 / 124,367, first-write still > 150,000); realistic
`consume()` 86,705 / 65,596. The fully-configured deadlock is
UNCHANGED and remains a documented limitation (advisory-only,
owner decision 2026-12-11): no safe fix exists within CH-48 —
raising the defender check stipend past 60k exceeds the lib's own
100k validation defender stipend, and raising the registry forward
past 150k pushes total `recordSpend` (~470k) over the lib's 400k
stipend, losing the registry's own recording. First-write consume
is dominated by ~9 cold SSTOREs (20k each), which no accounting
reshuffle removes without weakening fail-closed semantics.

Sergeant 2b maximal-configuration fix (2026-12-13, supersedes the
deadlock conclusion above; historical measurements kept for the
record). Three accounting-neutral mechanisms: (1) SENTINEL WARM-UP —
engine-owned spent slots store `actual + 1`, warmed to the sentinel
at cap-set time and by permissionless `warmUp(policyId,user,target,
selector)`, moving the ~9 zero->nonzero SSTORE premiums out of the
stipend-bound settlement path into configuration transactions; every
read decodes, accounting byte-identical. (2) RESERVATION-NEVER flag
per policy (`setReservationsNever`, sponsor/admin; enabling requires
zero live reservations, which proves the policy-scoped committed
pools are zero): `reserve` reverts while set and `check`/`consume`
skip those pools; shared sponsor/app committed pools are always
read/released. (3) VALIDATION STIPENDS sized to measured maximal
cost: defender `QUOTA_ENGINE_CHECK_CALL_GAS` 60k -> 125k, lib
checkQuota-only `VALIDATION_DEFENDER_QUOTA_CALL_GAS` 155k
(checkGlobalCaps/checkRateLimit stay 100k), registry forward
`QUOTA_ENGINE_CONSUME_CALL_GAS` 150k -> 210k (inside the lib's
unchanged 400k recordSpend cap, so the CH-48 postOp bound is
unchanged; the registry's own recording completes before the
forward). Measured (forge, maximal = every cap level set):
`check()` 111,476 reservation mode / 95,532 reservations-never (fits
125k); `defender.checkQuota` maximal total 143,209 (fits 155k);
`consume()` first-write 121,897 aggregate / 146,988 with
target+selector (fits 210k; was ~243k); first consume of a fresh
epoch with unwarmed buckets still fed through the forward (pinned).
QuotaEngine runtime 23,764 B (812 B under EIP-170; the committed-
pool walkers were merged to pay for the new surface). Deployed
2026-12-13 on the quota unit only (paymaster
0x73570EC757E9d7a717E1f5B485874C8146299D2A, engine
0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE, maximal configuration
live there, streams OFF; `evidence/quota-redeploy/RESULT.md`);
legacy/dashboard-read Atlantic units keep the old stipends and
maximal configuration on those units remains advisory-only.

The defender's own first-write `recordSpend` (91,882) exceeds its 60k
lib stipend — PRE-EXISTING, predates this phase (the defender's cold
SSTOREs alone exceed 60k on the first postOp). The first postOp's
defender reporting OOGs and is caught (`DefenderReportFailed`); the
defender's spend tracking lags the first op by design (best-effort
reporting). Unchanged by this phase.

## 10. Remaining limitations (honest)

1. **Per-target/selector caps are reservation-path only** on the
   validation path (§2, levels 14–15): the defender's `checkQuota` has no
   target/selector. The paymaster's allowlist (check 6) still restricts
   what an op may call; the engine caps bound SPEND per target/selector
   when a reservation is made.
2. **`recordSpend` cannot attribute target/selector**, so per-target /
   per-selector SPENT is not updated from the live postOp path — only
   from `consumeReservation` / direct `consume` calls that supply them.
3. **Maximal configuration requires the Sergeant 2b engine +
   stipends** (§9). The deployed Atlantic units predate it: a maximal
   configuration wired into an OLD defender/registry pair (60k check
   stipend, 150k forward) still deadlocks exactly as previously
   documented on those legacy units. The maximal engine is deployed
   on the quota unit only (2026-12-13, see §9). With the 2b
   contracts, maximal engines are
   fed from the first op and pass validation in both reservation and
   reservations-never modes (pinned by
   `tests/regression/QuotaMaximalConfig.t.sol`).
4. **The feed carries the BASE portion only.** Stream-settled spend
   (the stream portion) is debited from the stream and is not
   forwarded to the engine — the engine's spent stays consistent with
   the registry's own base-only ledgers. Streams are OFF in the live
   deployment, so this is currently moot.
5. **Stipends are sized for the measured costs, not for an unbounded
   configuration.** A future engine change that adds more ledgers
   would need re-measurement. If a forward ever OOGs, it fails
   best-effort with a loud event and settlement survives — but the
   engine's ledgers may lag until the next successful forward. The
   registry ledgers (the I1 source of truth) are unaffected.
6. **Windows need rollovers** (§4): the monitor/SDK must call them.
7. **The (N−1)×maxSpendPerOp concurrent bound** on opt-in policies (§7).
   Exact only with mandatory reservations.
8. **Realistic `check()` fits the 60k stipend with a thin margin.**
   Sponsor budget + daily window measures 57,109 gas at HEAD
   f56148a (2,891 gas margin, cold-ish; 57,087 / 2,913 in Phase
   8.5.81, improved from 59,234 / 766). A
   deployment that configures much more per policy should measure
   its own `check()` cost before wiring the engine.
9. **Reservation-time cap snapshot (Phase 8.5.77, S1 QE-1 — FIXED).**
   Before the fix, `_commit` / `_uncommit` / `_spend` re-read the
   CURRENT caps, so toggling a cap between `reserve()` and
   `release()` / `consumeReservation()` desynced the committed
   counters: setting a cap after reserving made `release()` revert
   with an arithmetic panic (reservation stuck Active forever), and
   unsetting a cap after reserving leaked the commitment permanently.
   A second desync needed no cap change at all: another op's
   settlement auto-releases the shared sponsor/app committed pool,
   so a later full-amount release could underflow the same way.
   The fix stores the reservation-time sponsor + a 12-bit cap bitmap
   on the reservation; `_uncommit` reads the snapshot and subtracts
   saturating, and `consumeReservation` records spent from the
   snapshot. Regression tests:
   `tests/regression/S1Phase8577QuotaEngine.t.sol` (QE-1A/B/C — all
   four fail on the pre-fix contract with panic 0x11 / the 1-ether
   leak, all pass post-fix). The dead `ENGINE_ADMIN_ROLE` (declared
   and granted, never checked) was removed in the same pass (QE-16).
10. **Plain `consume()` records spend only while a cap is
    configured (residual, Phase 8.5.77; reaffirmed Round 6).**
    `consume()` has no reservation to snapshot, so its spent counters
    follow the CURRENT caps: toggling a cap off between two
    settlements under-records spend at that level until the cap is
    re-set, and unreserved spend settled while a level is
    unconfigured is not recorded there at all. This is deliberate:
    `consume()` runs inside the registry's 150k forward stipend, and
    writing every level there would push the realistic configuration
    (86,705 first-write) toward the fully-configured cost (243,636),
    expanding the §9 deadlock to every registered policy. The
    reservation path (`consumeReservation`) is exact and retroactive
    (item 13). Operator rule: use freeze to pause enforcement, do not
    unset caps while spend is in flight, and run the SDK
    `assessQuotaCapChange` guard before setting a cap on a level that
    was unconfigured.
11. **Sponsor handover needs an admin resync (Phase 8.5.77, S1
    QE-5 — FIXED).** The registry's `updatePolicy` can change a
    policy's sponsor (admin-only), but the engine's registration
    bound the ORIGINAL sponsor permanently, so the new sponsor could
    not configure engine caps. `resyncPolicySponsor(policyId)`
    (admin-only) re-reads the registry sponsor and moves governance.
    Historical engine-owned counters stay with the old sponsor (the
    new sponsor's budget usage starts at 0); live reservations keep
    their reservation-time sponsor, so a handover with live
    reservations cannot underflow either sponsor's counters.
12. **`consumeReservation` rejects settled > reserved (Phase 8.5.77,
    S1 QE-14).** The settled amount can never exceed the reserved
    worst case; a larger value reverts `SettledExceedsReserved`
    instead of inflating spent past what was committed.

13. **Caps are retroactive for the reservation path (Round 6,
    F-R4-1 — FIXED).** Before Round 6 the stored bitmap held only the
    levels configured at reserve time, so a reservation made while a
    level was unconfigured committed nothing there: setting/tightening
    that cap afterwards neither bound the live reservation nor
    recorded its settlement (its spend could exceed the new cap
    invisibly). The bitmap now holds EVERY applicable level (all
    except a zero appId/target/selector — a reservation cannot commit
    against a scoped key it does not name), so `reserve()` commits
    everywhere and `consumeReservation()` records spent everywhere,
    configured or not. `check()`/`remaining()` are unchanged (they
    read committed only at configured levels), and the aggregate
    `consume()` feed keeps its current-cap bitmap for stipend reasons
    (item 10 residual). Cost: `reserve()` pays up to 12 cold SSTOREs
    even when unconfigured — reserver-paid, not stipend-bound.
    Observability (F-R4-3): `committedTarget` / `committedSelector`
    getters expose the scoped committed pools directly. Tests:
    `tests/security/Round6QuotaRetroactive.t.sol`; design record:
    `docs/ROUND6_QUOTA_RETROACTIVE.md`. Source-only change — the live
    Atlantic deployment is untouched until a redeploy.

## 11. Access control summary

| Function | Who |
|----------|-----|
| `registerPolicy(policyId, appId)` | policy sponsor (read once from registry) or admin; one-time |
| `setSponsorBudget(sponsor, cap)` | that sponsor or admin |
| `setAppBudget(appId, cap)` | admin only |
| `setPolicyCaps(policyId, budgetCap, maxSpendPerOp)` | policy sponsor or admin |
| `setUserCap`, `setWindowCaps`, `setTargetCap`, `setSelectorCap`, `setMaxConcurrent` | policy sponsor or admin |
| `setReserver`, `setConsumer` | admin only |
| `freezeGlobal` / `unfreezeGlobal` | admin only |
| `freezeSponsor` / `unfreezeSponsor` | that sponsor or admin |
| `freezePolicy` / `unfreezePolicy` | policy sponsor or admin |
| `reserve` | authorized reserver, policy sponsor, or admin |
| `release` | reserver, user, policy sponsor, or admin |
| `releaseExpired` | anyone (only after expiry) |
| `consumeReservation` | authorized consumer or admin |
| `consume` | authorized consumer (the defender) or admin |
| `check` / `checkScoped` / `remaining` / `monthIndex` | anyone (views) |

## 12. Deviations from the Phase 0 plan (recorded, not hidden)

- The plan (§4.2) said the engine stores its own policy→sponsor binding
  "with NO registry call on the hot path". As built, `check` DOES read
  the registry for the policy/user/daily SPENT ledgers (single source of
  truth, §2.1) — the binding itself is still stored, but the spent
  derivation is a registry read. The reads fit the 60k check stipend
  (measured, §9).
## 13. Feed redesign during implementation (2026-12-11 — read this first)

The Phase 0 plan put the settlement feed in the DEFENDER's `recordSpend`
(`checkQuota` consults, `recordSpend` forwards). MEASUREMENT killed that
design: the engine's `consume` costs 64,514 gas sponsor-only
steady-state (243,164 fully-configured first-write) and the defender's
`recordSpend` is called with the lib's 60k stipend — the forward OOG'd
on EVERY postOp. Raising the lib's defender stipends (validation 100k
-> 250k, postOp 60k -> 350k) broke the CH-48 burning-defender bound
(postOp 730,821 > 650,000) and panicked the burning-defender
stream-fallback tests (C1/D2C/S3G); both raises were reverted and the
suite returned to baseline. The feed therefore lives in the REGISTRY's
`recordSpend` (lib stipend 400k), where it fits for realistic
configurations. The defender keeps ONLY the validation consult. The
defender's `recordSpend` deliberately does NOT forward (that would
double-count). The registry's `recordSpend` forward is the AS-BUILT
design; §8/§9 describe it, and the Phase 0 plan's §4.1/§4.2 wording
("defender forwards") is SUPERSEDED by this section.
- The plan (§4.1) said the registry's `recordSpend` would forward grant
  consumption; that was NOT built for Feature 3 — the grant cap is
  enforced by derivation instead (see `AUTHORIZATION_SPEC.md` §6).
