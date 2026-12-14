# Phase 8.5.3 — Defender Design for Option B

**Status:** DESIGN ONLY. Companion to `PHASE_8_5_3_OPTION_B_DESIGN.md`.
**Sources:** S3 §E draft; 8.5.2 review §§9–10; 8.5.2 design §8; `SelfDefendingController.sol`,
`GasPassPaymaster.sol`, `scripts/ConfigureGasPass.s.sol` (as at HEAD `d1a56ee`).

## 0. Scope

The defender (`SelfDefendingController`, `def_p` per policy) is the backstop that halts a
policy when its spend goes wrong. The 8.5.2 review's property (5) was FAIL: the defender
design had the right math but failed as a system — a stale Configure derivation, no
automatic on-chain trigger, and a reverted-`postOp` drain invisible to it. Under B the
defender is per-policy, and this document gives it ONE authoritative accounting basis,
makes the reverted drain visible and halting on-chain, and states honestly what still
requires monitoring.

Notation: `S_p` = settled spend recorded by `def_p` since last cap reset (`S0_p` at
reset); `C_p` = defender cap; `W_p` = spend-rate window; `T_p` = spend-rate threshold;
`WORST` = 0.00122 ether; `W′` = 0.001309 ether; `D_p`, `E_p`, `F_p`, `R_p`, `H_p` as in
the Accounting Proof. `α = 4/5` (trip at 80% of cap).

## 1. ONE authoritative accounting basis — SETTLED spend (B-SETTLED)

**The 8.5.2 error.** The design and the Configure script used different bases: the
registry counted base portions only, while the defender counted full settled cost. The
8.5.1-D audit's backstop finding (P0) was exactly this: a derived-threshold test built
on base-only spend could never trip, because base-only spend never reaches the
threshold the defender was configured with.

**Rule (B-SETTLED).** The defender's `_totalSpent_p`, the cap `C_p`, the threshold `T_p`,
and every derived quantity use ONE basis: **full settled cost** — the amount the
EntryPoint actually charged the deposit for settled operations (including `postOp`
gas), as recorded by `recordSpend` in `postOp`. No base-only counting anywhere in the
defender path. The registry's spend figures are informational only and are never an
input to a defender decision.

**Attack sequence (mixed-basis).** Configure sets `C_p` from base-only spend (registry
figure) while the defender trips on full settled cost. A policy's base spend reaches
`C_p` while its settled spend is already `C_p + postOpCost` — the cap is breached
before it trips. Or the reverse: the threshold is derived from full cost but the
registry reports base-only, so the derived test never trips (the 8.5.1-D P0).

**Invariant (I-SETTLED).** `S_p` equals the sum of full settled costs of all operations
settled by `pm_p` since the last reset, plus the bounded undercount term of §8
(`unrecordedSpend_p`, which is itself counted in the cap check).

**Falsification test.** Settle N operations with known full costs through real
`handleOps`; assert `def_p._totalSpent_p == Σ fullCost` (within the §8 undercount
bound, which must be zero with a working defender). Configure with a base-only figure
(test double) → the Configure script must revert (B-CONFIGURE, §9).

**Residual risk.** `recordSpend` is inside a try/catch in `postOp`; its failure modes
are bounded in §8, not eliminated.

## 2. The trip math — M-A + α=4/5, re-proven (S3 §E.1)

The 8.5.2 math survives; its prose does not. The design's claims "trips before 80%"
and "slop < 2 wei/s" are **false as stated** and are corrected here.

**Exact trip point.** With cap `C_p`, window `W_p`, threshold `T_p = ⌊4·C_p/(5·W_p)⌋`,
the defender trips when the spend rate over the window exceeds `T_p`, i.e. when
settled spend in the window exceeds `T_p · W_p = ⌊4C_p/5⌋` (approximately 80% of the
cap). The trip condition is a **strict** inequality: spend **strictly exceeds** 80%
of the cap (the design's "≥ 80%" / "before 80%" wording is corrected — the trip fires
at the first wei above the threshold, not at it).

**True-spend at trip (recomputed, S3 §E.1).** The spend that has actually occurred when
the trip fires, as a fraction of the cap, depends on the window (because the threshold
is a rate and the window discretises it):

