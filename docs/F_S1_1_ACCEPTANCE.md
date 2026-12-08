# F-S1-1 Acceptance Record — option (a): accept fail-closed

**Phase:** 8.5.11, Sergeant 1 · **Status:** F-S1-1 blocker REMOVED (option (a))
**Date:** 2026-12-08 · **Repo:** `~/workspace/pharos-gaspass/`, HEAD `fefda22` (Phase 8.5.10)
**Scope:** record + off-chain monitor + runbook ONLY. No contract code was added,
changed, or weakened. No deployment, no live transaction, no PHRS, no private key.
**Verdict:** the project is STILL FAIL overall until closer 12 passes. This record
only removes the F-S1-1 blocker so closer 12 can run.

## 1. The exact brick condition

F-S1-1 (HIGH, PROVEN by test in 8.5.8,
`tests/regression/Phase858Sergeant1.t.sol::test_oe1_directDepositTripsLowerSideNotUpper`):

- **Trigger.** Any address — permissionless, no allowlist, no sender tag —
  calls `EntryPoint.depositTo(paymaster)` (a *direct* deposit, bypassing the
  paymaster's mediated `depositToEntryPoint`) with a cumulative unattributed
  surplus above δ:

  ```
  D_live − E_p > δ,   δ = FUNDING_DELTA = 0.001 ether
  ```

  where `D_live` is the paymaster's live EntryPoint deposit (`getDeposit()`)
  and `E_p` is the mediated funding ledger
  (`fundedTotal − settledSpent − withdrawnTotal + ledgerAdjustment`).
  Equivalently, at prefund 0:

  ```
  SHORT_obs = E_p − D_live < −δ
  ```

  A single donation of 0.002 ether bricks; so do 25 × 0.0004 ether — the
  check is cumulative, so splitting does not evade it (8.5.5 test 6).
  The other side of the same check, `SHORT_obs > H_halt`
  (`H_halt = FUNDING_HALT_BOUND = 0.06 ether`), is a *shortfall* halt
  (unaccounted outflow) — a halt, but NOT the F-S1-1 donation brick.

- **Why it is permanent with the shipped code.** The two-sided validation
  check (`-δ ≤ SHORT_obs ≤ H_halt`, check 2b in `validatePaymasterUserOp`)
  reverts every sponsored-op validation with `UnaccountedSurplus`.
  `rebaselineDeposit()` — the only function that writes `ledgerAdjustment` —
  reverts with the *same* error on a surplus above δ: the §7.4 surplus cap
  lets a rebaseline adopt unattributed surplus ONLY up to δ, never above it,
  instead of laundering the gap into the ledger. And no shipped function
  reduces `D_live` without moving `E_p` equally: `withdrawFromEntryPoint`
  debits `withdrawnTotal`, so `SHORT_obs` is invariant under every
  ledger-tracked flow (mediated deposits, withdrawals, settled ops all move
  `E_p` and `D_live` together). The gap therefore cannot be closed in place.
  The unit stays halted for that policy **forever**.

- **What does NOT brick a unit.** A direct deposit of ≤ δ in total
  (`SHORT_obs ≥ −δ`) is inside the band: validation accepts ops, and a
  paused `rebaselineDeposit()` can adopt it as a logged funding event
  (8.5.8, `test_oe1_directDepositInBandAdoptedByRebaseline`). Normal
  mediated funding, settled spend, and legitimate withdrawals never move
  `SHORT_obs`. Stake (`addStake` / `withdrawStake`) is outside the `E_p`
  accounting and never affects the float.

## 2. What fail-closed means, operationally

- **Sponsored ops for that policy halt.** Every `validatePaymasterUserOp`
  for the bricked unit reverts `UnaccountedSurplus`. No sponsored op can
  execute through it, now or later, until the unit is replaced (see §4).
- **The deposit is NOT lost.** Funds are not at risk — only availability.
  The full EntryPoint deposit still sits under the bricked paymaster.
  The *attributed* part (`E_p`, minus committed reservations `R` and the
  float target `H = 0.0406286 ether`) remains withdrawable to the custody
  recipient (the bound policy's sponsor) through the ledger-based `min`
  withdrawal gate (`withdrawFromEntryPoint`); the gate's `min` of the
  ledger allowance and the live allowance means the direct deposit can
  never inflate what is withdrawable. Only the *surplus* itself
  (`D_live − E_p`, > δ) is locked in the bricked unit's deposit: no
  withdrawal debits `D` without debiting `E_p` by the same amount, so
  `SHORT_obs` never moves and the surplus can never be extracted through
  the paymaster. It is written off with the unit (see the runbook).
- **Escrow / float accounting is unchanged.** The funding ledger, the
  reservation accounting, and the defender caps are untouched by the
  brick; nothing is re-anchored, nothing is silently absorbed.
- **Blast radius is one policy unit.** Per-policy isolation (B-1:1) holds:
  other units, other policies, the shared registry, and the NFT are
  unaffected. The attacker gains nothing — the donated funds are locked,
  buy no sponsored op, and cannot be recovered by the attacker (withdrawals
  pay only the custody recipient, the sponsor).

## 3. Rationale: option (a) over option (b)

Option (b) — an owner override / adopt-surplus escape hatch — was NOT
implemented, for these reasons:

1. **No new privileged function, no new attack surface.** Option (a) adds
   zero on-chain code (paymaster stays 24,490 B, 86 B under the EIP-170
   limit; validate worst 297,329 vs the 300k floor and postOp 626,456 vs
   the 650k floor are untouched). Option (b) would add a privileged path
   whose entire purpose is to override the exact property §7 was built to
   enforce — that unattributed money can never enter the ledger.
2. **No owner key that could itself be compromised or coerced.** An
   adopt-surplus function is only as safe as the owner key. Until the
   TimelockController exists (CH-22 open), a single operator holds every
   unit's keys (CH-9 key collapse). A coercion or compromise of that key
   would turn (b) into a laundering primitive for arbitrary direct
   deposits. Fail-closed has no such key.
3. **The brick is fail-closed, not fail-open.** The failure mode is
   halted availability of one policy unit, with funds intact and
   recoverable in part — not silent overspend, not a drain. The cost is
   bounded (one redeploy) and the recovery is procedural (runbook), not
   cryptographic.
4. **The honest limit cannot be engineered away on-chain.** `depositTo`
   carries no sender tag and no contract can intercept it, so no
   implementation of (b) can distinguish an attacker's donation from the
   owner's own mistaken direct deposit (U-1/U-2). Any (b) is therefore
   inherently a judgement call by whoever holds the owner key, not a
   verifiable property. Recording that judgement in the open (paused,
   logged `DepositRebaselined` ≤ δ) is the §7 design; extending it above
   δ would delete the boundary the design exists to hold.

## 4. Decision provenance and override path

- **How this decision was taken (ORIGINAL).** The user was asked twice which option
  to take for F-S1-1 and then directed **"Sob pass kor"** (make everything
  pass) without picking an option. Under that directive, this decision was
  taken with the **fail-closed default**: resolve F-S1-1 as option (a) —
  ACCEPT fail-closed + monitoring + redeploy recovery. The user did NOT
  explicitly choose (a) over (b) at that time; it was recorded as a default
  so it could be revisited.
- **EXPLICIT OWNER DECISION (2026-12-08 ~18:31 Dhaka) — SUPERSEDES the default above.** The owner explicitly selected **Option (a) — ACCEPT FAIL-CLOSED**. The permanent per-policy sponsorship halt caused by cumulative unaccounted direct EntryPoint deposits is accepted as a monitored availability risk, under these conditions: (1) the existing two-sided validation check remains mandatory; (2) no privileged adopt-surplus or unbrick function may be introduced; (3) the detector and redeployment recovery runbook remain mandatory operational controls; (4) the locked surplus must never be represented as recoverable; (5) this acceptance does NOT classify F-S1-1 as fixed or discharged; (6) any future switch to Option (b) requires a separate security review, regression tests, and a fresh independent audit. **This decision does NOT authorize deployment, live transactions, PHRS spending, or submission.**
- **The owner may override to (b) later.** Overriding means implementing
  an owner-only adopt-surplus path — e.g. a paused-only function that
  re-anchors `E_p` to `D_live` for a surplus above δ, emitting an explicit
  adopted-surplus event — and, because it weakens the §7 property, it
  REQUIRES: (i) a fresh security review of the new function as an attack
  surface (who can call it, what caps it, what it logs); (ii) regression
  tests proving the lower-side halt still binds for non-adopted surplus;
  (iii) a re-run of closer 12 over the changed code; (iv) an explicit
  owner decision recorded with the same prominence as this file. Do NOT
  implement (b) as a quick patch to un-brick a live unit: the recovery for
  a bricked unit is redeploy (runbook), never an in-place override.
- **What (b) must NOT become.** No silent absorb, no uncapped adoption, no
  adoption while unpaused, no adoption that bypasses the funding gate, and
  no function that lets anyone but the owner trigger it.

## 5. What changed in this phase (8.5.11, Sergeant 1)

| Item | Path | Notes |
|---|---|---|
| This acceptance record | `docs/F_S1_1_ACCEPTANCE.md` | This file |
| Brick monitor (Foundry script, off-chain) | `scripts/DetectBrickedPaymaster.s.sol` | Reads `shortObserved()` + the paymaster's own δ / H_halt; exits non-zero on bricked/halted |
| Monitor tests | `tests/regression/Phase8511BrickDetector.t.sol` | 6 passed / 0 failed (see §6) |
| Redeploy recovery runbook | `docs/F_S1_1_REDEPLOY_RECOVERY.md` | Drain → fresh unit → verify → switch → retire |

No contract file was modified. δ and H_halt are unchanged. The §7
treatment is unchanged.

## 6. Evidence

- Monitor test suite: **6 passed, 0 failed, 0 skipped**
  (`forge test --match-contract Phase8511BrickDetectorTest`):
  healthy unit NOT flagged; 0.002 ether direct deposit detected as
  `BrickedSurplus` (and `rebaselineDeposit()` proven to revert
  `UnaccountedSurplus` on the same gap); 0.0005 ether in-band gap NOT
  flagged; boundary exactly δ healthy; boundary δ + 1 wei bricked;
  shortfall-side boundaries classified distinctly.
- Sensitivity (mutation) check: flipping `<` to `<=` in
  `BrickDetector.classify` fails 2 boundary tests
  (`test_detector_boundaryExactlyDeltaIsHealthy`,
  `test_detector_shortfallSideBoundaries`); the mutation was reverted.
- Size/gas impact: **none**. Paymaster runtime remains **24,490 B**
  (86 B margin under 24,576 B); library 20,467 B. Verified by
  `forge build --sizes` and the 8.5.9 size suite
  (`Phase859SizeLimitTest`: 4 passed). Validate/postOp gas floors
  untouched — no validation-path code changed.

## 7. Monitoring

Run the detector on a schedule (before every funding/top-up and on a
short interval while a policy is live):

```
GASPASS_PAYMASTER_ADDRESS=<paymaster> \
  forge script scripts/DetectBrickedPaymaster.s.sol --rpc-url pharos_atlantic
```

Non-zero exit = bricked or halted. Earliest tripwire, in addition to
polling: an EntryPoint `Deposited` event for the paymaster with NO
accompanying `FundingLedgerUpdated` from the paymaster means a direct
deposit landed — treat it as a suspected brick until the detector clears it.

## 8. Correction — Phase 8.5.13 (C12-02 drift premise)

**Date:** 2026-12-08 · **Author:** Phase 8.5.13, Sergeant 3 ·
**Status:** the §1 premise below is CORRECTED. The F-S1-1 acceptance
itself (option (a) fail-closed) is NOT changed — only the drift premise
is corrected. The original §1 text is preserved above; this section
amends it.

### What was wrong

§1 states: "Normal mediated funding, settled spend, and legitimate
withdrawals never move `SHORT_obs`." The **settled-spend leg is FALSE**.
`_reconstructSettledCharge` (`contracts/GasPassPaymasterLib.sol:1703-1729`)
systematically UNDER-records the true deposit charge, so every settled
op moves `SHORT_obs` UP (toward the upper halt `H_halt`), by the
per-op reconstruction error. The mediated-funding and withdrawal legs
are TRUE (funding moves `E_p` and `D` together; the 8.5.8 test at
`Phase858Sergeant1.t.sol` L710–716 proves `SHORT_obs` unmoved by a
legitimate withdrawal). The stake leg ("Stake … never affects the
float") is TRUE and unchanged.

### Measured evidence

Closer 12 (S1 §9–§10, coordinator §2.1, re-run independently): per-op
error `trueCharge − recorded` is **+2,722 gas (first op), +1,030 gas/op
steady state** (ops 2–5), +2,722 for a 300k-call op, +3,031 for a stream
op — all positive, i.e. a systematic under-record bias, not zero-mean
noise. The 5-op test could not establish a cumulative bound: the
cumulative `SHORT_obs` after 5 ops is already 6,842 gas (62% of the
11,000-gas budget).

### The fix (Phase 8.5.13, C12-02)

Root cause, not threshold: `OE1_POST_OP_TAIL_GAS` was under-calibrated
(16,800). Recalibrated 16,800 → 17,944 (+1,144) in BOTH copies
(`contracts/GasPassPaymaster.sol:744`,
`contracts/GasPassPaymasterLib.sol:318`; the reconstruction is linear
in this constant with slope 0.9). Measured on the 8.5.13 tree:
**steady-state error +1 gas/op; first-op error 1,693 gas** (the
one-time nonce-0 effect, S856-NEW-1 — once per account, not per op);
300k-call op 1,693 gas; stream op 2,002 gas. `H_halt` is NOT raised: it
sits at/below the proven gross masking bound (~0.0603 ether), so raising
it would weaken the halt. Guard:
`tests/regression/Phase8513Sergeant3.t.sol` — 50-op long-run drift test
(cumulative `SHORT_obs` 1,742 gas after 50 ops; FAILS on the old
constant at op 10) + halt-still-trips test (see §8.4 of the ledger
update). The existing drift tests (`Phase858Sergeant1.t.sol`) pass with
the new errors.

### Corrected drift budget (amends the §7 monitoring schedule)

| Quantity | Pre-fix (wrong premise) | Corrected (8.5.13) |
|---|---|---|
| Per-op reconstruction error, steady state | claimed 0 ("never moves `SHORT_obs`") | **+1 gas/op** (measured; was +1,030 gas/op) |
| Per-op error, first op of an account | — | **~1,693 gas, one-time** (nonce-0 effect, not cumulative drift) |
| Per-op error bound (design budget) | 11,000 gas | 11,000 gas — UNCHANGED (it is a bound, and it still binds) |
| Cumulative `SHORT_obs` after 50 ops | 53,192 gas (would have crossed 11,000 at op 10) | **1,742 gas** (measured; guard test asserts ≤ 11,000) |
| Ops to self-trip the upper halt (`SHORT_obs > H_halt = 0.06 ether`) | ~58k @ 1 gwei / ~5.8k @ 10 gwei / ~580 @ 100 gwei | **~60M @ 1 gwei / ~6M @ 10 gwei / ~600k @ 100 gwei** (at the +1 gas/op residual) |
| Drift-halt as an operational event | Unstated; a busy unit self-trips by volume alone | **No longer expected** for the calibrated shapes on any realistic horizon. If the 50-op guard test ever goes red, recalibrate the tail constant before any other change; do NOT raise `H_halt`. |

### What this does NOT change

- The brick condition, the detector, and the redeploy runbook are
  UNAFFECTED. Drift moves `SHORT_obs` AWAY from the brick side
  (toward the upper halt), so it can never manufacture a false Healthy
  on a bricked unit; it can only raise the effective brick tolerance to
  `δ + accumulated drift` (Closer 12 S1 §4 item 5). At the corrected
  residual (+1 gas/op) that tolerance growth is negligible.
- The upper halt still trips on a genuine shortfall: the halt's
  security function is proven intact by
  `test_c1202_haltStillTripsOnGenuineShortfall` (3-op bundle at 50 gwei
  aborts with `UnaccountedShortfall` after 10 settled ops) and the
  standing `test_oe1_crossBundleHaltAndRecovery`.
- Recovery from a drift halt (if one ever occurs) is unchanged: paused
  `rebaselineDeposit()` re-anchors `E_p := D_live` for a gap inside
  `[−δ, H_halt]`; the detector reports it as `HaltedShortfall`.
