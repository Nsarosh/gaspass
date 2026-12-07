# Phase 8.5.3-B — B-C14 Exhaustive Transition Inventory

> Adopted sergeant report (Sergeant 2) of the Phase 8.5.3-B Independent Accounting Re-Audit. Coordinator synthesis: `PHASE_8_5_3B_ACCOUNTING_REAUDIT.md`. READ-ONLY audit; no code modified.

# Phase 8.5.3-B — Sergeant 2: B-C14 Exhaustive Transition Audit (Task 2)

**Status:** DRAFT for coordinator synthesis. READ-ONLY audit — no code changed, no deployment, no transaction, no key, no PHRS.
**Scope:** Option B design, commit `6580af5` (8 docs), audited against the ACTUAL code at HEAD `d1a56ee`
(`contracts/GasPassPaymaster.sol` 2,514 lines, `contracts/GasPassRegistry.sol` 889,
`contracts/SponsorshipReservation.sol` 935, `contracts/SelfDefendingController.sol` 729,
`contracts/GasStreamController.sol` 532, `contracts/GasPassNFT.sol` 283, `contracts/TrustRegistry.sol` 462,
`contracts/SponsorshipPolicy.sol` 244) and the canonical EntryPoint v0.7.0 in
`sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` (package version 0.7.0)
plus `StakeManager.sol`.
**Method:** the transition set was enumerated INDEPENDENTLY from (a) every external/state-changing
function in the six unit contracts + registry + NFT + EntryPoint/StakeManager, (b) every mechanism
named in the eight 8.5.3 design docs, and (c) every EntryPoint-side effect on the unit's balances.
The §2 table of `PHASE_8_5_3_ACCOUNTING_PROOF.md` was used only as the CHECK TARGET, never as the
enumeration source. Missing evidence is recorded as NOT PROVEN, never as a pass.
**Notation:** `D_p` EntryPoint deposit of `pm_p`; `E_p` escrow ledger (B-LEDGER, specified-only —
see §7); `F_p = D_p − E_p`; `R_p` outstanding reservations (code: `_reservedByPolicy[p]`,
`SponsorshipReservation.sol:322`); `R*_p = R_p` + in-flight worst-case cost; `Ψ_p = F_p − R*_p`;
`W′` = 0.001309 ether (1,309,000 gas); `WORST` = 0.00122 ether; `H_p = (10U+1)·W′`;
`H_MIN_FLOAT_p = 10·W′` = 0.01309 ether. `S_p` = defender settled spend since last reset;
`C_p` = defender cap; `SHORT_p` = B-DRAIN unattributed drain (Defender §4).

## 0. The §2 table under test (Accounting Proof §2, reproduced)

| # | §2 row | Stated effect |
|---|---|---|
| R1 | `reserve(amount)` | `R_p += amount`; gate `amount ≤ F_p − R_p` (and `≤ E_p − R_p`) |
| R2 | `settle(w)` (success) | `E_p -= w`, `F_p += w`, `R_p -= w`; "`F_p − R_p` increases by `w − w = 0` net; `Ψ_p` preserved" |
| R3 | `settle` with reverted `postOp` | `E_p` unchanged, `F_p -= ΔD_p ≤ W′`, `R_p -= w`; "`Ψ_p` decreases by at most `W′ − w`" |
| R4 | `release()` | `R_p -= amount` |
| R5 | `markFailed()` | `R_p -= amount`; no deposit charge |
| R6 | `creditEscrowFromFloat(amount)` | `E_p += amount`, `F_p -= amount`; gate `amount ≤ F_p − R_p − H_MIN_FLOAT_p` |
| R7 | `withdrawFromEntryPoint(amount)` | `D_p -= amount`, `F_p -= amount`; combined gate §5 |
| R8 | `creditFloat` (top-up) | `F_p += amount` |
| R9 | Validation of a new op (in-flight) | `R*_p` grows by `w_i ≤ W′`; gate `F_p − R_p ≥ w_i` |

Nine rows. B-C14 (Accounting Proof §10) claims: "**No transition outside the §2 table exists
in the shipped code**". Verdict: **DISPROVEN** — see §4.

## 1. Transition inventory (independent enumeration)

Each entry carries all 7 required fields: before-state; preconditions; exact state changes;
after-state; accounting equation; invariant-preservation proof; falsification test.
Verdict per entry: PASS = the design's accounting for this transition is correct and complete
as specified; FAIL = wrong as specified; NOT PROVEN = outside the §2 table / unspecified /
unmeasured, so no proof exists that it preserves the invariants.
`§2?` = whether the §2 table contains this transition (Yes / No / Partial).

### Group A — Funding / deposit

**T-01 `depositToEntryPoint(amount)` (paymaster funding entry)** — §2? Partial (is §2 R8, "creditFloat")
- Before: paymaster native balance `B ≥ amount`; `D_p`, `E_p`, `R_p` arbitrary; unit unfunded or funded.
- Preconditions: caller is paymaster owner (`GasPassPaymaster.sol:966`, `onlyOwner`); `amount ≤ B`.
  DESIGN adds B-FUND gates (Withdrawal §4: `pointerAgreement_p()`, owner == timelock, defender
  non-zero + code, `D_p > H_p` after funding, B-R1c exclusion check) — NONE of these exist in code.
- State changes: `entryPoint.depositTo{value: amount}(address(this))` → `D_p += amount`
  (`StakeManager.sol:63-66`); `DepositFunded` event.
- After: `F_p += amount` (since `E_p` unchanged); `Ψ_p` increases by `amount`.
- Accounting equation: `ΔD_p = +amount`, `ΔE_p = 0`, `ΔF_p = +amount`, `ΔR_p = 0`,
  `ΔΨ_p = +amount`.
- Invariant proof: increases `Ψ_p`; cannot break B-1/B-2/B-3. It CAN break the B-FUND safety
  properties if the gates are absent (a miswired unit can hold a deposit), but that is a
  wiring property, not an accounting one.
- Falsification test: deploy a unit with EOA owner / zero defender / false `pointerAgreement_p()`;
  call `depositToEntryPoint` → per Withdrawal §4 must revert; in current code it SUCCEEDS
  (code has no gates) — the test falsifies the design's "no miswired unit can be funded" claim
  as implemented, and proves B-FUND is specified-only.
- Verdict: **NOT PROVEN** (B-FUND gates specified, not in code; §2 R8 names no entry point and
  no gate, so the funding path that actually exists is ungated).

**T-02 Direct `EntryPoint.depositTo(pm_p)` by ANY address (permissionless top-up)** — §2? No
- Before: `D_p` arbitrary; caller is any address (not the paymaster owner, not the sponsor).
- Preconditions: none — `depositTo` is `public payable` with no access control
  (`StakeManager.sol:63`: `function depositTo(address account) public virtual payable`).
- State changes: `D_p += msg.value`; `IN_p` (B-DRAIN counter, Defender §4) does NOT move —
  the paymaster never sees the call.
- After: `F_p += msg.value`; `Ψ_p` increases by `msg.value`.
- Accounting equation: `ΔD_p = +msg.value`, `ΔE_p = 0`, `ΔF_p = +msg.value`, `ΔΨ_p = +msg.value`.
  B-DRAIN identity breaks: expected balance `D0_p + IN_p − OUT_p − S_p` does NOT include this
  credit, so `SHORT_p = max(0, expected − actual)` is UNDERSTATED by `msg.value` — a direct
  top-up masks a reverted drain of equal size.