| Window `W_p` | True spend at trip (fraction of `C_p`) |
|---|---|
| 600 s | 72.7% |
| 3,600 s | 78.7% |
| 86,400 s | 79.9% |

The trip fires **below** 80% of true spend for short windows — the "slop" is not
"< 2 wei/s" but up to ~7 percentage points of the cap at `W = 600`. The corrected
statement: the early trip fires when true spend is in [72.7%, 80%) of the cap,
depending on the window; the hard cap (§5) fires at exactly 100%.

**The +1 bucket (M-A).** The rate computation uses `⌊4C_p/(5W_p)⌋` with the bucket
count `W_p/60 + 1` (one extra bucket for the partial window). The +1 is load-bearing:
without it, spend in the partial bucket is invisible and the trip can be delayed by
up to one bucket (60 s of spend). M-A is retained unchanged.

**Falsification test (corrected test spec).** The 8.5.2 test spec asserted the trip at
the wrong boundary. The corrected spec: fund `U_p`, settle operations at a constant
rate, and assert the trip fires when settled spend in the window first **strictly
exceeds** `⌊4C_p/5⌋` — and assert it has NOT fired at exactly `⌊4C_p/5⌋`. Run at
`W = 600`, `3600`, `86400` and assert the true-spend fractions above (72.7% / 78.7% /
79.9%, within measurement tolerance).

**Residual risk.** The early trip is a rate trip, not a spend trip: a burst below the
rate threshold but above the cap cannot happen (the hard cap, §5, bounds total spend),
but a slow drain just under the rate threshold is invisible to the early trip by
design — that is what the hard cap and B-DRAIN are for.

## 3. Reverted-`postOp` visibility — settled vs target-reverted vs `postOp`-reverted