- Invariant proof: `Ψ_p` increases, so B-1 is preserved. But B-FUND ("no miswired unit can be
  funded", Withdrawal §4) is FALSE as a system property: any miswired/EOA-owned/zero-defender
  unit can hold a deposit via this path, bypassing every B-FUND clause. And B-DRAIN's
  completeness (Open Risks handoff item 4: "find a deposit movement that IN/OUT/S fail to
  capture") is falsified by this transition.
- Falsification test: from an arbitrary EOA, call `entryPoint.depositTo(pm_p)` with 1 wei on a
  unit that never passed B-FUND → `D_p` increases, funding succeeds, `IN_p` unchanged.
  Then drive a reverted-`postOp` drain of 1 wei → `SHORT_p` stays 0 (masked).
- Verdict: **FAIL** (counterexample to B-C14 in the accounting scope: a `D_p`-moving transition
  outside §2; and it breaks both B-FUND and the B-DRAIN identity as specified).

**T-03 `creditEscrowFromFloat(amount)` (escrow credit from float)** — §2? Yes (R6)
- Before: `F_p`, `E_p`, `R_p` arbitrary; `E_p` is the B-LEDGER single-balance ledger.
- Preconditions: §2 gate `amount ≤ F_p − R_p − H_MIN_FLOAT_p`; §5 combined gate
  `amount ≤ min(F_p − R_p, D_p − R_p − H_p)`. THE TWO GATES CONTRADICT (see Y-2): §2 preserves
  the minimum `H_MIN_FLOAT_p = 10·W′`, §5 preserves the target `H_p = (10U+1)·W′`.
  FUNCTION DOES NOT EXIST in code (zero hits for `creditEscrowFromFloat` in `contracts/`,
  `scripts/`); the 8.5.2 review already recorded the analogous gate missing (D-1, O-B-3).
- State changes (as specified): `E_p += amount`, `F_p -= amount`; `D_p` unchanged.
- After: `Ψ_p` falls by `amount`; `D_p` unchanged.
- Accounting equation: `ΔD_p = 0`, `ΔE_p = +amount`, `ΔF_p = −amount`, `ΔΨ_p = −amount`.
  B-DRAIN side effect: Defender §4 defines `IN_p` as "top-ups + escrow credits" — but this
  transition does NOT change `D_p`, so counting it in `IN_p` OVERSTATES the expected deposit
  and fabricates a false `SHORT_p` (false drain signal → false halt). The `IN_p` definition
  is wrong for B-LEDGER (see Y-3).
- Invariant proof: preserved IFF the gate holds (either version); with §2's gate,
  `Ψ_p ≥ H_MIN_FLOAT_p ≥ 0` after; with §5's gate, `F_p − R_p ≥ H_p` after. The proof cannot
  be completed until the gate contradiction is resolved.
- Falsification test: set `F_p − R_p = H_MIN_FLOAT_p + 1 wei`; credit `1 wei` → must succeed
  under §2's gate but the same credit must be judged against `H_p` under §5 (fails if
  `H_p > H_MIN_FLOAT_p + 1 wei`). The two sections give opposite answers for the same call.
- Verdict: **FAIL** (gate contradiction between §2 and §5; `IN_p` definition error; function
  does not exist in code).

**T-04 `receive()` — native PHRS sent directly to the paymaster** — §2? No
- Before: paymaster native balance `B`; `D_p`, `E_p`, `R_p` arbitrary.
- Preconditions: none — `receive() external payable {}` (`GasPassPaymaster.sol:815`); any
  address can send any amount.
- State changes: `B += msg.value`; `D_p`, `E_p`, `R_p` unchanged. The funds sit in the
  paymaster's raw balance, outside every ledger the design models.
- After: `Ψ_p` unchanged; `B` increased by an unaccounted amount.
- Accounting equation: `ΔD_p = 0`, `ΔE_p = 0`, `ΔF_p = 0`, `ΔR_p = 0`, `ΔB = +msg.value`.
- Invariant proof: `Ψ_p` unaffected. But the funds are reachable only via T-24
  (`withdrawNative`, arbitrary `to`, ungated) — an unmodelled value store with an unmodelled
  value-out path. The 8.5.2 review §1.3 (eq. 10) already noted `receive()` "changes neither
  ledger nor deposit" — true, and exactly why the §2 table's claim of completeness fails:
  a state-changing transition on the unit's balances exists outside the table.
- Falsification test: send 1 wei to `pm_p` directly → `B` increases, no ledger moves, no
  event, no gate. Then `withdrawNative(attacker, 1 wei)` (T-24) removes it.
- Verdict: **NOT PROVEN** (no accounting effect, but a literal counterexample to B-C14 and
  the entry point of the unmodelled native-balance store).

### Group B — Reservation lifecycle (`res_p`; `R_p = _reservedByPolicy[p]`, `SponsorshipReservation.sol:322`)

**T-05 `reserve(userOpHash, policyId, user, amount, streamId, expiresAt)`** — §2? Yes (R1)
- Before: reservation `None` for `userOpHash`; policy active; quota available.
- Preconditions: caller is an authorized reserver or the user (`onlyReserverOrSelf`,
  `SponsorshipReservation.sol:490`); no duplicate hash; `amount > 0`; `expiresAt` in future
  and within `MAX_RESERVATION_TTL`; policy active; `amount ≤ maxSpendPerTx`; stream ownership,
  quota (`_availableForReservation`), budget/daily, live-count ≤ 10 per (policy, user)
  (`SponsorshipReservation.sol:490-563`). NOTE: code has NO float gate (`amount ≤ F_p − R_p`)
  and NO escrow gate (`amount ≤ E_p − R_p`) — the §2 R1 gate is specified-only. Code gates
  on QUOTA (registry `getRemainingQuota` + stream accrued), not on `D_p`/`E_p`/`F_p`.
- State changes: `_reservedByUser += amount`, `_reservedByPolicy += amount` (`R_p += amount`),
  `_liveReservationCount += 1`; status `Pending` (NOT `Reserved` — see T-06).
- After: `R_p` increased by `amount`; `Ψ_p` falls by `amount` (if the gate held, `Ψ_p ≥ 0`).
- Accounting equation: `ΔR_p = +amount`, `ΔD_p = 0`, `ΔE_p = 0`, `ΔΨ_p = −amount`.
  B-CAP-RESERVE (Defender §8, RECOMMENDED): `capCommitted_p += w_i` — an additional state
  change the §2 row omits entirely.
- Invariant proof: preserved IFF the §2 float/escrow gate is enforced in `reserve()`; in code
  it is not, so a reservation can be created against quota that exceeds the live float
  (quota and float are different ledgers: quota is `sponsorBudget`/caps, float is `D_p − E_p`).
  The design's induction assumes the gate; the code does not implement it.
- Falsification test: fund `D_p` to exactly `H_MIN_FLOAT_p`, set a large `sponsorBudget`;
  `reserve(W′)` twice → second call must revert under the §2 gate (`F_p − R_p < W′`);
  in code it succeeds (quota check only).
- Verdict: **NOT PROVEN** (gate specified, absent from code; `capCommitted_p` side effect
  omitted from the §2 row).

**T-06 `markValidated(userOpHash)` (Pending → Reserved)** — §2? No
- Before: reservation status `Pending`.
- Preconditions: caller is an authorized reserver (`SponsorshipReservation.sol:565-572`);
  status is `Pending`. NOTE: reserver-only — the 8.5.2 review §2.1 (X-11) already recorded
  that the M1 user-callable path is a proposed change, not code.
- State changes: status `Pending → Reserved` ONLY. Amounts unchanged (code comment:
  "it does NOT change the committed amount", `SponsorshipReservation.sol:565-577`).
- After: `R_p` unchanged; `Ψ_p` unchanged.
- Accounting equation: `ΔR_p = 0`, `ΔD_p = 0`, `ΔE_p = 0`, `ΔΨ_p = 0`.
- Invariant proof: no amount moves, so B-1/B-2/B-3 are preserved trivially. `settle()` accepts
  `Pending` too (`SponsorshipReservation.sol:659-663`), so this transition is not even on
  the settlement path — it is pure monitor bookkeeping.
- Falsification test: `reserve()` then `settle()` without `markValidated()` → must still settle
  (code allows it); assert `R_p` identical with/without the `markValidated()` step.
- Verdict: **PASS** (accounting-neutral; but a literal counterexample to B-C14 — a
  state-changing transition outside §2).

**T-07 `release(userOpHash)`** — §2? Yes (R4)
- Before: status `Pending` or `Reserved`.
- Preconditions: caller is a reserver or the reservation's own user
  (`SponsorshipReservation.sol:578-598`).
- State changes: `_release()` (`SponsorshipReservation.sol:927-935`): `_reservedByUser -=
  reservedAmount`, `_reservedByPolicy -= reservedAmount` (`R_p -= reservedAmount`, the FULL
  committed amount, not a settled cost), `_liveReservationCount -= 1`, status `Released`,
  `releasedAmount = reservedAmount`.
- After: `R_p` falls by the full `reservedAmount`; `Ψ_p` increases by `reservedAmount`.
- Accounting equation: `ΔR_p = −reservedAmount`, `ΔΨ_p = +reservedAmount`.
  B-CAP-RESERVE: `capCommitted_p -= w_i` is specified ("`settle()`/release decrements it",
  Defender §8) but the decrement amount (reserved vs settled) and the expiry/markFailed
  cases are unspecified (see T-09/T-10).
- Invariant proof: `Ψ_p` increases; preserved. Release is not a grief vector (freeing float
  helps others) — Reservation §4.
- Falsification test: reserve `a`, release, then `reserve(a)` again → must succeed (no
  stranded `R_p`); assert `_reservedByPolicy` returns to its prior value.
- Verdict: **PASS** (equation correct as stated for this row; the §2 row's `R_p -= amount`
  matches the code's full-amount release).

**T-08 `releaseAll(userOpHashes[])` (batch release)** — §2? No (distinct entry point)
- Before: each hash status `Pending`/`Reserved`, caller is reserver or the owning user.
- Preconditions: EVERY hash must be live and caller-authorized, else the WHOLE call reverts
  (fail-closed, no partial release) (`SponsorshipReservation.sol:600-616`).
- State changes: `_release()` per hash (same as T-07, × N); all-or-nothing atomicity.
- After: `R_p` falls by Σ `reservedAmount`; `Ψ_p` increases by the same.
- Accounting equation: `ΔR_p = −Σ reservedAmount_i`, `ΔΨ_p = +Σ reservedAmount_i`.
- Invariant proof: same as T-07 per element; atomicity means no partial state — preserved.
- Falsification test: batch `[liveHash, deadHash]` → whole call must revert and `R_p`
  must be unchanged; batch of N live hashes → `R_p` falls by exactly the sum.
- Verdict: **PASS** (accounting-equivalent to T-07; but a distinct transition outside §2,
  so a literal B-C14 counterexample).

**T-09 `releaseExpired(userOpHash)` (permissionless expiry sweep)** — §2? No
- Before: status `Pending`/`Reserved` and `block.timestamp > expiresAt`.
- Preconditions: NONE on caller — permissionless, anyone may sweep
  (`SponsorshipReservation.sol:618-632`); reverts before expiry.
- State changes: `_release()` (same as T-07): `R_p -= reservedAmount`, status `Released`
  (reason `Expired`).
- After: `R_p` falls by `reservedAmount`; `Ψ_p` increases.
- Accounting equation: `ΔR_p = −reservedAmount`, `ΔΨ_p = +reservedAmount`.
  B-CAP-RESERVE: the design never states whether expiry decrements `capCommitted_p`. If it
  does not, every expired reservation STRANDS `w_i` in `capCommitted_p` forever and the cap
  ledger strangles admissions (fail-closed liveness bug; Open Risks handoff item 8 names
  exactly this strand risk for `capCommitted_p`).
- Invariant proof: `Ψ_p` increases — preserved for B-1. But the §2 table has NO expiry row:
  Reservation §4 says expiry decreases `R_p` "lazy expiry at next interaction, or
  `markFailed()`" — in code there is no lazy expiry; the ONLY expiry transition is this
  explicit permissionless call. A reservation whose expiry passes but which nobody sweeps
  keeps its `R_p` indefinitely (conservative overstatement, O-B-9) — the design's claim
  that "expiry clears the lock without action" (Accounting §9) is FALSE: it clears only
  when someone pays gas to call `releaseExpired`.
- Falsification test: reserve with 1 h TTL, warp past expiry, do NOT call `releaseExpired`,
  then `reserve()` for the same amount → must revert (stranded `R_p` blocks it), proving
  expiry is not automatic. Then call `releaseExpired` → `reserve()` succeeds.
- Verdict: **NOT PROVEN** (B-1 preserved, but the §2 table omits the only expiry transition,
  the "expiry clears without action" claim is false, and the `capCommitted_p` interaction
  is unspecified).

**T-10 `markFailed(userOpHash, reason)`** — §2? Yes (R5)
- Before: status `Pending`/`Reserved`.
- Preconditions: caller is a reserver (`SponsorshipReservation.sol:634-645`); NO on-chain
  signal for "validation failed" — the reserver observes failure off-chain (paymaster header
  decision 6). NOTE: code accepts `Reserved` too — the 8.5.2 review §2.1 recorded that M1
  Check 2 should block `markFailed` for `Reserved` and that the hole is real in current code.
- State changes: `_reservedByUser -= reservedAmount`, `_reservedByPolicy -= reservedAmount`,
  `_liveReservationCount -= 1`, status `Failed`.
- After: `R_p` falls by `reservedAmount`; `Ψ_p` increases; no deposit charge.
- Accounting equation: `ΔR_p = −reservedAmount`, `ΔD_p = 0`, `ΔΨ_p = +reservedAmount`.
- Invariant proof: `Ψ_p` increases — preserved. BUT the §2 table's R3 row (reverted postOp)
  ALSO claims `R_p -= w` for the same reservation (see T-16): if both are applied, `R_p`
  is decremented twice for one reservation (double-count, Y-5). The correct model is:
  the revert row decrements NOTHING, and this row (or T-07/T-09) decrements the full amount
  later. As specified, R3 + R5 double-count.
- Falsification test: reserve `a`, markFailed, assert `_reservedByPolicy` falls by exactly
  `a` once; then attempt a second `markFailed` on the same hash → must revert (terminal
  status), proving no double decrement is reachable via this path alone — the double-count
  lives in the DESIGN's R3+R5 combination, not in this function.
- Verdict: **PASS** (this row is correct on its own; the failure is the R3+R5 combination).

**T-11 `settle(userOpHash, settledAmount)` (reservation reconciliation, paymaster-only, inside `postOp`)** — §2? Partial (is §2 R2, but R2 mis-states it — see below)
- Before: status `Pending`/`Reserved`; called from `postOp` after stream debit + registry record
  (`GasPassPaymaster.sol:1916-1936`, best-effort try/catch).
- Preconditions: caller is `pm_p` (`onlyPaymaster`); stream not cancelled (R-1 defence in depth,
  `SponsorshipReservation.sol:659-695`).
- State changes: `_reservedByUser -= reservedAmount`, `_reservedByPolicy -= reservedAmount`
  (FULL committed amount), `_liveReservationCount -= 1`; `settledAmount`, `releasedAmount =
  reservedAmount − settledAmount` (or 0), `shortfall = settledAmount − reservedAmount` (or 0)
  recorded; status `Settled`.
- After: `R_p` falls by the FULL `reservedAmount` — NOT by `w` (settled cost) as §2 R2 states.
  The residual `reservedAmount − settledAmount` is FREED back (released), it is not "spent".
- Accounting equation (correct): `ΔR_p = −reservedAmount`, `ΔE_p = −w` (design's escrow debit,
  specified-only), `ΔD_p = −ΔD` (EntryPoint charge, see T-14),
  `ΔF_p = −ΔD + w`, `ΔΨ_p = +reservedAmount − (ΔD − w)`.
  §2 R2's stated equation (`E_p -= w`, `F_p += w`, `R_p -= w`, "`F_p − R_p` increases by
  `w − w = 0`") is wrong in THREE ways: (i) `F_p += w` is false as a final-state claim —
  with `ΔD = w`, `F_p` is UNCHANGED (`F_p' = (D−w) − (E−w) = F_p`); with `ΔD ≠ w` (frame +
  10% penalty + postOp-gas delta, always non-zero in practice) `F_p` FALLS by `ΔD − w`;
  (ii) `R_p -= w` is false — code releases the full `reservedAmount`; (iii) "`w − w = 0`" is
  arithmetically wrong under its own premises (`F_p += w` and `R_p -= w` give
  `Δ(F_p − R_p) = +2w`, not 0). The correct final-state delta is
  `Δ(F_p − R_p) = reservedAmount − (ΔD − w)`, which is `≥ 0` only if the reserve
  over-covers the frame+penalty leak — a quantitative claim the design never proves
  (Gas Analysis §1 bounds the penalty inside `W′` per op, but never proves
  `reservedAmount ≥ ΔD − w` for the settle row; the reserve is an over-record per
  `GasPassPaymaster.sol:1855-1865`, yet the frame + 10% penalty are NOT in the reserve).
- Invariant proof: B-1 is preserved IFF `reservedAmount ≥ ΔD − w` for every settled op, i.e.
  IFF the float rule + the reserve over-cover jointly absorb the per-op leak. The §2 row's
  "proof" (`Ψ_p` preserved, net 0) does not establish this — it asserts a false equation.
  The stream split (T-61) makes it worse: for stream-backed ops the escrow debit is only
  `basePortion`, so `ΔF_p = −ΔD + basePortion` and the float absorbs the ENTIRE
  `streamPortion` per op — the §2 row omits streams entirely.
- Falsification test: reserve `a = W′`, settle an op with `settledCost w < a` and a stream
  portion `> 0`; assert `R_p` falls by `a` (not `w`) and `F_p` falls by `ΔD − basePortion`
  (not "rises by `w`"). Any reading matching §2 R2's equation falsifies the row.
- Verdict: **FAIL** (§2 R2 mis-specified: wrong `F_p` direction, wrong `R_p` decrement,
  wrong arithmetic, stream split omitted, frame/penalty leak omitted).

**T-12 `settle()` FAILS inside `postOp` (best-effort catch → `ReservationSettleFailed`)** — §2? No
- Before: `postOp` running, `reservation.settle()` reverts (reservation released/failed
  concurrently, or ledger misbehaviour) (`GasPassPaymaster.sol:1916-1936`).
- Preconditions: the `try reservation.settle(...) {} catch` swallows the revert and emits
  `ReservationSettleFailed`; `postOp` does NOT revert.
- State changes: NONE in the reservation contract (the revert rolls back `settle()`'s own
  frame); the spend is ALREADY recorded in the registry/defender ledgers; the reservation
  stays `Pending`/`Reserved` with its `R_p` intact.
- After: deposit charged `ΔD`, escrow debited `w` (design), but `R_p` NOT decremented —
  the reservation is stranded until T-07/T-09/T-10.
- Accounting equation: `ΔD_p = −ΔD`, `ΔE_p = −w`, `ΔF_p = −ΔD + w`, `ΔR_p = 0`,
  `ΔΨ_p = −(ΔD − w)` (a DECREASE — the only settle outcome where `Ψ_p` falls).
- Invariant proof: `Ψ_p` falls by the frame/penalty leak with NO offsetting reservation
  release. Bounded by `W′` per op (I-FRAME) and by the float rule — but the §2 table has
  NO row for it, so the induction's claim "every transition is in the table" misses a
  `Ψ_p`-decreasing settle outcome. The design's own comment ("the spend stays recorded...
  the reservation stays terminal, and monitoring reconciles") admits the reservation is
  NOT terminal — it stays live.
- Falsification test: settle an op whose reservation was concurrently released; assert
  `ReservationSettleFailed` is emitted, `R_p` is unchanged, and `Ψ_p` fell by `ΔD − w`.
- Verdict: **NOT PROVEN** (a `Ψ_p`-decreasing transition outside §2; the §2 R2 row assumes
  settle always succeeds).

### Group C — UserOperation lifecycle (EntryPoint `handleOps` + paymaster `postOp`)

**T-13 Validation of a new op (in-flight; prefund debited at validation)** — §2? Yes (R9) but mis-specified
- Before: live `Reserved` reservation for `w_i ≤ W′`; `D_p`, `E_p`, `R_p` arbitrary.
- Preconditions: `validatePaymasterUserOp` passes all 11 checks
  (`GasPassPaymaster.sol:1261`; reservation check `_requireReservationIfMandatory`,
  `:2258-2280`; `_isAllowedTarget`, `:2191-2200`); EntryPoint requires `D_p ≥ prefund`
  (AA31) and debits it BEFORE calling validation.
- State changes (EntryPoint-side, verified in code): `_validatePaymasterPrepayment`
  does `paymasterInfo.deposit = deposit - requiredPreFund` (`EntryPoint.sol:536-537`)
  BEFORE `validatePaymasterUserOp` is called. So DURING the validation→settlement window:
  `D_p` is already down by `prefund` (≈ `w_i`) AND the reservation is still live in `R_p`
  AND `R*_p` adds `w_i` a third time. Paymaster-side validation itself writes NO state
  (view-only checks; `recordAttempt` is in `postOp`, not validation — header decision 6,
  `GasPassPaymaster.sol:191`).
- After (window): `F_p' = F_p − prefund`, `R*_p' = R_p + w_i`.
- Accounting equation: `ΔF_p = −prefund`, `ΔR*_p = +w_i`, `ΔΨ_p = −(prefund + w_i) ≈ −2·w_i`.
  §2 R9 states ONLY "`R*_p` grows by `w_i`" and omits the `F_p -= prefund` term entirely.
  Its gate ("`F_p − R_p ≥ w_i`") names no enforcement site: paymaster validation does not
  read `D_p`; the actual on-chain gate is AA31 (`D_p ≥ prefund`), which is WEAKER (it does
  not account for `E_p` or `R_p`). The reserve gate (prior tx, T-05) is what actually
  bounds the exposure.
- Invariant proof: Theorem B-1 states "`Ψ_p ≥ 0` AT ALL TIMES". That is FALSE as stated:
  with a tight float (`F_p − R_p = 0` after a max-size reserve), mid-bundle `Ψ_p` reads
  `−(prefund + w_i) ≈ −2·w_i < 0` — the prefund debit and the reservation double-count the
  same op, and `R*` counts it a third time. The dip is TRANSIENT (the unused prefund is
  refunded in `_postExecution`, `EntryPoint.sol:743-747`) and no funds are lost, but the
  invariant as STATED (all times, live `D_p`) does not hold mid-bundle. The honest
  statement is "at transaction boundaries" (which is what the §2 falsification test
  actually checks: "assert `Ψ_p ≥ 0` after every transaction"). The design's induction
  never models the prefund debit, so the proof does not cover the window it claims to.
- Falsification test: fund a policy so `F_p − R_p = 0` after one max-size reserve; submit
  the op in a bundle and have a second op's validation (same bundle) read live `D_p` /
  compute `Ψ_p` → it reads negative mid-bundle, proving the "at all times" claim false
  (while the end-of-tx reading is `≥ 0`).
- Verdict: **FAIL** (§2 R9 omits the prefund debit; Theorem B-1's "at all times" is
  overstated; the stated gate has no enforcement site and the real gate (AA31) is weaker).

**T-14 Successful `postOp` / settle(w) — opSucceeded mode** — §2? Yes (R2); the accounting is T-11's
- Before: op executed successfully; `postOp(opSucceeded, ctx, actualGasCost, feePerGas)` called
  by EntryPoint with `paymasterPostOpGasLimit` gas (`GasPassPaymaster.sol:1824`; EntryPoint
  `_postExecution`, `EntryPoint.sol:685-752`).
- Preconditions: `msg.sender == entryPoint`; `settled[userOpHash]` false (idempotency mark,
  `:1840-1841`); stream debit succeeds (`_debitStream`, `:2017-2074`).
- State changes: `settled[userOpHash] = true`; `settledCost = actualGasCost +
  postOpGasReserveCost` (`:1866-1870`); stream debit `spendFromStream(streamPortion)` (T-61);
  `registry.recordSpend(policyId, user, basePortion)` (T-55); `registry.recordStreamDailySpend`
  if `streamPortion > 0`; `reservation.settle(userOpHash, settledCost)` (T-11, best-effort);
  `defender.recordSpend(policyId, user, settledCost)` + `defender.recordAttempt(...)` (T-25/27,
  best-effort); `_detectRevocation` (read-only); `SpendSettled` event. EntryPoint then charges
  `ΔD = min(actualGasCost_total, prefund)` and refunds `prefund − ΔD`
  (`EntryPoint.sol:730-747`).
- After: see T-11's corrected equation. `ΔΨ_p = +reservedAmount − (ΔD − w)` for the
  base-only case; `ΔΨ_p = +reservedAmount − (ΔD − basePortion)` for stream-backed ops.
- Accounting equation: `ΔD_p = −ΔD`, `ΔE_p = −w` (base-only) or `−basePortion` (stream),
  `ΔR_p = −reservedAmount`. §2 R2's equation is wrong as shown in T-11.
- Invariant proof: preserved IFF `reservedAmount ≥ ΔD − w` (base) / `reservedAmount ≥
  ΔD − basePortion` (stream) for every op. The design never proves this; it asserts the
  false R2 equation instead. The bound is plausible (reserve is an over-record,
  `GasPassPaymaster.sol:1855-1865`; Gas Analysis §1 bounds the penalty inside `W′`) but
  UNPROVEN for the settle row — the row's own proof is the false equation.
- Falsification test: same as T-11, plus a stream-backed op with `streamPortion` close to
  `settledCost`: assert `F_p` falls by `ΔD − basePortion` (≈ `streamPortion` + frame +
  penalty), contradicting §2 R2's "`F_p += w`".
- Verdict: **FAIL** (same mis-specification as T-11; the settle row is the load-bearing row
  of the whole induction and it is wrong).

**T-15 Target-reverted op (`opReverted` mode, `postOp` runs)** — §2? No (not distinguished)
- Before: the user's target call reverted; EntryPoint calls `postOp(opReverted, ...)`
  (the op is included, `success = false`).
- Preconditions: same as T-14; additionally `defender.recordFailure(policyId)` is attempted
  (`GasPassPaymaster.sol:1969-1974`).
- State changes: IDENTICAL accounting to T-14 (full `settledCost` recorded in registry +
  defender; reservation settled; stream debited). The §2 table has no `opReverted` row —
  its R2 "settle(w) (success)" is presumably meant to cover it, but the mode matters:
  `recordFailure` feeds `getFailureRate`, and the EntryPoint charge for an `opReverted` op
  includes the reverted target call's gas (which can be up to `callGasLimit`).
- After / equation / proof: same as T-14 (including the same R2 mis-specification).
- Falsification test: submit an op whose target reverts with a large `callGasLimit`;
  assert `S_p` increases by the FULL charge (Defender §3 table, row 2: visible to `S_p`)
  and the accounting matches T-14, not R3 (reverted `postOp`).
- Verdict: **NOT PROVEN** (accounting identical to T-14 so it inherits T-14's FAIL, but the
  §2 table does not distinguish the mode at all — a reader of §2 cannot tell whether R2
  or R3 applies to a target-reverted op).

**T-16 Reverted `postOp` (`postOpReverted` cleanup; deposit charged, escrow debit rolled back)** — §2? Yes (R3) but mis-specified
- Before: `postOp` reverted in its first attempt (e.g. `_debitStream` reverts
  `StreamDebitFailed` on a paused/cancelled stream, or any revert inside `postOp`).
- Preconditions: EntryPoint catches the revert and reverts `PostOpReverted(reason)`
  (`EntryPoint.sol:707-712`); the outer frame catches it and calls `_postExecution`
  with mode `postOpReverted` (`EntryPoint.sol:118-151`), where the `postOp` call is SKIPPED
  (`EntryPoint.sol:704-706`: `if (mode != postOpReverted)`).
- State changes (in the reverting tx): the ENTIRE first `postOp` frame rolls back —
  including the `settled[userOpHash] = true` mark (`GasPassPaymaster.sol:1840-1841`; 8.5.2
  review §1.3 eq. 2), the escrow debit, the reservation `settle()`, and all
  `recordSpend` calls. The EntryPoint then charges `ΔD = min(actualGas, prefund)` from
  `D_p`, where `actualGas` includes the failed `postOp` attempt's gas + the
  `PostOpRevertReason` event emission + the 10% unused-execution-gas penalty
  (`EntryPoint.sol:720-735`). The nonce IS consumed in the outer frame
  (`EntryPoint.sol:650`), so the charge is permanent and unrepeatable.
- After: `D_p -= ΔD ≤ prefund ≤ W′` (I-FRAME); `E_p` UNCHANGED; `R_p` UNCHANGED in this tx —
  the reservation stays `Pending`/`Reserved` until T-07/T-09/T-10 releases it later.
- Accounting equation (correct): `ΔD_p = −ΔD`, `ΔE_p = 0`, `ΔF_p = −ΔD`, `ΔR_p = 0`,
  `ΔΨ_p = −ΔD ≤ W′`.
  §2 R3 states "`R_p -= w`" — FALSE in the reverting transaction (the release rolled back).
  Its preservation claim ("`Ψ_p` decreases by at most `W′ − w`") UNDERSTATES the drop: the
  actual drop is the full `ΔD` (up to `W′`), not `ΔD − w`. The bound still holds via the
  minimum-float rule (`H_MIN_FLOAT_p = 10·W′` covers one worst-case revert), but the
  equation is wrong. AND: if R3's `R_p -= w` is combined with the later T-10 `markFailed`
  (`R_p -= reservedAmount`), `R_p` is decremented TWICE for one reservation (Y-5) —
  understating live reservations and OVERSTATING `Ψ_p`, i.e. over-admission.
- Invariant proof: B-1 holds for this transition alone iff the float held `≥ W′` headroom
  (minimum-float rule, Accounting §7) — that part is sound. B-3 holds (charge lands on
  `D_p` only). The failure is the row's equation and its interaction with the release rows.
- Falsification test: fund to exactly `H_MIN_FLOAT_p`, reserve `W′`, drive a `postOp` revert
  (paused stream — the reachable trigger, 8.5.2 review §2.2); assert in the SAME tx that
  `R_p` is UNCHANGED (not `−w`) and `F_p` fell by the full `ΔD`; then call `markFailed`
  and assert `R_p` falls by the full `reservedAmount` exactly once. A model applying R3+R5
  as written would predict `R_p` falling by `w + reservedAmount` — falsified.
- Verdict: **FAIL** (§2 R3 mis-specified: `R_p -= w` false in-tx; `Ψ_p` drop understated;
  double-count with R5).

**T-17 Validation failure / bundler preflight drop (no on-chain settlement)** — §2? No
- Before: op validated off-chain or fails `handleOps` validation loop (AA revert).
- Preconditions: none on-chain — a failed validation reverts the whole `handleOps`
  (two-loop, `EntryPoint.sol:174-196`); a preflight drop never reaches chain.
- State changes: NONE on-chain (`D_p`, `E_p`, `R_p` unchanged; nonce NOT consumed on a
  validation-loop revert). The reservation stays live until T-07/T-09/T-10.
- After: `Ψ_p` unchanged; the reservation remains a live claim until released/expired/failed.
- Accounting equation: all deltas 0.
- Invariant proof: trivially preserved. The accounting risk is the FOLLOW-UP: if the
  reserver never calls `markFailed`, `R_p` stays overstated (conservative, O-B-9) — the
  design's §4 recovery table assumes `markFailed()` happens, but nothing on-chain forces it.
- Falsification test: drop an op preflight, assert `R_p` unchanged after 1 h with no
  `markFailed`/`releaseExpired` call — proving the release depends on an off-chain actor.
- Verdict: **PASS** (no on-chain effect; the follow-up dependency is noted, not a
  §2 error).

**T-18 `INNER_REVERT_LOW_PREFUND` path (prefund exhausted; full prefund charged, no `postOp`)** — §2? No
- Before: op validated; during execution `actualGasCost > prefund`.
- Preconditions: `prefund < actualGasCost` in `_postExecution` (`EntryPoint.sol:730-735`).
- State changes: inner frame reverts with `INNER_REVERT_LOW_PREFUND`
  (`EntryPoint.sol:738-741`); outer handler charges the FULL prefund (`actualGasCost =
  prefund`, `EntryPoint.sol:126-133`) and emits `UserOperationPrefundTooLow`. `postOp`
  NEVER runs: no escrow debit, no `recordSpend`, no reservation settle, no
  `recordFailure`. The nonce is consumed (outer frame).
- After: `ΔD_p = −prefund`, `ΔE_p = 0`, `ΔR_p = 0` (reservation stranded until T-07/T-09/T-10),
  `ΔΨ_p = −prefund ≤ W′`.
- Accounting equation: `ΔF_p = −prefund`, `ΔΨ_p = −prefund`.
- Invariant proof: the charge is bounded by `prefund ≤ W′` (I-FRAME) and by the float rule,
  so B-1 survives — but the §2 table has NO row for this charge path. The induction's
  claim "every transition that the EntryPoint charges is bounded by `W′`" is asserted over
  a table that omits one of the three charge paths (success / reverted-`postOp` /
  low-prefund). The defender is BLIND to it as well (`S_p` never moves — it is neither a
  settled op nor a reverted-`postOp` drain, so B-DRAIN's `SHORT_p` is the only visibility,
  and `SHORT_p` is mis-specified — see T-39/Y-3).
- Falsification test: submit an op whose gas usage exceeds its declared prefund (e.g.
  under-declared `preVerificationGas`); assert the deposit is charged the full prefund,
  `S_p` is unchanged, `R_p` is unchanged, and no §2 row describes the transition.
- Verdict: **NOT PROVEN** (charge path outside §2; bounded by I-FRAME only if the prefund
  bound holds, which is a Configure/fixture property, not a §2 property).

### Group D — Withdrawals / value-out

**T-19 `withdrawFromEntryPoint(to, amount)`** — §2? Yes (R7)
- Before: `D_p`, `E_p`, `R_p` arbitrary.
- Preconditions (code): caller is paymaster owner; `to != address(0)`
  (`GasPassPaymaster.sol:974-980`). NO amount gate, NO destination binding — the live hole
  (8.5.2 review §4 N1/N2: function ungated at `:974-980`). DESIGN adds the combined gate
  `amount ≤ min(F_p − R_p, D_p − R_p − H_p)` (Accounting §5; Withdrawal §2) and B-CUSTODY
  (`to == sponsor(p)`, Withdrawal §3.1) — neither exists in code, and the function signature
  takes an arbitrary `to` parameter, which B-CUSTODY says must not exist.
- State changes: `entryPoint.withdrawTo(to, amount)` → `D_p -= amount`
  (`StakeManager.sol:134-145`); `DepositWithdrawn` event.
- After: `F_p -= amount`; `Ψ_p` falls by `amount`.
- Accounting equation: `ΔD_p = −amount`, `ΔF_p = −amount`, `ΔΨ_p = −amount`.
- Invariant proof: preserved IFF the combined gate holds at execution time (live `R_p`,
  single-tx atomicity — Withdrawal §2.2). The gate is specified in two places consistently
  for THIS function (Accounting §5 = Withdrawal §2.1), unlike T-03. But the enforcement
  site is the function itself, which in code has no gate — specified-only.
- Falsification test: fund `D_p = 3W′`, `E_p = 2W′`, one live reservation `R_p = W′`
  (`F_p = W′`); owner calls `withdrawFromEntryPoint(attacker, W′)` → must revert under
  the combined gate (`W′ > F_p − R_p = 0`); in current code it SUCCEEDS (8.5.2 review §4.1
  attack, still live). Also assert the withdrawn funds land in `sponsor(p)` regardless of
  `to` — in code they land in arbitrary `to`.
- Verdict: **NOT PROVEN** (gate + custody specified, absent from code; the §2 row is correct
  as a SPEC, unproven as a property of the shipped code).

**T-20 `withdrawEscrow` / `cancelEscrow` (escrow value-out)** — §2? No (named in 8.5.2 review E10; §2 has no row)
- Before: `E_p > 0`.
- Preconditions: per 8.5.2 review §3 E10, withdrawing to zero legitimately ends the D-1
  predicate; re-funding blocked at E1/E2. The design's Withdrawal §2.1 lists
  "`withdrawFromEntryPoint(amount)` and `creditEscrowFromFloat(amount)`" as "every value-out
  path" — it does NOT list `withdrawEscrow`/`cancelEscrow` at all.
- State changes: FUNCTIONS DO NOT EXIST in code (zero hits in `contracts/`). As specified
  in the 8.5.2 design they would move `E_p → to`, with the RD-4 second check
  ("`withdrawEscrow`'s reservation read must revert, not read as 0, when `reservation ==
  address(0)` AND `E_p > 0`") adopted NOWHERE (8.5.2 review §4.3 N3 — still unadopted
  in the 8.5.3 docs: no mention of RD-4's second check anywhere in the 8 docs).
- After / equation: unspecified in the 8.5.3 package. If it exists in the shipped code it
  must satisfy `amount ≤ E_p − R_p` (escrow cannot be withdrawn under live reservations)
  AND B-CUSTODY (`to == sponsor(p)`); neither is specified for it.
- Invariant proof: none exists — the function is absent from the §2 table, absent from the
  Withdrawal §2.1 value-out enumeration, and absent from code.
- Falsification test: grep the shipped paymaster for `withdrawEscrow`/`cancelEscrow` → absent;
  if a future implementation adds it without the §2 gate + custody rule, a withdrawal of
  `E_p` under live `R_p` strands the reservations (same attack as 8.5.2 §4.1, escrow form).
- Verdict: **NOT PROVEN** (unenumerated value-out path; RD-4 second check still unadopted).

**T-21 `withdrawStake(to)`** — §2? No
- Before: stake `St_p > 0`, unstake delay elapsed (`withdrawTime ≤ block.timestamp`).
- Preconditions (code): caller is paymaster owner; `to != address(0)`
  (`GasPassPaymaster.sol:1013-1018`); EntryPoint requires prior `unlockStake` + delay
  (`StakeManager.sol:112-127`).
- State changes: `entryPoint.withdrawStake(to)` → `St_p → 0`, `to` receives `St_p`.
- After: stake is gone; `D_p`, `E_p`, `R_p` unchanged; `Ψ_p` unchanged.
- Accounting equation: `ΔSt_p = −St_p`, `ΔD_p = 0`, `ΔΨ_p = 0`.
- Invariant proof: `Ψ_p` unaffected (stake is not in `D_p`). BUT Withdrawal §2.1 claims
  "Every value-out path from `U_p` — `withdrawFromEntryPoint(amount)` and
  `creditEscrowFromFloat(amount)` — requires [the combined gate]" — FALSE as an enumeration:
  `withdrawStake` and `withdrawNative` (T-24) are value-out paths with NO gate and NO
  custody rule (`to` is an arbitrary parameter). The stake is sponsor capital (0.1–1.0 PHRS
  per policy, Architecture Decision §3); a compromised owner key can withdraw it to any
  address, exactly the arbitrary-destination theft B-CUSTODY (§3.1) was written to prevent —
  for the deposit only. The design never mentions stake withdrawal.
- Falsification test: stake 1 PHRS, `unlockStake`, wait, `withdrawStake(attacker)` → succeeds
  with no gate and no custody check; assert the design's "every value-out path" sentence
  is false by construction.
- Verdict: **FAIL** (counterexample to Withdrawal §2.1's completeness claim and to B-C14 in
  the value-out scope; custody hole for stake capital).

**T-22 `unlockStake()`** — §2? No
- Before: stake `St_p > 0`, `staked == true`.
- Preconditions: caller is paymaster owner (`GasPassPaymaster.sol:1008-1011`).
- State changes: `entryPoint.unlockStake()` → `staked = false`, `withdrawTime = now +
  unstakeDelaySec` (`StakeManager.sol:97-110`).
- After: stake enters the withdrawal window; `D_p`, `E_p`, `R_p` unchanged.
- Accounting equation: all `D/E/R` deltas 0; `Δ(withdrawTime) = set`.
- Invariant proof: no accounting effect; it arms T-21. No timelock, no delay beyond the
  unstake delay itself (≥ 3600 s on-chain floor, 24 h runbook).
- Falsification test: `unlockStake()` as owner → `withdrawTime` set, no other check fires.
- Verdict: **PASS** (accounting-neutral; literal B-C14 counterexample only).

**T-23 `addStake(unstakeDelaySec)` (payable)** — §2? No
- Before: stake `St_p`, paymaster native balance `B ≥ msg.value`.
- Preconditions: caller is paymaster owner; `msg.value ≥ MIN_STAKE_WEI` (0.1 ether);
  `unstakeDelaySec ≥ MIN_UNSTAKE_DELAY_SEC` (3600 s) (`GasPassPaymaster.sol:996-1007`);
  EntryPoint requires non-decreasing delay (`StakeManager.sol:73-95`).
- State changes: `entryPoint.addStake{value: msg.value}(...)` → `St_p += msg.value`,
  `B -= msg.value`.
- After: stake increased; `D_p`, `E_p`, `R_p` unchanged.
- Accounting equation: `ΔSt_p = +msg.value`, `ΔD_p = 0`, `ΔΨ_p = 0`.
- Invariant proof: no accounting effect. Note the stake is funded from the paymaster's
  native balance (T-04's store), not from the deposit — the funding model (Architecture
  Decision §3) counts stake as locked capital per policy.
- Falsification test: `addStake` with 0.05 PHRS → must revert (`StakeBelowMinimum`); with
  0.1 PHRS → stake increases, `D_p` unchanged.
- Verdict: **PASS** (accounting-neutral; literal B-C14 counterexample only).

**T-24 `withdrawNative(to, amount)`** — §2? No
- Before: paymaster native balance `B ≥ amount` (funded via T-04 or deployment).
- Preconditions (code): caller is paymaster owner; `to != address(0)`
  (`GasPassPaymaster.sol:1020-1028`). NO amount gate, NO custody rule, NO timelock.
- State changes: `to.call{value: amount}("")` → `B -= amount`, `to` receives `amount`.
- After: `B` reduced; `D_p`, `E_p`, `R_p` unchanged; `Ψ_p` unchanged.
- Accounting equation: `ΔB = −amount`, `ΔD_p = 0`, `ΔΨ_p = 0`.
- Invariant proof: `Ψ_p` unaffected — but this is a second arbitrary-destination value-out
  path (with T-21) that Withdrawal §2.1's "every value-out path" enumeration omits, and
  that B-CUSTODY does not cover. Any native PHRS ever sent to the paymaster (T-04, or
  deployment funding) can leave to any address at any time. The design's custody invariant
  (I-CUSTODY: "Every value-out function of `U_p` requires `to == sponsor(p)`") is FALSE
  for this function as it exists in code.
- Falsification test: send 1 wei to `pm_p` (T-04), then as owner `withdrawNative(attacker,
  1 wei)` → succeeds; I-CUSTODY violated by construction.
- Verdict: **FAIL** (counterexample to I-CUSTODY's universality and to Withdrawal §2.1's
  completeness; same class as T-21).

### Group E — Defender (`def_p`; `S_p`, `C_p`, `T_p`, `W_p`, `SHORT_p`, `capCommitted_p`, `unrecordedSpend_p`)

**T-25 `defender.recordSpend(policyId, user, settledCost)` (in `postOp`)** — §2? No (implicit in R2, never named)
- Before: `S_p` (defender `_totalSpent`, `SelfDefendingController.sol:482-491`), spend buckets.
- Preconditions: caller is the policy's paymaster or an admin (`_requirePolicyPaymasterOrAdmin`,
  `:714-722`); called from `postOp` inside try/catch (`GasPassPaymaster.sol:1941-1945`).
- State changes: `_totalSpent += amount`; `_spendPerMinute[block.timestamp / 60] += amount`.
- After: `S_p` increases by the FULL settled cost (design B-SETTLED basis). NOTE: in code,
  `checkGlobalCaps` does NOT read `_totalSpent` — it reads the REGISTRY's base-only global
  total (`SelfDefendingController.sol:470-474`: "Reads the REGISTRY's authoritative total
  spend... NOT this controller's own ledger"). The M-A change (defender reads its own
  `_totalSpent`) is specified in Defender §1 as a RULE but the `checkGlobalCaps` code change
  is never explicitly named in the 8.5.3 docs — an implied-but-unnamed change of the same
  class as 8.5.2 N2.
- Accounting equation: `ΔS_p = +settledCost`, `ΔD_p`/`ΔE_p`/`ΔR_p` per T-14.
- Invariant proof: `S_p` is not in `Ψ_p`; B-1 unaffected. But the defender's cap enforcement
  (hard cap, Defender §5) reads `S_p` — so a `recordSpend` failure (T-26) or a stale basis
  (registry base-only total in code) breaks the cap, not solvency.
- Falsification test: settle N ops with known full costs; assert `def_p._totalSpent ==
  Σ fullCost` (Defender §1 test) AND assert `checkGlobalCaps` uses that figure, not
  `registry.getTotalSpent()` — in code the second assertion FAILS (base-only global total).
- Verdict: **NOT PROVEN** (B-SETTLED rule specified; the `checkGlobalCaps` rewire it depends
  on is unnamed; code currently reads the base-only GLOBAL total — a cross-policy coupling,
  see Y-8).

**T-26 `recordSpend` failure → B-U-COUNTER increment (`unrecordedSpend_p += settledCost`)** — §2? No
- Before: `recordSpend` reverts (defender paused, binding changed mid-flight, future code paths).
- Preconditions: the `try defender.recordSpend(...) {} catch` in `postOp` catches it and
  emits `DefenderReportFailed(policyId, user, "recordSpend")` (`GasPassPaymaster.sol:1941-1945`).
- State changes (as specified, Defender §8): `unrecordedSpend_p += settledCost` in the catch
  block (one SSTORE, failure path only). COUNTER DOES NOT EXIST in code; no such write exists.
- After: `S_p` unchanged; `unrecordedSpend_p` increases; the validation cap check becomes
  `(S_p − S0_p) + (unrecordedSpend_p − U0_p) + capCommitted_p + w_i ≤ C_p`.
- Accounting equation: `Δ(unrecordedSpend_p) = +settledCost`, `ΔS_p = 0`.
- Invariant proof: the cap check (with the counter inside it) bounds lifetime settled spend
  to `C_p + δ_race` — but ONLY if the counter ships AND the validation check is changed to
  include it. Both are specified-only. The design's restatement ("total lifetime spend can
  never exceed the cap") is false without the counter (8.5.2 review §6.5, same gap).
- Falsification test: deploy a `def_p` whose `recordSpend` always reverts; settle N ops;
  assert `unrecordedSpend_p == Σ settledCost` and the (N+1)-th validation reverts at the cap
  (Defender §8 test). In current code `unrecordedSpend_p` does not exist and the cap never
  sees the failed records.
- Verdict: **NOT PROVEN** (mechanism specified, absent from code; the §2 table never mentions it).

**T-27 `recordAttempt` / `recordFailure` (defender, in `postOp`)** — §2? No
- Before: attempt/failure buckets for (policy, user).
- Preconditions: caller is the policy's paymaster or admin; `recordFailure` only for
  `mode == opReverted` (`GasPassPaymaster.sol:1946-1949`, `:1969-1974`); both inside
  try/catch (best-effort, never break settlement).
- State changes: `recordAttempt` writes the attempt bucket
  (`SelfDefendingController.sol:327-349`); `recordFailure` increments `_failuresPerMinute`
  (`:351-384`). These feed `_checkRateLimit` (validation) and `getFailureRate`.
- After: attempt/failure counts increase; `S_p`, `D_p`, `E_p`, `R_p` unchanged.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect. They DO affect admission (rate limits), so they
  are liveness-relevant state changes outside §2.
- Falsification test: settle an `opReverted` op; assert the failure bucket increments by
  exactly 1 and `getFailureRate` reflects it; settle an `opSucceeded` op; assert no
  failure is recorded.
- Verdict: **PASS** (accounting-neutral; literal B-C14 counterexample only).

**T-28 `markUsed(paymasterDataHash)` (replay marking)** — §2? No
- Before: hash unused.
- Preconditions: caller is an allowlisted paymaster (`setPaymasterCaller`, T-35) or an admin
  (`SelfDefendingController.sol:454-467`).
- State changes: `_usedHashes[hash] = true`.
- After: the blob cannot validate again (`isReplayed` returns true).
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect. NOTE: the paymaster header says replay marking is
  a NO-OP by explicit decision (`GasPassPaymaster.sol:83`), so in the B unit this function
  is callable but never called by the paymaster — dead state-changing surface.
- Falsification test: `markUsed(h)` as a non-allowlisted address → must revert; as admin →
  `isReplayed(h)` becomes true.
- Verdict: **PASS** (accounting-neutral; literal B-C14 counterexample only).

**T-29 `evaluateAndTrip()` (defender auto-trip; monitor cadence)** — §2? No
- Before: `_circuitBreakerTripped == false`; spend rate over `W_p` vs `T_p`.
- Preconditions: NONE on caller in code — permissionless ("Anyone may call it",
  `SelfDefendingController.sol:565-578`); no-ops if threshold/window is 0 or already tripped.
- State changes: if `getSpendRate(W_p) > T_p`, `_trip(...)` → `_circuitBreakerTripped = true`,
  reason + timestamp set. NOTE: it writes NO `lastEvaluateAndTripAt` — the field DOES NOT
  EXIST in code, and the design NEVER specifies that `evaluateAndTrip()` writes it (see
  T-40/Y-6). So B-STALE's predicate has no specified writer.
- After: defender halted (latching) or unchanged.
- Accounting equation: all `D/E/R/S` deltas 0; halt flag may flip.
- Invariant proof: no accounting effect; the trip is fail-closed (halts admissions). The
  design's Defender §2 trip math (strict `>`, true-spend 72.7%/78.7%/79.9%) is correctly
  recomputed, but the ON-CHAIN trigger exists only if someone calls this function — the
  monitor (Defender §5, honest split). Nothing on-chain calls it.
- Falsification test: settle ops until trailing spend exceeds `⌊4C_p/5⌋` at `W = 600`;
  assert NO trip occurs without a call; call `evaluateAndTrip()` → trips; assert it does
  NOT trip at exactly `⌊4C_p/5⌋` (strict `>`).
- Verdict: **NOT PROVEN** (as a transition it is real and accounted-for in the design's
  §5 honest split; but the missing `lastEvaluateAndTripAt` write makes B-STALE
  unimplementable as specified — see T-40).

**T-30 `tripCircuitBreaker(reason)` (manual trip, guardian/admin)** — §2? No
- Before: breaker untripped.
- Preconditions: caller has `GUARDIAN_ROLE` or `DEFAULT_ADMIN_ROLE`
  (`SelfDefendingController.sol:517-526`); reverts if already tripped.
- State changes: `_circuitBreakerTripped = true`, reason + `trippedAt` set (latching).
- After: `isHalted()` true → paymaster validation step 1 reverts (all UserOps rejected).
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: fail-closed halt; no accounting effect. Does NOT update
  `lastEvaluateAndTripAt` (nonexistent) — so a manual trip leaves B-STALE's timestamp stale
  (see T-40).
- Falsification test: trip as guardian → `isHalted()` true; validation of a new op reverts;
  in-flight ops still settle (postOp is not validation).
- Verdict: **PASS** (accounting-neutral halt; literal B-C14 counterexample only).

**T-31 `resetCircuitBreaker()` (admin-only reset)** — §2? No
- Before: breaker tripped.
- Preconditions: caller has `DEFAULT_ADMIN_ROLE`; breaker is tripped
  (`SelfDefendingController.sol:528-537`).
- State changes: `_circuitBreakerTripped = false`, reason/`trippedAt` cleared. Does NOT
  unpause (separate step).
- After: halt lifted (if not paused).
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect; the reset re-enables admissions after review.
  Liveness-relevant only.
- Falsification test: reset as guardian (non-admin) → must revert; as admin → breaker clears.
- Verdict: **PASS** (accounting-neutral; literal B-C14 counterexample only).

**T-32 `pauseAll()` / `unpauseAll()` (defender global pause)** — §2? No
- Before: pause flag as-is.
- Preconditions: `pauseAll` — guardian or admin; `unpauseAll` — admin only
  (`SelfDefendingController.sol:493-515`).
- State changes: OpenZeppelin `paused` flag set/cleared; `GlobalPaused`/`GlobalUnpaused` events.
- After: `isHalted()` true/false → validation step 1 reverts or passes.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: fail-closed halt; no accounting effect. NOTE: this is the DEFENDER's
  pause, distinct from the paymaster's `pause()` (T-37) and the registry's `pausePolicy`
  (T-52) — three independent halt switches on one unit, none in §2.
- Falsification test: `pauseAll` as guardian → validation reverts; `unpauseAll` as guardian →
  must revert (admin-only); as admin → validation resumes.
- Verdict: **PASS** (accounting-neutral; literal B-C14 counterexample only).

**T-33 `resetCap()` (cap-reset snapshot triple)** — §2? No
- Before: `S_p`, `D0_p` from the previous reset; live reservations `R_p`.
- Preconditions (design, Defender §6): caller is timelock-only; unit PAUSED; `R_p == 0`
  ("a reset with live reservations reverts"). FUNCTION DOES NOT EXIST in code (zero hits
  for `resetCap` in `contracts/`); there is no `D0_p`/`S0_p`/`resetAt_p` state anywhere.
- State changes (as specified): snapshot `(D0_p, S0_p, resetAt_p)`; re-baseline
  `unrecordedSpend_p` (`U0_p`) and `capCommitted_p` (which must be zero at reset).
  NOT specified: whether `IN_p`/`OUT_p` (B-DRAIN counters) are reset. If they are NOT reset
  while `D0_p` IS, the `SHORT_p` identity breaks: expected `= D0_new + IN_old − OUT_old −
  S_new` is garbage (mixes a new baseline with old cumulative counters) — `SHORT_p` would
  read a spurious drain or mask a real one (Y-4). If they ARE reset, the reset FORGIVES
  any accumulated unattributed drain (`SHORT_p` → 0) — the B-DRAIN halt can be cleared by
  a (timelocked, paused) cap reset, which the design never states.
- After: new cap window; `SHORT_p` recomputed from the new baseline (or broken, per above).
- Accounting equation: `ΔD_p = 0`, `ΔE_p = 0`, `ΔR_p = 0` (required); `ΔD0_p`, `ΔS0_p`,
  `ΔU0_p`, `ΔcapCommitted_p` per the snapshot; `ΔSHORT_p` UNSPECIFIED.
- Invariant proof: B-1 (`Ψ_p`) is untouched (no `D/E/R` move) — but B-DRAIN's invariant
  (I-DRAIN: `SHORT_p ≤ H_p + W′`) depends on the baseline, and the design's reset
  specification does not define `SHORT_p`'s post-reset value. NOT PROVEN.
- Falsification test: accumulate `SHORT_p = H_p` (reverted drains), then `resetCap()` (paused,
  `R_p == 0`) → assert the post-reset `SHORT_p` and whether validation unhalts. As
  specified, the answer is undefined.
- Verdict: **NOT PROVEN** (function does not exist; `SHORT_p` interaction unspecified;
  a `D/E/R`-neutral transition that can silently clear the drain halt).

**T-34 Defender parameter setters (`setGlobalSpendCap`, `setSpendRateThreshold`, `setSpendRateWindow`, `setMaxAttemptsPerWindow`)** — §2? No (in P-FREEZE-B rows 7–10)
- Before: `C_p`/`T_p`/`W_p`/`maxAttempts` arbitrary.
- Preconditions: caller has `DEFAULT_ADMIN_ROLE` (`SelfDefendingController.sol:646-679`).
  NO bounds checks in code: cap `0` = unlimited (`checkGlobalCaps` returns true immediately,
  `:470-474`); threshold `0` = trip off; window `0` = trip off (`evaluateAndTrip` no-ops,
  `:565-578`); window has NO multiple-of-60 and NO `[600, 86400]` enforcement (only
  `getSpendRate` reverts above `MAX_RATE_WINDOW = 1 day`, `:591-608`). The design's Defender
  §9 residual-risk claim — "the setters themselves validate ranges" — is FALSE against the
  code; the ranges live only in the B-CONFIGURE script spec.
- State changes: the named parameter is overwritten; event emitted.
- After: cap/threshold/window/maxAttempts changed; `S_p`, `D_p`, `E_p`, `R_p` unchanged.
- Accounting equation: all `D/E/R/S` deltas 0; `ΔC_p`/`ΔT_p`/`ΔW_p` arbitrary (including 0).
- Invariant proof: no direct accounting effect — but these parameters ARE the defender's
  enforcement: setting `C_p = 0` silently disables the hard cap; `T_p = 0` or `W_p = 0`
  silently disables the early trip (8.5.2 review §5.6 N11 / §6.5, X-23). The design freezes
  them while funded (P-FREEZE-B) — specified-only; code has no freeze.
- Falsification test: while funded, call `setGlobalSpendCap(0)` → must revert under
  P-FREEZE-B; in code it SUCCEEDS and `checkGlobalCaps` returns true for any cost.
  Call `setSpendRateWindow(61)` → must revert under B-CONFIGURE's bounds; in code it succeeds.
- Verdict: **NOT PROVEN** (freeze + bounds specified, absent from code; the "setters validate
  ranges" claim is false against code).

**T-35 `setPaymasterCaller(paymaster, allowed)` (defender)** — §2? No (in P-FREEZE-B row 11)
- Before: `_authorizedPaymasterCallers[paymaster]` as-is.
- Preconditions: caller has `DEFAULT_ADMIN_ROLE` (`SelfDefendingController.sol:639-644`).
- State changes: allowlist entry set; event emitted.
- After: the named paymaster gains/loses the right to call `markUsed` (T-28). NOTE: this
  allowlist does NOT gate `recordSpend`/`recordAttempt`/`recordFailure` — those use
  `_requirePolicyPaymasterOrAdmin` (registry paymaster binding, `:714-722`).
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect. A revocation (`allowed = false`) for the live
  `pm_p` would break only `markUsed` (a no-op path) — fail-closed, harmless.
- Falsification test: revoke the live paymaster's caller rights → `markUsed` reverts;
  `recordSpend` still succeeds (different gate).
- Verdict: **PASS** (accounting-neutral; literal B-C14 counterexample only).

**T-36 `setRegistry(newRegistry)` (defender)** — §2? No (in P-FREEZE-B row 3, "any pointer setter")
- Before: `defender.registry` points at the shared registry.
- Preconditions: caller has `DEFAULT_ADMIN_ROLE`; `newRegistry != address(0)`
  (`SelfDefendingController.sol:630-637`).
- State changes: `registry` pointer overwritten; event emitted.
- After: `checkGlobalCaps` reads the NEW registry's `getTotalSpent()`; `_requirePolicyPaymasterOrAdmin`
  reads the NEW registry's `getPolicyPaymaster`. A malicious registry returns 0 spend
  (cap never binds) and any paymaster (reporting redirected) — the 8.5.2 review §5.2 N5
  attack, per-policy under B.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no direct accounting effect; the freeze (P-FREEZE-B, while `E_p > 0`) is
  the only protection, and it is specified-only (code has no freeze). Under B the blast
  radius is one policy, but the mechanism (a setter that re-points the defender's source
  of truth) is exactly the X-17 class the design claims B eliminates "by construction"
  (Option B Design §3, finding 4: "no stale pointer exists") — the pointer EXISTS and is
  mutable; what B eliminates is the STALE-pointer-after-migration case, not the setter.
- Falsification test: while funded, `setRegistry(attackerRegistry)` → must revert under
  P-FREEZE-B; in code it SUCCEEDS.
- Verdict: **NOT PROVEN** (freeze specified, absent from code; the "no stale pointer"
  claim is narrower than stated).

### Group F — Pause / emergency (paymaster)

**T-37 `pause()` (paymaster emergency pause)** — §2? No
- Before: paymaster unpaused.
- Preconditions: caller is owner OR guardian (`onlyOwnerOrGuardian`,
  `GasPassPaymaster.sol:947-951`).
- State changes: OpenZeppelin `_pause()` → validation step 1 reverts; new `reserve()` calls
  must revert per Withdrawal §3.3 (B-PAUSE) — NOTE: the RESERVATION contract has no pause
  flag; `reserve()` does not read the paymaster's pause state, so the design's claim that
  pause halts `reserve()` requires a check that exists in NEITHER contract. Settlement of
  already-validated ops and release/expiry of live reservations continue (by design).
- After: admissions halted; in-flight ops settle or expire.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect; fail-closed halt. The `reserve()`-halt claim is
  unenforced as specified (no call site named, no code) — a reservation created DURING a
  pause could still be validated afterwards... actually validation reverts while paused, so
  the op cannot validate; the reservation just sits until expiry. Liveness-only gap.
- Falsification test: pause `U_p`; call `reserve()` → per Withdrawal §3.3 must revert; in
  code it SUCCEEDS (reservation contract has no pause input). Then `validatePaymasterUserOp`
  → must revert (paymaster pause IS enforced in validation).
- Verdict: **NOT PROVEN** (pause itself is real and fail-closed; the claimed `reserve()` halt
  has no enforcement site).

**T-38 `unpause()` (paymaster resume)** — §2? No
- Before: paymaster paused.
- Preconditions: caller is OWNER ONLY (guardian cannot unpause — F-GUARD-1,
  `GasPassPaymaster.sol:956-960`).
- State changes: `_unpause()` → validation resumes.
- After: admissions resume.
- Accounting equation: all deltas 0.
- Invariant proof: no accounting effect. The owner-only asymmetry is correctly implemented
  in code (unlike most B mechanisms).
- Falsification test: guardian `pause()` then guardian `unpause()` → must revert; owner
  `unpause()` → succeeds.
- Verdict: **PASS** (accounting-neutral; correctly implemented asymmetry; literal B-C14
  counterexample only).

**T-39 B-DRAIN halt activation (validation reverts when `SHORT_p > H_p`)** — §2? No (a predicate, not a transition)
- Before: `SHORT_p` approaching `H_p`.
- Preconditions: validation reads `SHORT_p` live (Defender §4, B-DRAIN-HALT).
- State changes: NONE — the halt is a validation-time revert, not a state change. The
  UNDERLYING state changes are the counter updates inside T-01/T-02/T-19/T-14/T-16/T-18.
- After: admissions halted; the drain stops (total drain bounded by `H_p + W′` per
  I-DRAIN — one more worst-case revert can land in the validation→inclusion window).
- Accounting equation: `SHORT_p = max(0, (D0_p + IN_p − OUT_p − S_p) − B_p)` where the doc
  defines "`B_p` is the expected deposit balance implied by the recorded accounting
  (`D0_p + IN_p − OUT_p − S_p`)" (Defender §4) — AS WRITTEN, `SHORT_p ≡ max(0, X − X) = 0`
  ALWAYS (Y-3). The intended formula is evidently `SHORT_p = max(0, expected − ACTUAL)`
  with actual = live `D_p`, but that is not what is specified. As specified, the halt can
  NEVER fire. Additionally: `IN_p`/`OUT_p` counters DO NOT EXIST in code; `IN_p`'s
  definition ("top-ups + escrow credits") is wrong for B-LEDGER (T-03 doesn't change `D_p`,
  T-02 bypasses `IN_p` entirely); the masking bound (~8% of WORST per settled op, ~13
  settled ops per masked revert, O-E3) is stated, not proven; and no reachable real-`handleOps`
  `postOp`-revert trigger has been demonstrated (O-E1), so the integration proof is
  conditional.
- Invariant proof: I-DRAIN (`SHORT_p ≤ H_p + W′`) is unprovable as specified because
  `SHORT_p` is identically zero. With the CORRECTED identity (`expected − actual`), the
  proof would go through the counter completeness argument — which T-02 falsifies (direct
  deposits bypass `IN_p`) and T-33 leaves undefined (reset interaction).
- Falsification test: drive `postOp` reverts (test double) against `U_p`; assert `SHORT_p`
  tracks the cumulative reverted charge (Defender §4 test) — as specified it tracks
  NOTHING (identically 0). Then apply the corrected identity and re-run with a direct
  `depositTo` top-up interleaved → `SHORT_p` understates the drain by the top-up amount.
- Verdict: **FAIL** (the B-DRAIN identity as specified is degenerate — `SHORT_p ≡ 0` — so
  the mechanism at the centre of the reverted-drain visibility claim cannot fire as written).

**T-40 B-STALE halt activation (validation reverts if `lastEvaluateAndTripAt` older than `2W_p`)** — §2? No
- Before: monitor has/has not called `evaluateAndTrip()` recently.
- Preconditions: validation reads `lastEvaluateAndTripAt` (Defender §5).
- State changes: NONE — a validation-time revert. The REQUIRED underlying write —
  `evaluateAndTrip()` (T-29) updating `lastEvaluateAndTripAt` — is NEVER SPECIFIED anywhere
  in the 8 docs (no sentence says `evaluateAndTrip()` writes the timestamp), and the field
  DOES NOT EXIST in code. If the field existed but was never written, it would sit at 0
  (genesis) and B-STALE would halt EVERY policy permanently once `2W_p` passes — the
  dead-man's switch would be a dead policy switch. Manual trips (T-30) and cap resets
  (T-33) also never update it (unspecified), so even a freshly-tripped defender would read
  stale. The override ("extending the staleness bound is a conscious timelock decision",
  O-E4/O-B-10) has no specified interface — and the design requires the re-audit to confirm
  "no operator override path exists in the shipped interface" (O-B-10), which cannot be
  confirmed for an interface that is never specified.
- After: admissions halted while stale; resume on fresh evaluation.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect; the liveness property (monitor outage → loud halt)
  is unimplementable as specified for want of the writer.
- Falsification test: deploy a B unit, call `evaluateAndTrip()` (no trip — spend below
  threshold), advance time past `2W_p`, submit an op → per B-STALE must revert; as
  specified there is no timestamp to read, so the test cannot even be constructed.
- Verdict: **FAIL** (underspecified to the point of unimplementability: no writer for the
  predicate's only input).

### Group G — Migration / pointers / wiring

**T-41 `updatePolicy(policyId, policy)` (registry; replaces the WHOLE policy struct)** — §2? No
- Before: stored policy `P_old` (paymaster, sponsor, gas caps, spend caps, expiry, allowlists).
- Preconditions: caller is sponsor-or-admin; sponsor change is admin-only; policy not
  REVOKED; if `isLoosening(old, new)` then status must be PAUSED or DRAFT
  (`GasPassRegistry.sol:417-451`; `SponsorshipPolicy.sol:166-200`: loosening = any gas cap
  raised, any spend/count cap raised, window shortened with a live count cap, expiry
  extended/removed, paymaster changed, sponsor changed, entitlement token changed, any
  target/selector added).
- State changes: `_policies[policyId] = updated` (whole struct replaced); `PolicyUpdated`
  event. NO `D_p` check, NO `R_p` check, NO re-derivation of `W′`/`H_p`/`C_p`.
- After: policy parameters replaced; the unit's accounting constants are now STALE if any
  gas cap changed.
- Accounting equation: `ΔD_p = 0`, `ΔE_p = 0`, `ΔR_p = 0` — BUT `WORST_p` (hence `W′`,
  `H_p`, `H_MIN_FLOAT_p`, `C_p`) can change: raising `maxGasPerTx` raises `WORST_p`, so the
  float that satisfied `H_MIN_FLOAT_p = 10·W′_old` may be `< 10·W′_new` — the minimum-float
  rule (the ONLY thing bounding the reverted-`postOp` drain, Accounting §2 R3) can be
  violated with NO funding event and NO gate. The design's B-CONFIGURE computes `WORST_p`
  from live limits ONCE at Configure time (Defender §9 step 2) and never re-derives it.
  ALSO: changing `paymaster` re-points the registry row while `D_p > 0` and `R_p > 0` —
  the migration the design says requires drain-first (Withdrawal §5.2, I-MIGRATE) — with
  only a PAUSED requirement, not a drained one (Y-7). AND: changing `sponsor` while
  `D_p > 0` — Withdrawal §3.2 claims this "reverts while `D_p > 0`", but the code has NO
  such check, and the design names no enforcement site (the freeze table row 14 just
  points back at §3.2 — circular). The §3.2 falsification test's edge case ("revert while
  `R_p > 0` but `D_p == 0`") adds a condition the invariant itself does not state.
- Invariant proof: B-1's induction assumes FIXED `W′` and a funding-time agreement check;
  `updatePolicy` can change both without any check. NOT PROVEN.
- Falsification test: fund to exactly `H_MIN_FLOAT_p` under gas limits `G`; pause;
  `updatePolicy` raising `maxGasPerTx` (loosening, allowed while paused); re-activate;
  reserve/settle a reverting op at the new limits → `Ψ_p` can go negative (float sized
  for `W′_old`). Separately: fund `D_p > 0`, pause, `updatePolicy` changing `sponsor` →
  per Withdrawal §3.2 must revert; in code it SUCCEEDS (admin-only).
- Verdict: **FAIL** (a single transition that can invalidate `W′`/`H_p`/`C_p`, re-point the
  paymaster binding with live funds, and re-point the sponsor with live funds — none of
  it in §2, and two of the design's own stated gates for it do not exist).

**T-42 Pointer setters: paymaster `setRegistry`/`setDefender`/`setStreamController`/`setReservation`; reservation `setRegistry`/`setStreamController`/`setPaymaster`; defender `setRegistry` (T-36); stream `setRegistry` (T-62)** — §2? No (P-FREEZE-B row 3, "any pointer setter")
- Before: pointers wired to `U_p`'s contracts.
- Preconditions: owner (paymaster/reservation/stream) or admin (defender); zero-address
  checks vary — `setDefender`/`setStreamController`/`setReservation` explicitly ALLOW
  `address(0)` ("no defender/stream/reservation configured",
  `GasPassPaymaster.sol:826-855`), i.e. the owner can silently UNWIRE the defender or the
  reservation layer entirely. `setPaymaster` (reservation) forbids zero
  (`SponsorshipReservation.sol:451-457`).
- State changes: the named pointer is overwritten; event emitted.
- After: the unit reads a different contract (or none) for that layer.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no direct accounting effect; the freeze (P-FREEZE-B, while `E_p > 0`)
  is the only protection and is specified-only. Setting `setReservation(0)` while funded
  disables M1/reservation enforcement for subsequent validations (validation fails closed
  only if `requiresReservation` is true — `_requireReservationIfMandatory` reverts
  `ReservationNotConfigured`; if the policy has `requiresReservation == false`, ops
  validate with NO reservation at all). Setting `setDefender(0)` while funded disables the
  cap/drain/staleness checks (validation SKIPS the cap when defender is zero, 8.5.2 review
  §6.5) — the exact failure B-R4 (funding-time defender check) was written to prevent at
  FUNDING time, re-opened at any later time by a setter the freeze table claims to freeze.
- Falsification test: while funded, `setDefender(address(0))` → must revert under P-FREEZE-B;
  in code it SUCCEEDS, and subsequent validations skip the cap. `setReservation(address(0))`
  on a non-RR policy → ops validate with no reservation.
- Verdict: **NOT PROVEN** (freeze specified, absent from code; zero-address unwiring is an
  additional unmodelled effect).

**T-43 `setReserver(reserver, allowed)` (reservation)** — §2? No — AND not in P-FREEZE-B
- Before: `reservers[a]` as-is.
- Preconditions: reservation owner; `reserver != address(0)`
  (`SponsorshipReservation.sol:459-466`).
- State changes: `reservers[reserver] = allowed`.
- After: the named address gains/loses the right to call `reserve()` (T-05), `markValidated`
  (T-06), `release()` (T-07), `markFailed` (T-10).
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no direct accounting effect — but this setter controls the ACTOR SET of
  the B.1 grief vector (T-05): whoever is a reserver can lock the float with 10
  reservations per user. The 15-row P-FREEZE-B table does NOT list it (the table's row 3
  covers "pointer setters" only, and `setReserver` is an authorization setter, not a
  pointer setter). A reserver added while funded can immediately grief the policy's float;
  a reserver removed while funded can strand the `markFailed` follow-up for its reservations
  (no one left to fail them — only the user can `release()` them, and `releaseExpired`
  needs expiry). This is the same class of inventory miss the design itself calls out for
  the 8.5.2 table (which "missed two" setters) — the 8.5.3 table misses at least four
  (T-43, T-44, T-45, and T-36's stream side effect; see Y-9).
- Falsification test: while funded, `setReserver(attacker, true)` → must revert under a
  complete freeze table; in code it succeeds and the attacker can `reserve()` 10× `W′`.
- Verdict: **NOT PROVEN** (missing from the freeze table entirely; controls the grief actor set).

**T-44 `setGuardian(guardian_)` (paymaster)** — §2? No — AND not in P-FREEZE-B
- Before: `guardian` as-is (possibly `address(0)` = disabled).
- Preconditions: paymaster owner; zero explicitly clears the guardian
  (`GasPassPaymaster.sol:897-908`).
- State changes: `guardian` overwritten.
- After: the named address gains/loses the right to `pause()` (T-37).
- Accounting equation: all deltas 0.
- Invariant proof: no accounting effect; a guardian change hands the pause power (a
  liveness halt) to a new address. Fail-closed direction, but a privileged-role change the
  freeze table omits — and the guardian is per-policy, so the omission is per-policy too.
- Falsification test: while funded, `setGuardian(attacker)` → succeeds in code; attacker
  can `pause()` the unit.
- Verdict: **NOT PROVEN** (missing from the freeze table; privileged-role change while funded).

**T-45 `setStream(policyId, user, streamId)` / `clearStream(policyId, user)` (paymaster)** — §2? No — AND not in P-FREEZE-B
- Before: `streamOf[policyId][user]` as-is.
- Preconditions: paymaster owner; `user != address(0)` for `setStream`
  (`GasPassPaymaster.sol:927-945`).
- State changes: the (policy, user) → stream link is set or cleared to `bytes32(0)`.
- After: future validations read/debit a different stream (or base-only); in-flight ops use
  the PINNED context (R-1), so the change takes effect at the NEXT validation.
- Accounting equation: all `D/E/R/S` deltas 0 at change time — but the change reroutes
  FUTURE settlement splits (T-14/T-61): linking a stream with large accrued quota lets
  future ops settle mostly against the stream (float absorbs the stream portion, T-11);
  clearing a link forces base-only settlement. The design's freeze table does not list
  either function, and no section discusses freezing stream wiring while funded — yet
  `setSpender` (the stream side) IS frozen both directions (R-SPENDER). The paymaster
  side of the same wiring is left unfrozen: an asymmetric freeze.
- Invariant proof: no immediate accounting effect; the future-settlement effect is bounded
  by the same per-op `W′` analysis as T-14 (i.e. inherits T-14's NOT PROVEN status).
- Falsification test: while funded, `clearStream(p, user)` on a stream-backed user → succeeds
  in code; the user's next op settles base-only (escrow debited in full) instead of
  stream-split — a settlement-routing change with no freeze.
- Verdict: **NOT PROVEN** (missing from the freeze table; asymmetric with the frozen
  `setSpender`; reroutes future settlement accounting).

**T-46 `setSpender(spender, allowed)` (stream controller)** — §2? No (P-FREEZE-B row 6)
- Before: `authorizedSpenders[spender]` as-is.
- Preconditions: stream owner; `spender != address(0)` (`GasStreamController.sol:203-210`).
- State changes: spender authorization set.
- After: the paymaster gains/loses the right to call `spendFromStream` (T-61).
- Accounting equation: all deltas 0.
- Invariant proof: no direct accounting effect. Frozen BOTH directions while `E_p > 0`
  (R-SPENDER, Option B Design §8 — S2/S3 over S1's dissent). The 8.5.2 review §5.6 (N6)
  already showed the consequence is bounded: `setSpender(paymaster, false)` fails closed
  at validation (`StreamSpenderNotAuthorized`, `GasPassPaymaster.sol:2403-2415`), so the
  freeze is defence-in-depth, not load-bearing. Freeze is specified-only (code has none).
- Falsification test: while funded, `setSpender(pm_p, false)` → must revert under
  P-FREEZE-B; in code it succeeds, and the next validation reverts
  `StreamSpenderNotAuthorized` (fail-closed, no charge).
- Verdict: **NOT PROVEN** (freeze specified, absent from code; consequence bounded per N6).

**T-47 B-FLAG flip (B-LEDGER ↔ B-SLIM migration)** — §2? No
- Before: unit funded under one ledger shape; flag set at deployment.
- Preconditions (design, Option B Design §2): "the flag is set at deployment and never
  flipped while the unit is funded; flipping requires draining the unit through the
  timelocked procedure first." NO enforcement condition is specified: which predicate —
  `E_p == 0`? `D_p == 0`? `R_p == 0`? — and no function/role is named. The flag itself does
  not exist in code.
- State changes: ledger-shape selection flips; the `postOp` debit path changes shape
  (single-balance debit vs no debit); gas changes (binding path must be re-measured,
  O-E2/O-B-4).
- After: the same `D_p` is now accounted under a different ledger.
- Accounting equation: `ΔD_p = 0`, `ΔE_p` = shape-dependent (under B-SLIM `E_p ≡ 0`,
  `F_p ≡ D_p`). A flip while `E_p > 0` would orphan the escrow balance (funds accounted
  nowhere) — which is presumably why the design forbids it, but without a stated predicate
  the prohibition is unenforceable.
- Invariant proof: preserved IFF flipped only when drained; unproven as specified (no
  predicate, no enforcement site, no function).
- Falsification test: drain a unit to `E_p == 0` but `D_p > 0` (float remains); flip the
  flag → per the design's words ("never flipped while the unit is funded") must revert,
  but under an `E_p == 0` predicate it would succeed — the two readings disagree, proving
  the condition is unspecified.
- Verdict: **NOT PROVEN** (flip condition unspecified; no enforcement site; flag nonexistent).

**T-48 Redeploy-on-migration composite (B-PIN preferred: deploy `U_p'` → fund → drain `U_p` → re-point row)** — §2? No
- Before: policy `p` live on `U_p` with `D_p > 0`, possibly `R_p > 0`.
- Preconditions (design, Withdrawal §5.2): new unit passes B-FUND; old unit drained to
  zero; THEN the registry row moves. The ordering is enforced by "the Configure script's
  migration mode (which asserts the drain before re-pointing), not by operator discipline
  alone" — i.e. OFF-CHAIN. No on-chain migration state machine exists (O-D5).
- State changes: four sub-transitions (deploy; T-01 fund new; T-19 drain old via timelock;
  T-41 re-point). During the cutover, IN-FLIGHT reservations on `U_p` (created pre-migration)
  still reference `res_p`/`pm_p`: ops validated against the old unit settle against the old
  unit's (draining) deposit. The design never states what happens to in-flight reservations
  and escrow during the cutover: the drain procedure (§3.3) waits for `R_p == 0` (TTL ≤ 1 h),
  but an op validated just before the pause can still be INCLUDED after the row moves
  (validation→inclusion window) and its `postOp` settles against the OLD unit — which by
  then may have been drained, so the EntryPoint charge (`ΔD` from the OLD deposit) fails
  with AA31... no — the prefund was already debited at validation (T-13), before the drain;
  the drain gate reads live `R_p`/`F_p` at drain time. If the drain executes while a
  validated-but-unincluded op's prefund is already debited, the drain's `F_p − R_p` gate
  sees the reservation still live and blocks — UNLESS the op's reservation was already
  settled/released. The ordering hazard is real but bounded by the `R_p == 0` wait + the
  pause; the design does not analyse the validation→inclusion window across the row move
  (an op validated on the OLD unit, included AFTER the row points at the NEW unit: whose
  `S_p`/cap does its `recordSpend` hit? The OLD `def_p` (pinned in the validation context)
  — the spend is recorded against the old unit's defender while the policy now lives on
  the new unit. Cross-unit accounting split for one op, unanalysed).
- After: row points at `U_p'`; `U_p` drained and abandoned.
- Accounting equation: per sub-transition (see T-01/T-19/T-41); the composite has no
  single equation in the design.
- Invariant proof: I-MIGRATE ("at most one of old/new holds funds") holds IFF the ordering
  is respected; the ordering is enforced off-chain (script assertion + timelock delay),
  and T-41 (the re-point step) has NO on-chain drain precondition — a partial migration
  (row moved before drain) violates I-MIGRATE and is reachable through the code as it
  stands (O-D5). This is the same structural shape as the 8.5.2 review's N9 (timelock
  with no on-chain anchor) — improved (B-FUND anchors owner==timelock) but not closed
  for the ORDERING.
- Falsification test: pause `U_p`, wait for `R_p == 0`, drain, re-point — then submit an op
  validated on `U_p` just before the pause but included after the re-point; assert where
  its `recordSpend` lands (old `def_p` vs new `def_p`) and that neither unit's `S_p`
  double-counts it. The design gives no answer.
- Verdict: **NOT PROVEN** (ordering enforced off-chain; in-flight-op cutover unanalysed;
  T-41 permits partial migration on-chain).

**T-49 `setPolicyAllowed(policyId, allowed)` (paymaster allowlist)** — §2? No (P-FREEZE-B row 5)
- Before: `allowedPolicies[p]` as-is.
- Preconditions: paymaster owner; allowlisting requires the policy to EXIST and be bound
  to THIS paymaster (`WrongPaymasterBound` otherwise); removal needs no check
  (`GasPassPaymaster.sol:873-889`).
- State changes: allowlist entry set.
- After: policy `p` gains/loses the ability to spend this paymaster's deposit (validation
  check 3, `_checkPolicyAndAuthorization`).
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect; fail-closed (default DENY). Frozen while `E_p > 0`
  for `p == POLICY_ID` per the table (row 5); frozen always for `p != POLICY_ID`
  (B-POLICY-ID). Freeze specified-only.
- Falsification test: while funded, `setPolicyAllowed(p, false)` → must revert under the
  table; in code it succeeds and the policy's next validation fails closed.
- Verdict: **NOT PROVEN** (freeze specified, absent from code; fail-closed direction).

**T-50 `setLegacyPaymasterDataAllowed(allowed)`** — §2? No (P-FREEZE-B row 12)
- Before: `legacyPaymasterDataAllowed` as-is.
- Preconditions: paymaster owner (`GasPassPaymaster.sol:891-895`).
- State changes: flag set; event emitted.
- After: 84-byte legacy `paymasterData` ops are accepted (re-opens the TIMESTAMP validation
  path) or rejected.
- Accounting equation: all deltas 0.
- Invariant proof: no direct accounting effect; the direction-sensitive freeze (`false →
  true` frozen while funded; `true → false` permitted) is specified-only. The legacy path
  runs all the same checks (`_parseUserOp`, `:1360-1415` per 8.5.2 review §3), so the
  accounting exposure is the validation-path difference, not a ledger difference.
- Falsification test: while funded, `setLegacyPaymasterDataAllowed(true)` from false →
  must revert; in code it succeeds.
- Verdict: **NOT PROVEN** (freeze specified, absent from code).

### Group H — Registry (`GasPassRegistry`, shared; per-row failure domain)

**T-51 `createPolicy(policy)`** — §2? No
- Before: policy does not exist.
- Preconditions: caller has `DEFAULT_ADMIN_ROLE`; `policy.policyId == bytes32(0)`; policy
  validates (`sponsor != 0`, `paymaster != 0`, `maxGasPerTx > 0`, component caps ≤ max,
  `GasPassRegistry.sol:342-361`; `SponsorshipPolicy.sol:131-143`).
- State changes: `_policies[id] = stored` (status DRAFT), `_policyExists[id] = true`,
  `_policyNonce += 1`; `PolicyCreated` event. The policy is bound to ONE paymaster at
  creation (`policy.paymaster`).
- After: new DRAFT row; no funds; no admissions (DRAFT sponsors nothing).
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect. The row is the object T-41 later mutates and the
  object `pointerAgreement_p()` clause (v) reads. C-7 (registry policy-write-time check,
  `SystemContractAsTarget`) is enforced here per the 8.5.2 design — the funding paths do
  NOT check `allowedTargets` (8.5.2 review §2.3), so a pre-C-7 policy can be funded with
  the reservation contract allowlisted (legacy gap, closed only by B-11's validation-time
  hard exclusion — specified, not in code: `_isAllowedTarget` excludes paymaster, registry,
  EntryPoint, stream controller — NOT the reservation contract or defender,
  `GasPassPaymaster.sol:2191-2200`).
- Falsification test: create a policy with the reservation contract in `allowedTargets`
  → per C-7 must revert; in current code (no C-7 in `createPolicy` as read) the check's
  presence must be verified — the 8.5.2 review states C-7 is enforced at
  `createPolicy`/`updatePolicy`, so this is a verify-not-assume item.
- Verdict: **NOT PROVEN** (no accounting effect; the C-7 enforcement at this site is
  asserted by the prior review, not re-verified here; the legacy-policy gap it leaves is
  closed only by the unimplemented B-11).

**T-52 `activatePolicy` / `pausePolicy` / `revokePolicy` (lifecycle)** — §2? No
- Before: status DRAFT/ACTIVE/PAUSED (revoke: any non-REVOKED).
- Preconditions: caller is sponsor-or-admin; activate: not REVOKED, not already ACTIVE, not
  expired; pause: ACTIVE; revoke: not already REVOKED
  (`GasPassRegistry.sol:364-415`). Revoke is TERMINAL.
- State changes: `status` field overwritten; event emitted.
- After: admissions enabled/disabled per status (validation check 3 reads stored status).
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect. A pause/revoke does NOT settle or release live
  reservations — `R_p` stays live until T-07/T-09/T-10, so a revoked policy can still hold
  `R_p > 0` against a deposit that will never settle (stranded float until TTL expiry;
  conservative direction). The design never addresses reservations under a revoked policy.
- Falsification test: reserve, then `revokePolicy`, assert `R_p` is unchanged and the op
  cannot validate (policy inactive) — then assert the reservation still blocks `F_p − R_p`
  until expiry/release.
- Verdict: **NOT PROVEN** (accounting-neutral; stranded-`R_p`-under-revocation unanalysed).

**T-53 `authorizeUser(policyId, user, expiry)` / `revokeAuthorization(policyId, user)`** — §2? No
- Before: `_authorizations[p][user]` as-is.
- Preconditions: caller is sponsor-or-admin; user non-zero; expiry in future if set;
  policy not REVOKED (`GasPassRegistry.sol:453-483`).
- State changes: authorization granted (`granted = true`, expiry) or revoked
  (`granted = false`, record kept for audit).
- After: the user gains/loses validation eligibility (check 4, at validation time).
- Accounting equation: all deltas 0.
- Invariant proof: no accounting effect; revocation takes effect on the NEXT validation
  (modulo the validation→inclusion window — an op validated before revocation still
  settles; detected only by the `_detectRevocation` tripwire event, T-14).
- Falsification test: authorize, validate an op, revoke, include the op → settles with a
  `SpendSettledAfterRevoke` event (proving the window exists and is detection-only).
- Verdict: **PASS** (accounting-neutral; the window is acknowledged by the design via the
  tripwire; literal B-C14 counterexample only).

**T-54 `rollover()` / `rolloverHour()` / `rolloverWindow(policyId)` (epoch rollovers)** — §2? No
- Before: current day/hour/window epoch as last rolled.
- Preconditions: NONE on caller — permissionless (registry header: "`rollover()` (R5) ...
  permissionless, like `releaseExpired`", per `GasStreamController.sol:324-340` comment
  pattern and registry interface `GasPassRegistry.sol:73-80`).
- State changes: day/hour/window epoch counters advance; daily/hourly spend and count
  ledgers reset for the new epoch (implementation in `GasPassRegistry.sol:543-583`).
- After: quota/budget/daily checks read the new epoch (validation inputs change).
- Accounting equation: all `D/E/R/S` deltas 0 (spend LEDGERS reset — but those ledgers are
  the quota/budget basis, not `D/E/R`).
- Invariant proof: no `Ψ_p` effect. BUT: the rollover resets the daily spend ledger that
  `getRemainingDailySpend` (T-05's `_checkBudgetAndDaily`) reads — a permissionless call
  that changes admission inputs for ALL policies simultaneously (global `rollover()`).
  The design never mentions rollovers. They cannot create funds, only reset rate-limit
  counters — fail-open in the rate-limit sense (a fresh epoch restores the daily budget),
  which is the intended semantics, but unanalysed in the §2 induction (which assumes
  validation inputs are stable within the induction's scope).
- Falsification test: exhaust a user's daily spend, call permissionless `rolloverHour()`/
  `rollover()`, assert the daily remaining is restored — proving a permissionless
  transition outside §2 changes admission state.
- Verdict: **NOT PROVEN** (no `Ψ_p` effect, but a permissionless global admission-state
  transition outside §2, unanalysed).

**T-55 `registry.recordSpend` / `registry.recordStreamDailySpend` (in `postOp`)** — §2? No (implicit in R2, never named)
- Before: registry spend ledgers (per-policy, per-user, daily, global total).
- Preconditions: called from `postOp` inside try/catch (best-effort; failure emits
  `SpendRecordFailed` / `StreamDailySpendRecordFailed`, never breaks settlement)
  (`GasPassPaymaster.sol:1879-1905`).
- State changes: base portion added to the policy/user/global spend ledgers; stream portion
  added to the DAILY ledger only (8.5-LOW-10: the stream portion consumes NO quota/cap
  ledger — only the daily one).
- After: `registry.getTotalSpent()` (GLOBAL, all policies) increases by `basePortion`;
  `getPolicySpent(p)` increases by `basePortion`.
- Accounting equation: all `D/E/R` deltas 0; registry ledgers `+= basePortion` (and daily
  `+= streamPortion`).
- Invariant proof: no `Ψ_p` effect. BUT this is the cross-policy coupling the design's
  Theorem B-2 write-set enumeration omits: the paymaster's `postOp` WRITES SHARED
  REGISTRY STATE (the global total), and the code's `checkGlobalCaps` READS that global
  total (`SelfDefendingController.sol:470-474`). Under the CODE, policy P's spend consumes
  policy Q's cap headroom — B-2 is FALSE for the shipped code. Under the DESIGN (B-SETTLED:
  defender reads its own `_totalSpent`, registry figures "informational only"), the coupling
  is removed — but only if the M-A rewire ships (T-25). The Accounting Proof §3 claims
  "the registry is shared but holds no funds and its per-row writes are keyed by
  `POLICY_ID`" — true for per-row writes, FALSE as a complete statement, because the
  GLOBAL total is a shared write that the code's cap check reads. (Y-8.)
- Falsification test: two B units `U_p`, `U_q`; settle a large op on `U_p`; assert
  `U_q`'s `checkGlobalCaps` result is unchanged → in CODE it CHANGES (global total moved);
  under the design's B-SETTLED it must not.
- Verdict: **FAIL** (as implemented, a cross-policy write the B-2 proof omits; as specified,
  dependent on the unnamed M-A rewire — see T-25).

**T-56 B-FUND funding gate (precondition bundle on T-01)** — §2? No (a gate, not a transition)
- Before: unit deployed, unfunded.
- Preconditions (Withdrawal §4): (1) `pointerAgreement_p() == true` (six clauses,
  Withdrawal §5.1 — clause (vi) "may have no on-chain view", O-D2, fails closed at
  validation); (2) `pm_p.owner() == timelock` (and res/stream owners, def/registry admin
  == timelock); (3) `def_p != 0` AND code exists (B-R4); (4) `D_p` after funding `> H_p`
  (minimum `H_MIN_FLOAT_p` is the absolute floor); (5) B-R1c exclusion check.
- State changes: NONE (a gate). NOTE: `pointerAgreement_p()` itself DOES NOT EXIST in code
  (zero hits); the funding entry point `depositToEntryPoint` (T-01) enforces nothing; and
  T-02 bypasses the gate entirely (anyone can fund any unit directly).
- After: n/a.
- Accounting equation: n/a.
- Invariant proof: the gate is the only thing standing between deployment and a miswired
  funded unit. Its clauses are individually sound as specified, EXCEPT clause (vi) is
  acknowledged possibly unimplementable (O-D2) and the gate as a whole has no enforcement
  site in code and a permissionless bypass (T-02).
- Falsification test: see T-01/T-02.
- Verdict: **NOT PROVEN** (gate specified; no enforcement site; bypassed by T-02).

### Group I — Stream (`stream_p`; quota ledger, NOT money — but it changes the settle split)

**T-57 `createStream(policyId, user, rate, cap, start, end)`** — §2? No
- Before: no stream for (policy, user).
- Preconditions: stream owner; `user != 0`, `cap > 0`, `rate > 0`, `endTime > startTime`
  (`GasStreamController.sol:218-256`).
- State changes: `streamCounter += 1`; new `Stream` struct stored (`spent = 0`,
  `paused = false`, `cancelled = false`, checkpoints 0).
- After: a stream exists with zero accrued quota until time passes / checkpoint.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect at creation. The stream's FUTURE accrual is bounded
  by `cap` and `rate × elapsed` — the design never bounds the stream cap against the float:
  a stream with a huge `cap` can accrue quota far beyond `H_p`, and each stream-backed op
  drains the float by its `streamPortion` (T-11/T-61) without touching `E_p`. The float is
  the only backstop, and the reserve gate (T-05) is the only admission control — but the
  reserve gate reads QUOTA (registry + stream accrued), and the §2 float gate is
  specified-only. If the float gate ships, admissions halt when `F_p − R_p` is exhausted
  (fail-closed); if it does not, stream accrual can over-admit against the float.
- Falsification test: create a stream with `cap = 100 ether`, let it accrue, reserve/settle
  stream-backed ops until `F_p` is exhausted; assert admissions halt (float gate) rather
  than `Ψ_p` going negative.
- Verdict: **NOT PROVEN** (no immediate effect; the stream-cap-vs-float bound is unanalysed).

**T-58 `pauseStream(streamId)` / `unpauseStream(streamId)`** — §2? No
- Before: stream active (not cancelled; pause: not already paused; unpause: paused).
- Preconditions: stream owner (`GasStreamController.sol:257-295`).
- State changes: `paused = true/false`, `pausedAt` set/cleared, `totalPaused` accumulated on
  unpause (the paused interval never accrues).
- After: accrual freezes; `spendFromStream` reverts `StreamIsPaused` (`:464-492`).
- Accounting equation: all `D/E/R/S` deltas 0 at change time.
- Invariant proof: no immediate accounting effect — BUT this is the REAL reachable revert
  drain (8.5.2 review §2.2): a paused stream makes an already-validated op's `postOp`
  revert (`_debitStream` → `StreamDebitFailed`, `GasPassPaymaster.sol:2017-2074`) → T-16
  (deposit charged, escrow zero, repeatable once per live reservation). The design attributes
  the closure to M7 (pause/cancel revert while `liveByStream > 0` — "NON-droppable",
  Option B Design §1.2) — but M7 is a DESIGN rule, not code: `pauseStream` has NO
  `liveByStream` check in code. The §2 table has no stream-pause row, and the induction
  never models the pause→revert→drain sequence as a transition; it is folded into R3
  generically. The B-DRAIN halt (T-39) is the only bound, and it is mis-specified (Y-3).
- Falsification test: validate an op against a live stream, `pauseStream`, include the op →
  `postOp` reverts, deposit charged `ΔD`, `S_p` unchanged (invisible to defender), `SHORT_p`
  must increase by `ΔD` (Defender §3 test) — as specified `SHORT_p ≡ 0` (Y-3).
- Verdict: **NOT PROVEN** (the transition is real and is the reachable drain trigger; its
  closure (M7) is specified-only and its accounting (B-DRAIN) is mis-specified).

**T-59 `cancelStream(streamId)` (terminal)** — §2? No
- Before: stream active (not cancelled).
- Preconditions: stream owner (`GasStreamController.sol:359-381`).
- State changes: checkpoint materialised first (`_materializeCheckpoint`), `cancelled = true`,
  remaining accrued quota forfeited (not paid out, not transferred).
- After: `accruedQuota` reads 0; ops validated AFTER cancellation settle base-only
  (re-validation re-pins `_boundStreamId` to `bytes32(0)`); ops validated BEFORE
  cancellation revert at settlement (`StreamDebitFailed` → T-16) — the 8.5.2 review §2.2
  finding that C-3 misattributes this (cancel does not drain via real `handleOps` EXCEPT
  through the validation→inclusion window, where it DOES revert `postOp`).
- Accounting equation: all `D/E/R/S` deltas 0 at change time; the settlement consequence is
  T-16 (if in-flight) or base-only settlement (if post-cancellation validation).
- Invariant proof: no immediate accounting effect. M7 (cancel reverts while `liveByStream >
  0`) is specified-only; code has no such check. The design's Reservation §4 table says a
  cancelled stream's op "settles base-only via re-validation re-pinning" — true only for
  ops validated AFTER cancellation; in-flight ops revert (T-16). The table's single row
  conflates the two cases.
- Falsification test: validate op against stream, `cancelStream`, include → `postOp` reverts
  (T-16); validate a NEW op after cancellation → settles base-only. Assert the design's
  §4 row distinguishes the two — it does not.
- Verdict: **NOT PROVEN** (M7 specified-only; the §4 recovery row conflates in-flight vs
  post-cancellation cases).

**T-60 `checkpointStream(streamId)` (permissionless accrual materialisation)** — §2? No
- Before: stream with stale checkpoint (`checkpointAt < now`).
- Preconditions: NONE on caller — permissionless; reverts if stream not found/cancelled;
  no-ops if `block.timestamp <= checkpointAt` (`GasStreamController.sol:324-357`).
- State changes: `accruedCheckpoint` and `checkpointAt` advanced to the live computed
  accrual (`_materializeCheckpoint`); monotone-forward only, never decreases.
- After: `accruedQuota` (the value validation/`reserve()` read) INCREASES to the true accrued
  amount. Stale checkpoint UNDER-admits (fail-closed); a fresh checkpoint can only make
  truly-accrued quota visible sooner (never creates quota).
- Accounting equation: all `D/E/R/S` deltas 0; visible quota `+= (true accrual − checkpoint)`.
- Invariant proof: no `Ψ_p` effect; the checkpoint changes ADMISSION inputs (T-05's quota
  check reads `accruedQuota`). The design never mentions checkpoints — yet a checkpoint is
  REQUIRED before stream-backed ops ("The SDK / monitor MUST call this... before submitting
  stream-backed UserOps", `:324-340`). A never-checkpointed stream reports 0 quota, so
  stream-backed admissions silently fail until someone checkpoints — a liveness dependency
  outside §2.
- Falsification test: create a stream, let time pass, `reserve()` a stream-backed op WITHOUT
  checkpointing → must fail (quota reads 0); `checkpointStream` (any caller) → `reserve()`
  succeeds.
- Verdict: **NOT PROVEN** (no `Ψ_p` effect; a permissionless admission-input transition
  outside §2, unanalysed).

**T-61 `spendFromStream(streamId, amount)` (in `postOp` via `_debitStream`)** — §2? No (the settle row omits it)
- Before: stream with `accruedQuota ≥ amount`, not paused/cancelled.
- Preconditions: caller is an authorized spender (`setSpender`, T-46);
  `streamPortion = min(settledCost, streamAvailable)` (`GasPassPaymaster.sol:2017-2074`);
  any failure reverts the whole `postOp` (`StreamDebitFailed`).
- State changes: `stream.spent += streamPortion` (`GasStreamController.sol:464-492`).
- After: stream quota reduced by `streamPortion`; the registry records only `basePortion =
  settledCost − streamPortion`; the defender records the FULL `settledCost`.
- Accounting equation: `Δ(stream.spent) = +streamPortion`; `ΔE_p = −basePortion` (design);
  `ΔD_p = −ΔD` (full charge — the EntryPoint ALWAYS charges the deposit, stream or not);
  `ΔF_p = −ΔD + basePortion = −(streamPortion + frame + penalty + postOp-gas delta)`.
  The §2 R2 row (`E_p -= w`, `F_p += w`) is FALSE for every stream-backed op: the escrow
  debit is `basePortion`, not `w`, and the float absorbs the entire `streamPortion`.
- Invariant proof: the float absorbs `streamPortion` per op. Bounded by the stream cap and
  accrual rate, and by the reserve gate (if the §2 float gate ships). The §2 induction
  never accounts for it — the settle row's proof ("`Ψ_p` preserved") is false for
  stream-backed ops unless `reservedAmount ≥ ΔD − basePortion`, which the design never
  states (the reserve amount `w_i` covers the full worst-case cost, so it usually holds —
  but "usually" is not the row's proof, and the row's equation is wrong regardless).
- Falsification test: settle a stream-backed op with `streamPortion = 90%` of `settledCost`;
  assert `E_p` falls by `basePortion` only and `F_p` falls by ≈ `streamPortion` — the
  opposite of §2 R2's "`F_p += w`".
- Verdict: **FAIL** (§2 R2's equation is false for stream-backed ops; the stream split is
  entirely absent from the §2 table).

**T-62 `setRegistry(registry_)` (stream controller — with spender side effect)** — §2? No (P-FREEZE-B row 3, "any pointer setter")
- Before: stream controller points at the shared registry.
- Preconditions: stream owner; `registry_ != address(0)` (`GasStreamController.sol:187-201`).
- State changes: `registry` overwritten AND `authorizedSpenders[registry_] = true` AND
  `authorizedSpenders[oldRegistry] = false` (if different and non-zero). The registry is
  thereby made an authorized SPENDER as a side effect — the freeze table's row 3 does not
  mention this side effect, and the `setSpender` freeze (row 6) does not cover it either:
  changing the registry pointer flips spender authorizations as a side effect.
- After: `spendFromStream` caller gate reads the new registry; old registry deauthorized.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no direct accounting effect; the side effect is the gap — a frozen
  `setSpender` can be bypassed in effect by an unfrozen (or differently-frozen) `setRegistry`
  that flips the same mapping. Under B the blast radius is one policy's stream controller.
- Falsification test: while funded, `setRegistry(newRegistry)` → the new registry becomes an
  authorized spender without any `setSpender` call; assert the freeze table's row 6 is
  bypassed in effect.
- Verdict: **NOT PROVEN** (side effect unmodelled; freeze-table bypass in effect).

### Group J — NFT / entitlement (`GasPassNFT`, shared)

**T-63 `mintEntitlement` / `burnEntitlement` / `gift` / ERC-1155 `transfer`** — §2? No
- Before: entitlement balances per (user, tokenId).
- Preconditions: `mintEntitlement`/`burnEntitlement` — admin role (or the token's policy
  rules); `gift`/transfer — holder + `transferable` flag (`GasPassNFT.sol:185-240`).
- State changes: ERC-1155 balances change; `checkEntitlement(policyId, user)` (registry)
  reads them at validation time.
- After: the user's sponsorship eligibility changes.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect. Entitlement transfer between users moves SPENDING
  RIGHTS, not funds — but the design's Theorem B-2 write-set enumeration ("the only
  cross-policy channels are shared CODE") omits the shared NFT STATE: an entitlement token
  re-pointed to a different policy (`setTokenPolicy`, T-64) changes which policy's users
  can spend. Per-policy blast radius holds only if token→policy bindings are per-policy
  correct (funding-time check, not specified for NFT bindings).
- Falsification test: transfer an entitlement token from user A to user B → B validates,
  A does not; assert no `D/E/R` moves.
- Verdict: **PASS** (accounting-neutral; literal B-C14 counterexample only).

**T-64 NFT admin setters (`setTokenPolicy`, `setTokenExpiry`, `setTokenTransferable`, `setBaseURI`, `pause`/`unpause`)** — §2? No
- Before: token parameters as-is.
- Preconditions: `DEFAULT_ADMIN_ROLE` (`GasPassNFT.sol:106-139`).
- State changes: token→policy binding, expiry, transferability, metadata URI, pause flag.
- After: entitlement validity/transferability changes for the affected token.
- Accounting equation: all deltas 0.
- Invariant proof: no accounting effect. `setTokenPolicy` re-binds a token to a different
  policy — the NFT analogue of T-41's paymaster re-pointing, with no freeze table entry
  anywhere in the 8 docs (P-FREEZE-B covers no NFT setter).
- Falsification test: while funded, `setTokenPolicy(tokenId, otherPolicy)` → succeeds; the
  token's holders now validate under `otherPolicy`.
- Verdict: **NOT PROVEN** (accounting-neutral; token→policy re-binding unfrozen and
  unanalysed).

### Group K — Ownership / admin / timelock

**T-65 `transferOwnership` / `renounceOwnership` (Ownable: paymaster, reservation, stream)** — §2? No
- Before: `owner` as-is.
- Preconditions: current owner (two-step in OpenZeppelin `Ownable2Step` if used; otherwise
  single-step — verify at implementation).
- State changes: `owner` overwritten (or renounced to `address(0)` — which would brick all
  `onlyOwner` functions including `unpause`/`withdrawFromEntryPoint`).
- After: a different (or no) address controls all owner-only functions.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no direct accounting effect; the owner IS the trust root for T-01/T-19/
  T-21/T-24/T-42/T-44/T-45. B-FUND requires owner == timelock, but nothing in the design
  freezes `transferOwnership` while funded (P-FREEZE-B has no ownership row) — the timelock
  anchor (Withdrawal §4.1) can be undone by a single owner call, re-opening the 8.5.2
  review's N9 (owner need not be the timelock) AFTER funding. The design's §4.1 says the
  Configure script "asserts `pm_p.owner() == timelock` and reverts otherwise" — an
  assertion at Configure time, not a freeze.
- Falsification test: fund a unit (owner == timelock), then (as the timelock, or via a
  timelock operation) `transferOwnership(EOA)` → succeeds; the EOA can then call all
  owner-only setters directly, bypassing the timelock.
- Verdict: **NOT PROVEN** (timelock anchor is a point-in-time assertion, not a freeze;
  ownership transfer while funded is unmodelled).

**T-66 `grantRole` / `revokeRole` (AccessControl: defender, registry, NFT)** — §2? No
- Before: role assignments as-is.
- Preconditions: role admin (defender/registry/NFT `DEFAULT_ADMIN_ROLE`).
- State changes: role membership changes (admin, guardian, etc.).
- After: different addresses can call admin/guardian functions (T-30–T-36, T-51–T-53, T-64).
- Accounting equation: all deltas 0.
- Invariant proof: no direct accounting effect; role changes are the admin-plane analogue
  of T-65, equally unfrozen while funded.
- Falsification test: grant `GUARDIAN_ROLE` to an attacker on `def_p` → attacker can
  `pauseAll()`/`tripCircuitBreaker()`.
- Verdict: **NOT PROVEN** (admin-plane changes while funded are unmodelled).

**T-67 Timelock `queue` / `execute` / `cancel` (OpenZeppelin `TimelockController`)** — §2? No
- Before: timelock state as-is.
- Preconditions: proposer role to queue, executor role to execute after `minDelay` (24 h),
  canceller (guardian) to cancel.
- State changes: timelock operation queue/execution/cancellation. Execution performs the
  queued calls (which are themselves T-19/T-34/T-41/etc. transitions, now with the
  timelock as `msg.sender`).
- After: the queued transition executes (or not).
- Accounting equation: per the executed call.
- Invariant proof: the timelock is the enforcement mechanism for B-FUND/B-PAUSE/drain
  ordering — but NO timelock contract exists in the repo (8.5.2 review §5.4 N9, still
  true: no `TimelockController` in `contracts/`), no timelock address is named, and the
  single-EOA proposer+executor collapse is recorded as residual O-D3. The design's
  "proposer ≠ executor" requirement is a deployment-record item, not an on-chain property.
- Falsification test: n/a (no contract to test against) — which is itself the finding.
- Verdict: **NOT PROVEN** (mechanism does not exist in the repo; separation is a
  deployment-record assertion).

### Group L — EntryPoint-side transitions

**T-68 `_compensate(beneficiary, collected)` (bundler payment)** — §2? No
- Before: `collected` = Σ charges from the bundle's ops (already deducted from `D_p`
  via prefund debits and `_postExecution` accounting).
- Preconditions: end of `handleOps` (`EntryPoint.sol:174-196`).
- State changes: `collected` wei transferred to the bundler `beneficiary`.
- After: the EntryPoint's held prefunds are paid out; `D_p` already reflects the charges.
- Accounting equation: `ΔD_p = 0` at this step (the charge was already booked in T-13/T-14/
  T-16/T-18); `Δ(beneficiary balance) = +collected`.
- Invariant proof: no additional `Ψ_p` effect — the payment is the settlement of amounts
  already deducted. Correctly outside §2's scope (it is the EntryPoint's own bookkeeping),
  but it is the reason the prefund debit (T-13) is not "lost" money: the debit is held by
  the EntryPoint and either refunded or paid to the bundler.
- Falsification test: run a bundle; assert `Σ ΔD_p` over the bundle equals `collected` paid
  to the beneficiary plus refunds.
- Verdict: **PASS** (accounting-neutral at this step; correctly outside §2 — included here
  to show the enumeration considered it and it is benign).

**T-69 Nonce consumption (`_validateAndUpdateNonce`)** — §2? No
- Before: account nonce `n`.
- Preconditions: op passes validation (`EntryPoint.sol:650` region; `NonceManager.sol:36`).
- State changes: nonce incremented/consumed (outer frame — survives even a reverted `postOp`,
  8.5.2 review §1.3 eq. 2).
- After: the userOpHash cannot be replayed.
- Accounting equation: all `D/E/R/S` deltas 0.
- Invariant proof: no accounting effect; the nonce consumption is what makes the reverted-`postOp`
  charge permanent and unrepeatable (T-16) and closes the duplicate-hash/double-inclusion
  variants (8.5.2 review §2.1).
- Falsification test: submit the same UserOp twice → second fails AA25 (invalid nonce).
- Verdict: **PASS** (accounting-neutral; correctly outside §2 — included to show the
  enumeration considered it).

**T-70 `handleAggregatedOps` (signature-aggregated bundles)** — §2? No (same accounting as `handleOps`)
- Before/after: same as T-13–T-16 per op, with an aggregator validating signatures for the
  whole bundle (`EntryPoint.sol:202-280`).
- State changes: per-op identical to `handleOps`; plus `SignatureAggregatorChanged` events.
- Accounting equation: per-op identical.
- Invariant proof: inherits T-13–T-16 (including their FAILs). The aggregator adds no
  accounting step; it cannot change `D_p`/`E_p`/`R_p`.
- Falsification test: run an aggregated bundle with a reverting `postOp`; assert the charge
  and rollback behaviour match T-16 exactly.
- Verdict: **NOT PROVEN** (inherits T-14/T-16; no separate §2 row needed, but the §2 table
  does not state its scope covers aggregated bundles).

## 4. B-C14 verdict: DISPROVEN

**Verdict: B-C14 is DISPROVEN** — on BOTH readings of the claim.

### 4.1 The literal reading ("no transition outside the §2 table exists in the shipped code")

FALSE. The §2 table has 9 rows. This audit independently enumerates 70 state-changing
transitions (T-01–T-70) in the system the design describes (the shipped contracts plus the
specified-but-unimplemented B mechanisms). 61 of them are outside the §2 table. Even
restricting to transitions that exist IN CODE TODAY (excluding specified-only B mechanisms),
the count outside §2 is 50+, including: direct permissionless deposit (T-02), native
receipt (T-04), `markValidated` (T-06), batch/expiry release (T-08/T-09), stake lifecycle
(T-21/T-22/T-23), native withdrawal (T-24), defender recording/trip/reset/pause (T-27–T-32),
paymaster pause/unpause (T-37/T-38), every pointer/wiring setter (T-42–T-46/T-49/T-50),
`updatePolicy` (T-41), registry lifecycle/authorization/rollovers (T-51–T-54), stream
lifecycle (T-57–T-60), NFT operations (T-63/T-64), and ownership/admin changes (T-65/T-66).
Most of these do not move `D_p`/`E_p`/`R_p` — but B-C14 as written does not scope itself to
accounting transitions; it says "no transition ... exists in the shipped code". As written
it is false by a large margin.

### 4.2 The accounting-scoped reading ("no transition outside §2 moves `D_p`/`E_p`/`R_p`/`R*_p` or the accounting counters")

FALSE as well. Counterexamples — each is a reachable transition that moves accounting state
and is absent from §2 (or present but mis-specified):

| # | Counterexample transition | Accounting state it moves | §2 status |
|---|---|---|---|
| CE-1 | T-02 direct `EntryPoint.depositTo(pm_p)` (permissionless) | `D_p += v`, `F_p += v`; bypasses B-FUND; `IN_p` does not move (masks drain) | Absent |
| CE-2 | T-16 reverted `postOp` — the §2 row claims `R_p -= w` in the reverting tx; in fact `R_p` is UNCHANGED in that tx (rollback) and the release happens later (T-07/T-09/T-10) | `R_p` (row is false) + `Ψ_p` drop understated (`ΔD`, not `ΔD − w`) | Present but wrong |
| CE-3 | T-11/T-14 settle — §2 claims `R_p -= w` and `F_p += w`; code releases the FULL `reservedAmount` and final-state `F_p` is unchanged (or falls by `ΔD − w`) | `R_p`, `F_p` (row is false) | Present but wrong |
| CE-4 | T-61 stream split — settle debits `E_p` by `basePortion` only; the float absorbs the entire `streamPortion` per op | `E_p`, `F_p` (row omits it) | Absent from the row |
| CE-5 | T-13 validation — EntryPoint debits `D_p` by `prefund` BEFORE validation (`EntryPoint.sol:536-537`); §2 row omits it, so `Ψ_p` can read negative mid-bundle and Theorem B-1's "at all times" fails | `F_p` (row is incomplete) | Present but wrong |
| CE-6 | T-18 low-prefund charge — full `prefund` charged, no `postOp`, no settlement bookkeeping, `S_p` blind | `D_p`, `F_p` | Absent |
| CE-7 | T-12 settle-failure inside `postOp` — deposit charged + escrow debited, `R_p` NOT decremented (`Ψ_p` falls with no offset) | `R_p`, `Ψ_p` | Absent |
| CE-8 | T-33 `resetCap` — re-baselines `D0_p`/`S0_p`/`U0_p`/`capCommitted_p`; `SHORT_p` interaction undefined (forgives or corrupts the drain baseline) | `SHORT_p` (via `D0_p`) | Absent |
| CE-9 | T-26 B-U-COUNTER — `unrecordedSpend_p += settledCost` in the `recordSpend` catch block | `unrecordedSpend_p` (cap input) | Absent |
| CE-10 | T-05 `reserve()` — B-CAP-RESERVE `capCommitted_p += w_i` (and the §2 float/escrow gate is absent from code) | `capCommitted_p` (cap input) | Absent from the row |
| CE-11 | T-41 `updatePolicy` — can raise `maxGasPerTx` (→ `WORST_p`/`W′`/`H_p`/`C_p` stale), re-point `paymaster` with `D_p > 0`, re-point `sponsor` with `D_p > 0` | Accounting CONSTANTS + registry binding | Absent |
| CE-12 | T-21/T-24 `withdrawStake`/`withdrawNative` — value-out paths with no gate and no custody rule, contradicting Withdrawal §2.1's "every value-out path" enumeration | `St_p`, native balance `B` | Absent |
| CE-13 | T-55 registry `recordSpend` — writes the SHARED global total that the code's `checkGlobalCaps` reads (cross-policy coupling, falsifying B-2 as implemented) | Shared registry global total | Absent |
| CE-14 | T-39 B-DRAIN — the identity as specified is degenerate (`SHORT_p ≡ 0`, Y-3), so the halt can never fire as written | `SHORT_p` | Absent (and broken) |

### 4.3 Consequences for the claims register

- **B-C14: DISPROVEN** (was NOT PROVEN). The §2 table is not a complete enumeration under
  either reading, and three of its nine rows (R2, R3, R9) are mis-specified.
- **B-C1 (Theorem B-1 by induction over §2): NOT PROVEN — downgraded.** The induction's
  transition list is incomplete (CE-1, CE-6, CE-7, CE-8, CE-9, CE-10, CE-11, CE-13) and
  three of its steps use false equations (CE-2, CE-3, CE-5). The per-op bounds (I-FRAME,
  minimum-float rule) still plausibly bound each individual drain, but the induction AS
  WRITTEN does not prove the invariant: it does not cover all transitions, and its
  settle/validation/revert steps are wrong. The honest status is: the invariant is
  PLAUSIBLE conditional on (a) the corrected equations in §1 of this audit, (b) the §2
  gates actually shipping in code (they do not, today), and (c) a re-run of the induction
  over the corrected, complete list.
- **B-C2 (Theorem B-2): NOT PROVEN as implemented.** The proof's write-set enumeration omits
  the shared registry global total (CE-13) and the shared NFT state (T-63/T-64). As
  SPECIFIED (B-SETTLED: defender reads its own `_totalSpent`; registry figures
  informational only) the coupling is removed — but only if the unnamed M-A rewire of
  `checkGlobalCaps` ships (T-25). The structural part (per-paymaster deposits) holds;
  the "no shared-state channel" part does not, for the shipped code.
- **B-C3 (Theorem B-3): PROVEN for the charge attribution** (EntryPoint deposit keyed by
  paymaster — verified in code, `StakeManager.sol:38-66`; `EntryPoint.sol:536-537`,
  `:730-747`), **NOT PROVEN for the bound** as far as it relies on B-C14's completeness
  (the low-prefund path CE-6 and the settle-failure path CE-7 are bounded by `W′` only via
  I-FRAME, which is itself provisional — B-C4).
- **B-C9 (combined withdrawal gate): NOT PROVEN as a property of the shipped code.**
  The gate is correctly specified for `withdrawFromEntryPoint` (T-19) but does not exist
  in code, and Withdrawal §2.1's "every value-out path" enumeration omits T-21/T-24 (CE-12).

### 4.4 What would be needed to prove B-C14 (or its accounting-scoped form)

1. Correct §2 R2 (settle), R3 (reverted `postOp`), R9 (validation) per §1 (T-11/T-13/T-16),
   including the stream split, the prefund debit, and the frame/penalty leak.
2. Add rows for CE-1 (direct deposit), CE-6 (low-prefund), CE-7 (settle failure), CE-8
   (`resetCap`), CE-9 (B-U-COUNTER), CE-10 (`capCommitted_p`), CE-11 (`updatePolicy`),
   CE-12 (stake/native value-out), CE-13 (registry global-total write), and the
   `evaluateAndTrip`/`resetCap` timestamp writes.
3. Resolve the T-03 gate contradiction (Y-2) and the B-DRAIN identity (Y-3).
4. State explicitly whether B-C14's scope is "all state-changing transitions" or only
   "`D/E/R`-moving transitions" — and, for the latter, prove the non-`D/E/R` transitions
   cannot affect the accounting (e.g. by showing validation/admission inputs are the only
   channel, and enumerating THOSE — T-41/T-51–T-54/T-57–T-60/T-63/T-64 change admission
   inputs and are currently unanalysed).

## 5. Per-transition verdict table

| ID | Transition | §2? | Verdict |
|---|---|---|---|
| T-01 | `depositToEntryPoint` | Partial (R8) | NOT PROVEN |
| T-02 | Direct `EntryPoint.depositTo` (permissionless) | No | FAIL |
| T-03 | `creditEscrowFromFloat` | Yes (R6) | FAIL |
| T-04 | `receive()` native deposit | No | NOT PROVEN |
| T-05 | `reserve()` | Yes (R1) | NOT PROVEN |
| T-06 | `markValidated` | No | PASS |
| T-07 | `release()` | Yes (R4) | PASS |
| T-08 | `releaseAll()` | No | PASS |
| T-09 | `releaseExpired()` (permissionless) | No | NOT PROVEN |
| T-10 | `markFailed()` | Yes (R5) | PASS |
| T-11 | `settle()` (reservation reconciliation) | Partial (R2) | FAIL |
| T-12 | `settle()` fails inside `postOp` | No | NOT PROVEN |
| T-13 | Validation / in-flight (prefund debit) | Yes (R9) | FAIL |
| T-14 | Successful `postOp` / settle(w) | Yes (R2) | FAIL |
| T-15 | Target-reverted op (`opReverted`) | No | NOT PROVEN |
| T-16 | Reverted `postOp` (`postOpReverted`) | Yes (R3) | FAIL |
| T-17 | Validation failure / preflight drop | No | PASS |
| T-18 | Low-prefund charge path | No | NOT PROVEN |
| T-19 | `withdrawFromEntryPoint` | Yes (R7) | NOT PROVEN |
| T-20 | `withdrawEscrow` / `cancelEscrow` | No | NOT PROVEN |
| T-21 | `withdrawStake` | No | FAIL |
| T-22 | `unlockStake` | No | PASS |
| T-23 | `addStake` | No | PASS |
| T-24 | `withdrawNative` | No | FAIL |
| T-25 | `defender.recordSpend` | No | NOT PROVEN |
| T-26 | B-U-COUNTER increment | No | NOT PROVEN |
| T-27 | `recordAttempt` / `recordFailure` | No | PASS |
| T-28 | `markUsed` | No | PASS |
| T-29 | `evaluateAndTrip()` | No | NOT PROVEN |
| T-30 | `tripCircuitBreaker` | No | PASS |
| T-31 | `resetCircuitBreaker` | No | PASS |
| T-32 | `pauseAll` / `unpauseAll` (defender) | No | PASS |
| T-33 | `resetCap()` | No | NOT PROVEN |
| T-34 | Defender parameter setters (×4) | No | NOT PROVEN |
| T-35 | `setPaymasterCaller` | No | PASS |
| T-36 | Defender `setRegistry` | No | NOT PROVEN |
| T-37 | Paymaster `pause()` | No | NOT PROVEN |
| T-38 | Paymaster `unpause()` | No | PASS |
| T-39 | B-DRAIN halt activation | No | FAIL |
| T-40 | B-STALE halt activation | No | FAIL |
| T-41 | `updatePolicy` | No | FAIL |
| T-42 | Pointer setters (paymaster/reservation/defender/stream) | No | NOT PROVEN |
| T-43 | `setReserver` | No | NOT PROVEN |
| T-44 | `setGuardian` | No | NOT PROVEN |
| T-45 | `setStream` / `clearStream` | No | NOT PROVEN |
| T-46 | `setSpender` (stream) | No | NOT PROVEN |
| T-47 | B-FLAG flip | No | NOT PROVEN |
| T-48 | Redeploy-on-migration composite | No | NOT PROVEN |
| T-49 | `setPolicyAllowed` | No | NOT PROVEN |
| T-50 | `setLegacyPaymasterDataAllowed` | No | NOT PROVEN |
| T-51 | `createPolicy` | No | NOT PROVEN |
| T-52 | `activatePolicy` / `pausePolicy` / `revokePolicy` | No | NOT PROVEN |
| T-53 | `authorizeUser` / `revokeAuthorization` | No | NOT PROVEN |
| T-54 | `rollover()` / `rolloverHour()` / `rolloverWindow()` | No | NOT PROVEN |
| T-55 | `registry.recordSpend` / `recordStreamDailySpend` | No | FAIL |
| T-56 | B-FUND funding gate | No | NOT PROVEN |
| T-57 | `createStream` | No | NOT PROVEN |
| T-58 | `pauseStream` / `unpauseStream` | No | NOT PROVEN |
| T-59 | `cancelStream` | No | NOT PROVEN |
| T-60 | `checkpointStream` (permissionless) | No | NOT PROVEN |
| T-61 | `spendFromStream` (in `postOp`) | No | FAIL |
| T-62 | Stream `setRegistry` (spender side effect) | No | NOT PROVEN |
| T-63 | NFT mint/burn/gift/transfer | No | PASS |
| T-64 | NFT admin setters | No | NOT PROVEN |
| T-65 | `transferOwnership` / `renounceOwnership` | No | NOT PROVEN |
| T-66 | `grantRole` / `revokeRole` | No | NOT PROVEN |
| T-67 | Timelock queue/execute/cancel | No | NOT PROVEN |
| T-68 | `_compensate(beneficiary)` | No | PASS |
| T-69 | Nonce consumption | No | PASS |
| T-70 | `handleAggregatedOps` | No | NOT PROVEN |

**Totals (70 transitions): PASS 17, FAIL 13, NOT PROVEN 40.**
Of the 9 §2 rows: 1 PASS-equivalent in isolation (R4/R5 are individually correct — T-07/T-10),
4 FAIL (R2, R3, R6, R9), 3 NOT PROVEN (R1, R7, R8), 1 split (R2's `settle` also covers T-15,
which is unmentioned). No §2 row is PASS as a complete specification of its transition.

## 6. New contradictions found (Y-series)

**Y-1 — §2 R2's arithmetic is internally inconsistent.** "`F_p − R_p` increases by `w − w = 0
net" (Accounting Proof §2). Under the row's own premises (`F_p += w`, `R_p -= w`),
`Δ(F_p − R_p) = +2w`, not 0. The correct final-state value is `+reservedAmount − (ΔD − w)`
(see T-11). The row's proof step is false on its face, before any code is consulted.

**Y-2 — The `creditEscrowFromFloat` gate is specified two different ways.** Accounting §2 R6:
`amount ≤ F_p − R_p − H_MIN_FLOAT_p` (preserves the 10·W′ minimum). Accounting §5 /
Withdrawal §2.1: `amount ≤ min(F_p − R_p, D_p − R_p − H_p)` (preserves the (10U+1)·W′
target). For `U = 3`, `H_p ≈ 0.0405` vs `H_MIN_FLOAT_p = 0.01309` — the two gates differ by
`0.0274` ether of headroom. Same function, opposite answers for the same call (T-03).

**Y-3 — The B-DRAIN identity is degenerate: `SHORT_p ≡ 0` as specified.** Defender §4:
"`SHORT_p = max(0, (D0_p + IN_p − OUT_p − S_p) − B_p)` where `B_p` is the expected deposit
balance implied by the recorded accounting (`D0_p + IN_p − OUT_p − S_p`)". The subtrahend
`B_p` is DEFINED as the minuend, so `SHORT_p = max(0, X − X) = 0` identically. The intended
formula is evidently `max(0, expected − ACTUAL)` with actual = live `D_p`, but that is not
what is specified — and the falsification test ("assert `SHORT_p` tracks the cumulative
reverted charge") cannot pass against the specified formula. Compounding errors in the same
mechanism: (a) `IN_p` is defined as "top-ups + escrow credits", but `creditEscrowFromFloat`
does not change `D_p` (counting it fabricates a false drain signal); (b) direct
`EntryPoint.depositTo` (T-02) bypasses `IN_p` entirely (masks a real drain); (c) it is
unspecified whether `OUT_p` includes `withdrawStake`/`withdrawNative` (which do not touch
`D_p`); (d) the `resetCap` interaction is unspecified (T-33). The mechanism at the centre
of the reverted-drain visibility claim cannot fire as written.

**Y-4 — `resetCap()`'s effect on `SHORT_p` is undefined.** Defender §6 specifies the snapshot
triple and the `U0_p`/`capCommitted_p` re-baseline but never mentions `IN_p`/`OUT_p`. Either
they are not reset (then the post-reset `SHORT_p` mixes a new `D0_p` with old cumulative
counters — garbage) or they are reset (then the reset FORGIVES the accumulated drain and
clears the B-DRAIN halt — unstated). The design's I-DRAIN invariant has no defined value
across a reset.

**Y-5 — The §2 table double-counts the reservation release on the revert path.** R3
(reverted `postOp`) claims `R_p -= w`; R5 (`markFailed`) claims `R_p -= amount`. In the
code, the revert releases NOTHING in the reverting tx (rollback, T-16) and the later
`markFailed` releases the FULL `reservedAmount` once. Applied as written, R3+R5 decrement
`R_p` by `w + reservedAmount` for one reservation — understating live reservations and
overstating `Ψ_p` (over-admission). The correct model is R3: `ΔR_p = 0`; R5: `ΔR_p =
−reservedAmount`.

**Y-6 — B-STALE's predicate has no specified writer.** Defender §5 defines the halt as
"validation reverts if `lastEvaluateAndTripAt` is older than `2W_p`", but no sentence in
the 8 docs states that `evaluateAndTrip()` (or anything else) WRITES `lastEvaluateAndTripAt`.
In code the field does not exist and `evaluateAndTrip()` writes nothing except the trip.
An unwritten timestamp sits at 0 and B-STALE halts every policy permanently — or the
predicate cannot be evaluated at all. Manual trips (T-30) and cap resets (T-33) also never
update it (unspecified).

**Y-7 — `updatePolicy` can re-point the paymaster and the sponsor with live funds, and can
invalidate `W′`.** Withdrawal §3.2 claims sponsor changes "revert while `D_p > 0`" and
§5.2 claims migration requires drain-first — but `updatePolicy` (`GasPassRegistry.sol:417-451`)
has NO `D_p`/`R_p` check (only a PAUSED requirement for loosening changes), and the design
names no enforcement site for either gate (the freeze table row 14 just points back at
§3.2 — circular). Raising `maxGasPerTx` via the same function invalidates `W′`/`H_p`/`C_p`
with no re-derivation (B-CONFIGURE runs once). One transition breaks three design claims.

**Y-8 — Theorem B-2's write-set enumeration omits the shared registry global total.**
Accounting Proof §3: "The registry is shared but holds no funds and its per-row writes are
keyed by `POLICY_ID`". True for per-row writes; false as a completeness claim: `postOp`
writes the GLOBAL total (`registry.recordSpend`, `GasPassPaymaster.sol:1883`), and the
shipped `checkGlobalCaps` READS that global total (`SelfDefendingController.sol:470-474`).
Under the code, policy P's spend consumes policy Q's cap headroom — cross-policy coupling
through shared STATE, not just shared code. The design's B-SETTLED rule removes it only if
the M-A rewire of `checkGlobalCaps` ships, which the 8.5.3 docs never explicitly name
(T-25). The proof's exception "(a) a one-bundle delay" and "(b) shared-code assumption"
do not cover a shared-state read.

**Y-9 — The P-FREEZE-B table misses at least four setters (same error class as 8.5.2's).**
The design prides itself on correcting the 8.5.2 inventory ("S3 found 2 setters the 8.5.2
inventory missed", Withdrawal §6) — but the corrected 15-row table still omits:
`setReserver` (reservation, `SponsorshipReservation.sol:459` — controls the B.1 grief actor
set, T-43), `setGuardian` (paymaster, `GasPassPaymaster.sol:897` — hands out the pause power,
T-44), `setStream`/`clearStream` (paymaster, `:927`/`:941` — reroute future settlement splits,
T-45), and the stream `setRegistry` spender side effect (T-62). It also omits
`transferOwnership` (T-65) and role grants (T-66), which can undo the timelock anchor after
funding. Total state-changing admin functions across the unit: 22 (paymaster 9, reservation 4,
defender 6, stream 2, registry `updatePolicy` 1); the table covers 15 rows, of which row 3
("any pointer setter") is a catch-all that does not cover authorization/wiring/ownership setters.

**Y-10 — "The setters themselves validate ranges" is false against the code.** Defender §9
residual risk: "the setters themselves validate ranges". The defender's setters
(`SelfDefendingController.sol:646-679`) have NO bounds checks: cap 0 = unlimited, threshold
0 = trip off, window 0 = trip off, window has no multiple-of-60 or `[600, 86400]` enforcement.
The ranges exist only in the B-CONFIGURE script spec (off-chain). A script is not a trust
root ("the chain is", Defender §9) — yet the on-chain setters enforce nothing, so a
misconfigured or malicious admin call disables the backstop with no on-chain resistance
(8.5.2 review X-23/N11, unclosed in code).

**Y-11 — B-CONFIGURE step 4 ignores `δ_race`.** Defender §9 sets `C_p := D0 − H_p` with no
`δ_race` subtraction. Defender §8 says if B-CAP-RESERVE is NOT adopted, "`δ_race ≤
(10·U_p − 1) × WORST`" must be "carried as the bound and the cap sized against it"
(O-B-12). The Configure derivation does not size the cap against it — so under the
RECOMMENDED-but-optional ledger, the derived cap is too large by up to `δ_race`
(`29 × WORST ≈ 0.0354` ether at `U_p = 3`). The derivation and the race bound are
specified in the same document and contradict each other.

**Y-12 — Reservation §4's recovery table conflates two different cancel cases, and claims
expiry "clears without action".** (a) "Operation's `postOp` reverts: reservation is released
by the revert path (`markFailed()` on the reverted frame)" — FALSE: a `markFailed()` call
inside the reverted frame rolls back with the frame (T-16); the release happens later via a
separate transaction, if anyone calls it. (b) "Reservation expires: `R_p` decreases on
expiry (lazy expiry at next interaction, or `markFailed()`)" — there is NO lazy expiry in
code; the only expiry transition is the explicit permissionless `releaseExpired` (T-09),
and "clears the lock without action" (Accounting §9) is false — it clears only when someone
pays gas to sweep it. (c) The cancel row ("cancel settles base-only via re-validation
re-pinning") holds only for ops validated AFTER cancellation; in-flight ops revert (T-59).

## 7. Design-vs-code cross-check (mechanisms the design describes as present or as existing behaviour)

| Design claim | Code truth |
|---|---|
| B-LEDGER escrow ledger `escrowBalance[p]` inside `pm_p` (Option B Design §2; Accounting §0) | ABSENT — zero escrow state/functions in `contracts/` (grep: no hits). Same false-"already present" class as 8.5.2 X-5. |
| `creditEscrowFromFloat`, `withdrawEscrow`, `cancelEscrow`, `fundPolicy` (Accounting §2; Withdrawal §2; 8.5.2 E10) | ABSENT — none of these functions exist in code. |
| `pointerAgreement_p()`, `IN_p`/`OUT_p`, `SHORT_p`, `D0_p`/`S0_p`, `resetCap`, `unrecordedSpend_p`, `capCommitted_p`, `lastEvaluateAndTripAt`, B-FLAG (Withdrawal §5; Defender §§4–6, §8; Option B Design §2) | ABSENT — all specified-only; zero hits in `contracts/` and `scripts/`. |
| Combined withdrawal gate on `withdrawFromEntryPoint` (Accounting §5; Withdrawal §2) | ABSENT — `GasPassPaymaster.sol:974-980` is ungated with arbitrary `to` (live hole, 8.5.2 N1/N2). |
| B-CUSTODY: "every value-out function requires `to == sponsor(p)`" (Withdrawal §3.1) | FALSE for `withdrawStake` (`:1013`, arbitrary `to`) and `withdrawNative` (`:1020`, arbitrary `to`); and the `withdrawFromEntryPoint` signature itself takes an arbitrary `to`, which B-CUSTODY says must not exist. |
| B-11: `_isAllowedTarget` hard-excludes reservation contract AND defender (Reservation §2.1) | ABSENT — excludes paymaster, registry, EntryPoint, stream controller only (`GasPassPaymaster.sol:2191-2200`); reservation and defender are NOT excluded. (Stated as a code fix to make, honestly — but it is not in the shipped code, so the intra-bundle closure it provides is specified-only.) |
| B-R1c funding-time exclusion check; B-FUND gates (Withdrawal §4) | ABSENT — `depositToEntryPoint` (`:966`) enforces nothing; and T-02 bypasses it entirely. |
| M7 pause/cancel revert while `liveByStream > 0` (Option B Design §1.2, "NON-droppable") | ABSENT — `pauseStream`/`cancelStream` (`GasStreamController.sol:257-271`, `:359-381`) have no `liveByStream` check. |
| `recordSpend` undercount closed by B-U-COUNTER (Defender §8) | ABSENT — no counter; `postOp` try/catch only emits `DefenderReportFailed` (`GasPassPaymaster.sol:1941-1945`). |
| `checkGlobalCaps` reads defender's own `_totalSpent` (B-SETTLED, Defender §1; M-A) | FALSE in code — reads registry base-only GLOBAL total (`SelfDefendingController.sol:470-474`). The rewire is implied, never explicitly named. |
| "The setters themselves validate ranges" (Defender §9) | FALSE — defender setters have no bounds checks (`:646-679`). |
| `settle()` releases the reservation by the settled amount (Accounting §2 R2) | FALSE — releases the FULL `reservedAmount` (`SponsorshipReservation.sol:659-695`). |
| Reservation expiry "clears the lock without action" (Accounting §9) | FALSE — only via explicit `releaseExpired` (T-09). |
| Sponsor-change gate "reverts while `D_p > 0`" (Withdrawal §3.2) | ABSENT — `updatePolicy` has no `D_p` check (`GasPassRegistry.sol:417-451`). |
| Timelock anchoring: "owner MUST be TimelockController" (Withdrawal §4.1) | NO timelock contract exists in the repo (8.5.2 N9, still true); the Configure script asserts ownership at Configure time only, and `transferOwnership` (T-65) is unfrozen. |
| `evaluateAndTrip()` writes `lastEvaluateAndTripAt` (needed by B-STALE, Defender §5) | NEVER SPECIFIED; field does not exist; function writes nothing but the trip. |
| Validation writes no state (paymaster-side) | TRUE in code (view-only checks; `recordAttempt` is in `postOp`). BUT EntryPoint-side validation debits the prefund (`EntryPoint.sol:536-537`) — the §2 R9 row omits this. |
| EntryPoint v0.7.0 semantics as cited (no `postOp` retry; `PostOpReverted` is an error; charge `min(actualGasCost, prefund)`; state rollback) | CONFIRMED first-hand against `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` (v0.7.0): `_postExecution` `:685-752` (try/catch → `revert PostOpReverted`, `:707-712`; postOp SKIPPED in `postOpReverted` mode, `:704-706`; 10% unused-execution-gas penalty, `:720-729`; charge capped at prefund, `:730-747`); prefund debit at validation, `:536-537`; `depositTo` permissionless, `StakeManager.sol:63`; `withdrawTo`/`withdrawStake` per-caller, `:112-145`. |

## 8. Open items for the coordinator

1. **B-C14 is DISPROVEN** (was NOT PROVEN). The §2 table needs correction (R2/R3/R9) and
   extension (at minimum CE-1, CE-6, CE-7, CE-8, CE-9, CE-10, CE-11, CE-12, CE-13) before
   any induction over it can be re-run. Recommend the coordinator NOT carry B-C1 as
   "PROVEN conditional on I-FRAME + minimum-float rule" — the induction's steps are wrong,
   not merely conditional.
2. **Y-3 (B-DRAIN identity) is the single most load-bearing defect**: the reverted-drain
   visibility claim — the property the whole B defender design exists to provide — is
   specified with a degenerate formula. Fix the identity (`SHORT_p = max(0, expected −
   actual)`), define `IN_p`/`OUT_p` over ACTUAL deposit movements only (excluding
   `creditEscrowFromFloat`, including direct `depositTo`), and define the `resetCap`
   interaction, before any B-DRAIN test is written.
3. **Y-7 (`updatePolicy`) needs a decision**: freeze gas-cap/paymaster/sponsor fields while
   funded (or re-derive `W′`/`H_p`/`C_p` on every loosening update), and state the
   enforcement site for the sponsor gate. As it stands, one registry call invalidates the
   accounting constants and the migration ordering.
4. **Freeze table needs a second correction pass** (Y-9): add `setReserver`, `setGuardian`,
   `setStream`/`clearStream`, the stream-`setRegistry` spender side effect, and ownership/
   role changes — or explicitly scope the table to pointer setters only and handle the
   others elsewhere. The table's current claim ("the corrected 15-setter freeze table")
   repeats the 8.5.2 inventory error it claims to fix.
5. **Scope statement needed for B-C14's successor claim**: "all state-changing transitions"
   vs "`D/E/R`-moving transitions" (§4.4). If the latter, the admission-input transitions
   (T-41/T-51–T-54/T-57–T-60/T-63/T-64) still need analysis, because they change what the
   accounting gates admit.
6. **Measurement dependencies (not re-verified here — Sergeant 1/3 territory, noted for
   completeness):** I-FRAME (FRAME ≤ 5,000, OVH ≤ 6,000 — provisional, test 19B), the B-unit
   binding postOp (612,104/624,104 — analytic, test 15B), validation ≤ 270,000 (test 16B).
   None of these affect the B-C14 verdict, which is a completeness/correctness verdict on
   the SPECIFICATION, not on the measurements.
7. **No new live holes introduced by this audit's reading beyond those already recorded:**
   the `withdrawFromEntryPoint` ungated hole, the `withdrawStake`/`withdrawNative`
   arbitrary-destination paths, and the `updatePolicy` re-pointing are all present in the
   CURRENT code at HEAD `d1a56ee` (design-only phase; no escrow is funded today, so no
   live exposure — same caveat as the 8.5.2 review §2.3). They must be closed in the same
   change as any B implementation, not as a follow-up — the 8.5.2 review's RD-14 §6 rule.