| Case | Visible to `S_p`? | Why |
|---|---|---|
| Settled operation | YES | `postOp` runs; `recordSpend` records the full settled cost |
| Target-reverted operation (the user's call reverts, `postOp` runs) | YES | `postOp` runs with `postOpReverted == false`; the EntryPoint charge is settled spend |
| `postOp`-reverted operation | NO | The `postOp` frame rolls back; `recordSpend` never executes; the EntryPoint still charges the deposit `min(actualGasCost, prefund)` |

Only the third case is invisible to the defender. Under A-P it was invisible AND
unbounded (the float absorbed it silently). Under B it is invisible to `S_p` but
**visible to B-DRAIN** (§4) and **bounded per policy** by the deposit itself.

**Falsification test.** Settle an operation whose target reverts → assert `S_p`
increases by the full charge. Revert a `postOp` (test double) → assert `S_p` does NOT
increase (confirming the invisibility) AND assert `SHORT_p` (B-DRAIN) increases by the
charge (confirming the visibility via the drain identity).

**Residual risk.** B-DRAIN's visibility is delayed by the masking term (§4): settled
spend can mask up to ~8% of WORST per settled operation. The bound is stated, not
hidden.

## 4. B-DRAIN — the unattributed-drain halt (S3 §E.4, NEW)

**Identity.** For policy `p`, let `D0_p` be the deposit at the last cap reset,
`IN_p` the total credited to the deposit since reset (top-ups + escrow credits),
`OUT_p` the total withdrawn since reset, and `S_p` the recorded settled spend.
Define:

```
SHORT_p = max(0, (D0_p + IN_p − OUT_p − S_p) − B_p)
```

where `B_p` is the expected deposit balance implied by the recorded accounting
(`D0_p + IN_p − OUT_p − S_p`). `SHORT_p` is the unattributed drain: money that left
the deposit without being recorded as settled spend. It is exactly the reverted-
`postOp` drain (§3, third row), plus any other unrecorded charge.

**Rule (B-DRAIN-HALT).** Validation reverts when `SHORT_p > H_p`. The halt is
on-chain, evaluated in validation (a view over stored counters), and requires no
monitor, no off-chain trigger, and no defender call.

**Attack sequence (reverted-`postOp` drain).** An attacker (or a bug) causes repeated
`postOp` reverts against `U_p`. Each revert charges the deposit up to `W′` while
`S_p` stays flat. Under A-P the float silently absorbs this until the shared deposit
is drained. Under B, each revert increments `SHORT_p`; when `SHORT_p > H_p`,
validation halts — the policy stops admitting operations, and the drain stops. The
total drain is bounded by `H_p + W′` (one more worst-case revert can land in the
validation→inclusion window after the halt condition becomes true).

**Masking bound.** Settled spend between reverts can mask the drain: each settled
operation can hide up to ~8% of WORST of `SHORT_p` (because the settled cost and the
reverted charge share the deposit delta). The masking delays the halt by at most ~13
settled operations per masked revert (bounded, O-E3). The bound is a delay, not a
bypass: the halt fires once the accumulated `SHORT_p` exceeds `H_p` net of masking.

**Creep bound.** The per-operation creep of `SHORT_p` from accounting noise is
`≤ ~1e-5` ether per operation — negligible against `H_p ≈ 0.0405`.

**Invariant (I-DRAIN).** `SHORT_p ≤ H_p + W′` at all times (the halt fires at `H_p`,
plus one in-flight worst-case operation).

**Formal reasoning.** `D0_p + IN_p − OUT_p − S_p` is an exact accounting identity over
stored counters (all four terms are monotonic counters maintained by the paymaster;
`IN_p`/`OUT_p` are new state specified here). Any decrease in the deposit not
explained by `S_p` or `OUT_p` appears in `SHORT_p` by construction. The validation
check reads `SHORT_p` live; the halt is therefore enforced at the same point as every
other admission check.

**Falsification test (unit level).** Drive `postOp` reverts (test double) against `U_p`;
assert `SHORT_p` tracks the cumulative reverted charge and validation halts when
`SHORT_p > H_p`. **Integration test (conditional, O-E1):** the same test through real
`handleOps` requires a reachable real-`handleOps` `postOp`-revert trigger — none has
been demonstrated (the G8 §B.2 gap survives). The unit-level proof exists; the
integration proof is conditional on finding a trigger.

**Residual risk.** O-E1 (no demonstrated trigger); O-E3 (masking delay, bounded);
`IN_p`/`OUT_p` counters are new state that must ship with the paymaster (specified
here, not yet implemented — design-only phase).

## 5. On-chain vs monitor — the honest split (B-STALE + hard cap)

**What is on-chain (no monitor needed):**
- The **hard cap**: validation reverts when `(S_p − S0_p) + (unrecordedSpend_p − U0_p)
  + capCommitted_p + w_i > C_p` (§8). The cap is enforced at admission, on-chain.
- The **drain halt** (B-DRAIN, §4): validation reverts when `SHORT_p > H_p`.
- The **staleness halt** (B-STALE, below): validation reverts if the defender has not
  been evaluated recently.

**What requires the monitor:**
- The **~80% early trip**: nothing on-chain calls `evaluateAndTrip()`. The monitor
  must call it on its cadence. If the monitor is down, the early trip does not fire —
  but the hard cap still bounds total spend to `C_p + δ_race` (§8), and B-DRAIN still
  bounds the reverted drain. The loss without the monitor is bounded: settled spend
  `≤ C_p + δ_race`, reverted drain `≤ H_p + W′`.

**B-STALE (dead-man's switch, NEW).** Validation reverts if
`lastEvaluateAndTripAt` is older than `2W_p` (two windows). The monitor's liveness is
thus enforced on-chain: a monitor outage halts the policy (fail-closed) instead of
silently disabling the early trip. The override (extending the staleness bound) is a
conscious timelock decision, not an operator toggle (O-E4).

**Falsification test.** Stop the monitor; settle operations up to the cap → assert
spend halts at the cap (early trip never fires, hard cap does). Advance time past
`2W_p` without an `evaluateAndTrip()` call → assert validation reverts (B-STALE).
Resume the monitor and call `evaluateAndTrip()` → assert validation resumes.

**Residual risk.** B-STALE default-ON halts a policy on monitor outage by design
(fail-closed). The availability cost must be runbooked; the override must be a
timelock decision (O-E4).

## 6. Cap reset — the snapshot triple

`resetCap()` snapshots `(D0_p, S0_p, resetAt_p)` and re-baselines the
`unrecordedSpend_p` counter (`U0_p`) and `capCommitted_p` (which must be zero at
reset — a reset with live reservations reverts). The reset is **timelock-only** and
requires the unit to be paused AND `R_p == 0` (no live reservations — otherwise the
re-baseline would strand the reserved amounts outside the new cap window).

**Window bounds (enforced on-chain).** `600 ≤ W_p ≤ 86400` and `W_p % 60 == 0`.
A window outside this range reverts at configuration time (B-CONFIGURE, §9).

**Staleness bound.** A cap reset older than the window it governs is itself stale: the
monitor alerts if `resetAt_p` is older than `W_p` without a fresh evaluation. This is
an alert, not a halt (the halt is B-STALE, §5).

## 7. Defender parameter freeze (summary)

The defender's setters are frozen while the unit is funded (P-FREEZE-B, Withdrawal
§6): `setGlobalSpendCap`, `setSpendRateThreshold`, `setSpendRateWindow`,
`setMaxAttemptsPerWindow`, `setPaymasterCaller` (the last two were missing from the
8.5.2 inventory — S3-NEW). `setLegacyPaymasterDataAllowed(true)` is frozen in the
`false → true` direction only.

## 8. `recordSpend` undercount — bounded on-chain (B-U-COUNTER + B-CAP-RESERVE)

**Sources of undercount.** `recordSpend` is inside a try/catch in `postOp`
(`GasPassPaymaster.sol:1941–1945`): (i) the defender call reverts (binding changed
mid-flight, defender paused, future code paths); each failure emits
`DefenderReportFailed(policyId, user, "recordSpend")`. (ii) `postOp` reverts: the
whole frame rolls back — but that spend is the §3 third-row reverted drain, handled
by B-DRAIN, not an undercount of settled spend. (iii) Defender is `address(0)`:
`recordSpend` never runs and validation SKIPS the cap — the undercount is then ALL
settled spend (unbounded). Source (iii) is closed by B-R4 (funding-time defender
check, Withdrawal §4): a unit with a zero/codeless defender cannot be funded.

**Bound.** Each failed `recordSpend` leaves at most `maxSpendPerTx ≤ WORST` unrecorded,
so `Σ unrecorded ≤ N_failed × WORST`, where `N_failed` counts
`DefenderReportFailed("recordSpend")` events since reset.

**On-chain closure (B-U-COUNTER, NEW — required for a PASS on this property).** The
paymaster maintains a monotonic per-policy `unrecordedSpend_p`. In the `recordSpend`
catch block it does `unrecordedSpend_p += settledCost` (one SSTORE, failure path ONLY
— zero cost on the happy path). The validation cap check becomes:

```
(S_p − S0_p) + (unrecordedSpend_p − U0_p) + capCommitted_p + w_i ≤ C_p
```

The design's restatement ("total lifetime spend can never exceed the cap") then holds
with the corrected bound `lifetime settled spend ≤ C_p + δ_race` — the `Σ unrecorded`
term is now INSIDE the check, not outside it.

**δ_race (concurrent validations).** Validations in one bundle read the same
pre-execution `_totalSpent_p`. `N` operations each admitted if the check passes can
settle `Σ w_i`, overshooting the cap by at most `Σ w_i − max(w_i) ≤ (N−1) ×
maxSpendPerTx`. `N` is bounded by live reservations (≤ 10 per (policy, user); users
per policy bounded by the registry's authorisation list, `U_p`), so
`δ_race ≤ (10·U_p − 1) × WORST`. Finite but user-count-dependent — the cap must be
sized with it in mind, or the ledger below adopted.

**Cap-reservation ledger (B-CAP-RESERVE, RECOMMENDED).** `reserve()` increments
`capCommitted_p` by `w_i`; `settle()`/release decrements it; validation requires the
§8 check above (which includes `capCommitted_p`). Admissions then serialise through
`reserve()` (chain-ordered transactions) and **`δ_race = 0`**. Cost: one SSTORE in
`reserve()` + one in `settle()`/release. Recommended because it converts the race
bound from "finite but user-count-dependent" to zero; if it is NOT adopted, the
`δ_race` formula must be carried as the bound and the cap sized against it.

**Falsification test.** Deploy `def_p` whose `recordSpend` always reverts (test double):
settle N operations via real `handleOps` → assert `unrecordedSpend_p == Σ settledCost`
and the (N+1)-th operation's validation reverts once the cap check fails. Control with
a working defender: N settled operations → `unrecordedSpend_p == 0`. Funding test:
deploy a unit with `defender == address(0)` → `depositToEntryPoint` must revert.

**Residual risk.** `unrecordedSpend_p` grows monotonically between resets; a defender
bug failing every `recordSpend` halts the policy at the cap (fail-closed, correct) but
the policy stays halted until the defender is fixed AND the cap is reset (the counter
is only re-baselined at reset). That is the right failure direction (halt, not silent
undercount), with an availability cost that must be runbooked.

## 9. B-CONFIGURE — the corrected derivation (exact specification for the script)

The old derivation (`scripts/ConfigureGasPass.s.sol:86–92`, `:337–344`: "cap = funded
deposit; threshold = `globalSpendCap / spendRateWindow`"; `_defenderSettings` `:352–390`
blindly applying env values with no validation, no live-deposit read, no
`totalEscrowOutstanding` read, no `H_MIN_FLOAT` subtraction) configures exactly the
unpassable derivation the 8.5.1-D audit rejected (X-19). The 8.5.2 design listed no
script change. This section IS the script change specification. All values are COMPUTED
from live reads; env values are accepted only if they EQUAL the computed values.

```
1.  D0 := entryPoint.balanceOf(pm_p)                       // LIVE read, not env
    require(D0 > 0, "deposit first, configure second")
2.  WORST_p := (callGasLimit_p + verificationGasLimit_p + preVerificationGas_p
                + pmVerificationGasLimit_p + pmPostOpGasLimit_p) * maxFeePerGas_p
    // read from the policy's gas limits (registry/paymaster), NOT hardcoded;
    // fixture default at 1 gwei / 700k postOp floor: 0.00122 ether
3.  H_p := 10 * u_p * WORST_p  →  SUPERSEDED by R-FLOAT: H_p := (10U+1) * W'_p
    // (S3's step 3 used WORST; the coordinator corrects it to W' per R-FLOAT —
    //  see Option B Design §8. The script must use W', not WORST.)
    require(D0 > H_p, "deposit below minimum float")
4.  C_p := D0 - H_p
    require(C_p >= ceil(1.25 * W_p), "cap below degenerate floor")
5.  W_p := env GASPASS_SPEND_RATE_WINDOW (or default 3600)
    require(600 <= W_p <= 86400 && W_p % 60 == 0, "window out of bounds")
6.  T_p := floor(4 * C_p / (5 * W_p))                      // COMPUTED
    require(T_p > 0, "threshold is zero")
    if env GASPASS_SPEND_RATE_THRESHOLD exists:
        require(envThreshold == T_p, "threshold must equal floor(4C/5W)")
    if env GASPASS_GLOBAL_SPEND_CAP exists:
        require(envCap == C_p, "cap must equal D0 - H")
7.  Apply via setters (timelock-queued when owner == timelock — see below):
    def_p.setGlobalSpendCap(C_p); def_p.setSpendRateThreshold(T_p);
    def_p.setSpendRateWindow(W_p)
8.  READ BACK and assert: def_p.globalSpendCap() == C_p
    && def_p.spendRateThreshold() == T_p && def_p.spendRateWindow() == W_p
    (revert on mismatch)
9.  def_p.resetCap()  // snapshot (D0_p, S0_p, resetAt_p) (§6)
10. Assert pointerAgreement_p() == true && pm_p.owner() == timelock (B-FUND)
```

**Script-structure changes (exact).** `_preChecks` additions: assert
`pm_p.owner() == timelockAddress` (and reservation/stream owners, defender/registry
admin == timelock) — REPLACING the current `paymaster.owner() == operator` check
(`:283`), which bakes in the EOA-owner shape. Assert the operator holds
`PROPOSER_ROLE` on the timelock (not owner of the contracts). Assert
`address(defender) != address(0)` and code exists (B-R4). Assert
`pointerAgreement_p() == true` before any funding step.

**Two-phase execution (forced by Withdrawal §4.1).** When `owner == TimelockController`,
the Configure script CANNOT call owner-only setters directly. The script becomes
two-phase: PHASE 1 queues the timelock operations (proposer) and prints the operation
ids + earliest execution time; PHASE 2 (after `minDelay`, separate invocation) executes
them and runs the read-back assertions (step 8) + `resetCap()` + funding. A single-phase
script that calls the setters directly MUST revert when it detects timelock ownership —
otherwise it would silently fail or, worse, be "fixed" by transferring ownership back
to an EOA.

**Doc-comment corrections (exact lines).** `:86–92` and `:337–344`: replace "cap = funded
deposit; threshold = cap / window" with the B-CONFIGURE derivation (steps 1–6) and the
sentence "The monitor must call `evaluateAndTrip()` on its cadence; nothing calls it
automatically" is RETAINED (it is true) but must be followed by: "The hard cap (§5) and
the drain halt (§4) do NOT depend on the monitor; only the ~80% early trip does."

**Validation list (the script must reject).** Threshold `> ⌊4C/(5W)⌋`; threshold `0`;
cap `> D0 − H_p`; cap `< ⌈1.25·W⌉`; window outside `[600, 86400]` or not a multiple of
60; `D0 ≤ H_p`; defender zero/codeless; owner != timelock; `pointerAgreement_p() ==
false`. Each rejection carries its own error/reason string (no silent defaulting).

**Falsification test.** Run Configure with each violating env value above → the script
must revert with the named reason. Run with correct values → read back the three
defender parameters and the reset snapshot; assert they equal the computed values. Run
with an EOA owner → must revert ("owner must be TimelockController"). Run phase 1 with
timelock ownership → assert NO setter was called directly (the timelock queue holds the
operations); run phase 2 before delay → must revert; after delay → must succeed and
assert step 8.

**Residual risk.** The script is off-chain code; a script bug is bounded by the
on-chain checks it feeds (the setters themselves validate ranges, the funding gate
re-checks agreement, the read-back assertions catch misconfiguration). The script is
not a trust root — the chain is.

## 10. Verdicts for property (E) — proven or not

| Claim | Verdict | Basis |
|---|---|---|
| SETTLED basis + M-A + α=4/5 math | PROVEN | Independent recomputation §2 (exact trip point, true-spend 72.7/78.7/79.9%, strict `>` correct). The 8.5.2 math survives; its prose does not. |
| Corrected threshold formula + test spec | PROVEN (as specified) | §2 gives the exact formula, the exact boundary test, and the normalisation coupling. Conditional on the test being run (specified, not run — design-only phase). |
| Reverted-`postOp` visibility analysis | PROVEN | §3 distinguishes settled/target-reverted (visible) from `postOp`-reverted (invisible) with code citations. |
| B-DRAIN halt | PROVEN (as specified, unit level) | §4 identity + masking bound. Conditional on: (a) `IN_p`/`OUT_p` counters shipping; (b) the masking bound accepted as a delay, not a bypass; (c) integration testing once a real-`handleOps` `postOp`-revert trigger is found (O-E1). |
| On-chain vs monitor split | PROVEN (as stated) | §5 with two falsification tests. The "automatic trigger" claim is made ONLY for the cap, the drain halt, and B-STALE — each names the calling contract, the call site, and the cost. |
| Cap reset defined; window bounds enforced; Configure derivation fixed | PROVEN (as specified) | §6 (snapshot triple + reset procedure) and §9 (exact 10-step derivation + rejection list + two-phase script). Conditional on the script change shipping. |
| `recordSpend` undercount bounded | PROVEN (as specified) | §8: bound + B-U-COUNTER + `δ_race` (or 0 with B-CAP-RESERVE). Conditional on the counter + funding-time defender check shipping. |
| Gas projections for B | NOT PROVEN (projections) | See Gas Analysis §2 — subtractions from A-P measurements, not measurements. A B G-8 equivalent must run before implementation (O-E2). |
