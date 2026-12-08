# Closer 12 — Sergeant 1 Report: F-S1-1 and R-23

**Phase:** 8.5.12 (Closer 12, fresh independent adversarial re-audit)
**Auditor:** Sergeant 1 — scope F-S1-1 + R-23
**Repo:** `~/workspace/pharos-gaspass/`, branch `master`
**Audited commit:** `92c461208b20183b610fa5bdaaa4b878c9e789b5` (Phase 8.5.11)
**Working tree:** clean at audit time (`git status --short` empty); no remote; local commits only
**Date:** 2026-12-08
**Method:** READ-ONLY. No contract, test, SDK, script, or document was modified.
`forge test` runs only regenerated gitignored build artifacts. Prior reports
were treated as claims to check, never as proof; every verdict below rests on
source I read myself and tests I executed myself.
**Budget:** $0. No deployment, transactions, PHRS, mainnet, private keys, or paid services.

## Scope verdict (summary)

| # | Item | Verdict |
|---|------|---------|
| 1 | Brick condition formula vs implementation | **PROVEN** |
| 2 | Every direct-deposit surplus path detected | **PROVEN** |
| 3 | Detector reads the same threshold as the contract | **PROVEN** |
| 4 | False-Healthy classification possible? | **PROVEN** (no false Healthy on the brick side; see finding F12-S1-1 for the upper-side drift caveat) |
| 5 | Recovery drain cannot release locked surplus | **PROVEN** (with caveat F12-S1-3) |
| 6 | Redeploy runbook preserves the 1:1 binding | **PROVEN** |
| 7 | R-23 pause-drain remains exploitable? | **CONDITIONAL** (charge path works; loss-making at equal fees; see F12-S1-2) |
| 8 | Practical attack causing real economic loss | Assessed per attacker model (table in §8) — no unbounded loss path found |

**Overall for this scope: NO FAIL-level finding against the option (a)
acceptance.** The F-S1-1 brick condition, its detection, and its recovery
bounding are all correctly implemented and match the acceptance record.
Two Low findings (F12-S1-1, F12-S1-2) and two informational notes
(F12-S1-3, F12-S1-4) are recorded below. None of them makes the option (a)
acceptance unsound, and none re-decides (a) vs (b). F-S1-1 is **not** called
fixed here: it is accepted as a residual under option (a), and this audit
verifies that acceptance is correctly bounded.

---

## 1. Brick condition: formula vs implementation — PROVEN

### What the acceptance doc states

`docs/F_S1_1_ACCEPTANCE.md` §1:

- Brick iff `D_live − E_p > δ`, `δ = FUNDING_DELTA = 0.001 ether`, where
  `D_live` is the live EntryPoint deposit (`getDeposit()`) and `E_p` is the
  mediated ledger (`fundedTotal − settledSpent − withdrawnTotal +
  ledgerAdjustment`). Equivalently at prefund 0: `SHORT_obs = E_p − D_live
  < −δ`. Cumulative: splitting does not evade it (25 × 0.0004 ether bricks).
- The other side, `SHORT_obs > H_halt` (`H_halt = FUNDING_HALT_BOUND =
  0.06 ether`), is a shortfall halt, not the donation brick.
- A direct deposit of ≤ δ is inside the band; `rebaselineDeposit()` can
  adopt surplus only up to δ and reverts `UnaccountedSurplus` above δ.

### What the code implements

Constants (`contracts/GasPassPaymaster.sol`):

- `FUNDING_DELTA = 0.001 ether` (L608), `FUNDING_HALT_BOUND = 0.06 ether`
  (L619), `FUNDING_FLOAT_TARGET = 0.0406286 ether` (L627) — all three match
  the acceptance doc exactly, including the float target `H = 0.0406286
  ether` quoted in §1.

Ledger and observation (`contracts/GasPassPaymaster.sol`):

- `expectedDeposit()` (L1860–1862): `int256(fundedTotal) + ledgerAdjustment
  − int256(settledSpent) − int256(withdrawnTotal)` — exactly the doc's `E_p`.
- `shortObserved()` (L1868–1876): `expectedDeposit() − int256(entryPoint.
  balanceOf{gas: VALIDATION_ENTRYPOINT_CALL_GAS}(address(this)))` — exactly
  the doc's `SHORT_obs = E_p − D_live` at prefund 0.
- `shortObservedAtValidation(prefundCurrent)` (L2042–2044):
  `shortObserved() − int256(prefundCurrent)`.
- `_checkFundingLedger(prefundCurrent)` (L2055–2063), called from
  `validatePaymasterUserOp` as `_checkFundingLedger(maxCost)` (L2277):
  reverts `UnaccountedSurplus(shortObs, FUNDING_DELTA)` iff
  `shortObs < −int256(FUNDING_DELTA)` (strict), and
  `UnaccountedShortfall(shortObs, FUNDING_HALT_BOUND)` iff
  `shortObs > int256(FUNDING_HALT_BOUND)` (strict). Band edges are healthy
  on both sides. Sign, units (wei, `ether` literals), and strictness all
  match the doc. The pure-form copy in the library,
  `GasPassPaymasterLib.checkFundingLedgerValue` (L559–568), is identical.

Rebaseline surplus cap (`contracts/GasPassPaymaster.sol` L2002–2030,
`contracts/GasPassPaymasterLib.sol` L706–714):

- `rebaselineDeposit()` runs the same two-sided check at prefund 0
  (`checkFundingLedgerValue(expectedBefore, depositLive, 0)`) **before**
  the re-anchor, then applies `ledgerAdjustment += adjustment` with
  `adjustment = −(E_p − D_live)` and `adoptedSurplus = max(−SHORT_obs, 0)`.
  A surplus above δ therefore reverts `UnaccountedSurplus` and is never
  adopted; a surplus ≤ δ is adopted as a logged funding event. Matches the
  doc's §7.4 surplus-cap claim.

### The prefund term — verified, not assumed

The one place the doc's shorthand could mislead is the prefund term:
validation checks `SHORT_obs = E_p − D_live − maxCost`, while the detector
classifies the at-rest `E_p − D_live`. These agree on the live path **only
because** the EntryPoint deducts the prefund before calling validation.
I verified this in the canonical EntryPoint v0.7.0 source shipped in the
repo itself (`sdk/node_modules/@account-abstraction/contracts/core/
EntryPoint.sol`, package version 0.7.0):

- `_validatePaymasterPrepayment` (L520–560): `paymasterInfo.deposit =
  deposit − requiredPreFund;` executes **before**
  `IPaymaster(paymaster).validatePaymasterUserOp{...}(op, opInfo.userOpHash,
  requiredPreFund)`. During validation, `balanceOf(paymaster)` already
  reflects the deduction, so `E_p − D_live − maxCost` recovers the true gap.
  The detector's at-rest `shortObserved()` is therefore the exact quantity
  live validation checks.

Independent execution evidence: the drift test's 300k-call op carries
`maxCost = (100,000 verification + 300,000 call + 20,000 preVerification +
300,000 pmVerification + 650,000 pmPostOp) × 1 gwei = 0.00137 ether > δ`
(`tests/regression/Phase858Sergeant1.t.sol` L194–227), yet it validates and
settles through real `handleOps` (`test_oe1_drift_batchAndStreamShapesWithinBudget`,
PASS — see §9). Had the prefund not been pre-deducted, validation would
have seen `SHORT_obs = −0.00137 ether < −δ` and reverted. It did not.

Precision note (not a finding): the doc's sentence "validation accepts ops"
for `SHORT_obs ≥ −δ` holds on the live `handleOps` path and in
`simulateValidation` (same `_validatePrepayment` deduction, discarded after
the call). A raw direct call to `validatePaymasterUserOp` — which check 2
forbids anyway (`msg.sender != EntryPoint` reverts) — would be stricter by
`maxCost`. That direction is fail-closed, never false-Healthy.

### Cumulative splitting

The check reads the cumulative ledger difference, not a per-event amount,
so 25 × 0.0004 ether = 0.01 ether trips it exactly like one 0.01 ether
deposit. Arithmetically confirmed; the 8.5.5 test 6 cited for this was not
re-run (out of scope), but the code path it exercises is the same
`_checkFundingLedger` verified above.

---

## 2. Every direct-deposit surplus path — PROVEN

Enumeration of all ways the paymaster's EntryPoint deposit (`deposits[paymaster].
deposit`) can increase, from the canonical EntryPoint v0.7.0 source in the
repo (`sdk/node_modules/@account-abstraction/contracts/core/StakeManager.sol`,
`EntryPoint.sol`) and the project's interface (`contracts/IEntryPointV07.sol`):

| Path | Increases `D`? | Moves `E_p`? | Detected? |
|---|---|---|---|
| `depositTo(paymaster)` — permissionless, any amount, any caller (interface L144; `StakeManager.sol` L63–66 `_incrementDeposit`) | Yes | No | Yes — the F-S1-1 path; moves `SHORT_obs` negative by exactly the amount |
| `depositToEntryPoint(amount)` / `fundPolicy(policyId, amount)` — owner-only, mediated (paymaster L1693, L1646): `fundedTotal += amount` alongside the deposit | Yes | Yes, equally | N/A — `SHORT_obs` invariant by construction |
| EntryPoint `receive()` (canonical `StakeManager.sol` L42–44: `depositTo(msg.sender)`) | Only for `msg.sender`'s own deposit | N/A | Cannot target the paymaster — credits the sender, not the paymaster |
| `addStake` / `unlockStake` / `withdrawStake` (paymaster L1764, L1777, L1795) | **No.** Stake is a separate bucket: `balanceOf` returns `deposits[account].deposit` only (`StakeManager.sol` L38–40); `DepositInfo` separates `deposit` from `stake` (interface L104–110). Stake moves never touch `fundedTotal` / `settledSpent` / `withdrawnTotal` (paymaster L1787–1788) | No | N/A — `SHORT_obs` unaffected, as the doc states |
| `withdrawTo` (paymaster L1738) / `handleOps` prefund + charges | Only decrease `D` | Withdrawals decrease `E_p` equally (`withdrawnTotal += amount`, L1739); charges decrease `E_p` via `settledSpent` | N/A |
| Paymaster `receive()` (L1327) — plain PHRS to the paymaster address | **No.** Lands in native balance `B`, not in `D`. Only `fundPolicy` / `depositToEntryPoint` move `B → D`, with ledger update | No | N/A |

Structural point, stronger than the enumeration: both the detector and the
validation check classify the **resulting gap** (`E_p − D_live`), not the
path that produced it. An unenumerated deposit path would still be caught
the moment it moved `D` without moving `E_p`. The enumeration confirms
there is exactly one such path (`depositTo`), and the classification is
path-agnostic as a backstop. No missed path found.

---

## 3. Detector reads the same threshold as the contract — PROVEN

`scripts/DetectBrickedPaymaster.s.sol`:

- `BrickDetector.detect` (L137–150) reads `pm.FUNDING_DELTA()` (L139) and
  `pm.FUNDING_HALT_BOUND()` (L140) **from the paymaster itself** — nothing
  is hard-coded in the script. It classifies `pm.shortObserved()` (L143),
  the exact validation quantity, not a re-derived value.
- `BrickDetector.classify` (L121–130): `shortObs < −int256(delta)` →
  `BrickedSurplus`; `shortObs > int256(haltBound)` → `HaltedShortfall`;
  else `Healthy`. Strict inequalities on both sides — identical to
  `_checkFundingLedger` (paymaster L2055–2063) and to the library pure form
  (lib L559–568). One implementation serves both the script and the tests
  (library comment L108–114), so the two cannot drift apart.
- `run()` (L157+) exits non-zero (`PaymasterBricked` /
  `PaymasterHaltedShortfall` revert) on bricked/halted, 0 on healthy;
  `GASPASS_BRICK_REPORT_ONLY=1` logs without reverting. A gas-capped
  `balanceOf` read that reverts (burning EntryPoint) makes `detect()` revert
  rather than report Healthy — fail-closed.

Test evidence (re-run by me, see §9): `test_detector_healthyUnitNotFlagged`
asserts `r.delta == 0.001 ether` and `r.haltBound == 0.06 ether` as read from
the paymaster; boundary tests pin `SHORT_obs == −δ` healthy and
`−δ − 1 wei` bricked, and `SHORT_obs == H_halt` healthy vs `H_halt + 1 wei`
shortfall halt. All 6 pass.

---

## 4. False Healthy possible? — PROVEN (no false Healthy on the brick side)

I attempted to construct a state where the paymaster is bricked (or will
brick on the next op) yet the detector reports Healthy. None exists on the
brick side:

1. **At-rest vs validation-time.** In real `handleOps` the prefund is
   pre-deducted (canonical source, §1), so validation sees the same true
   gap the detector classifies. No divergence at the same instant.
2. **Boundary to 1 wei.** `SHORT_obs == −δ` is healthy in both the detector
   and validation (strict `<`); `−δ − 1 wei` bricks in both. Pinned by test
   (`test_detector_boundaryExactlyDeltaIsHealthy`,
   `test_detector_boundaryDeltaPlusOneWeiIsBricked`, both PASS).
3. **Direct-call / simulation path.** Calling `validatePaymasterUserOp`
   without the EntryPoint's prior deduction subtracts `maxCost` with no
   offset — strictly *harder* to pass than the detector's classification.
   Fail-closed, never false-Healthy. (Check 2 forbids this path anyway.)
4. **Reverting reads.** If the gas-capped `balanceOf` read inside
   `shortObserved()` reverts, the detector script reverts (non-zero exit),
   it does not print Healthy.
5. **Drift direction.** Settlement drift moves `SHORT_obs` **positive**
   (toward the shortfall side, see F12-S1-1), i.e. *away* from the brick
   boundary. Drift can only mask a small direct deposit (effective brick
   tolerance becomes `δ + accumulated drift`); it can never manufacture a
   false Healthy on a bricked unit, because a bricked unit has
   `SHORT_obs < −δ` and drift only adds to it.

**Residual (informational, already documented):** the detector is a
point-in-time read. A direct deposit landing between polls bricks a unit
that was healthy at the last poll; the script's own LIMITS section states
this, and the acceptance record §7 gives the tripwire (EntryPoint
`Deposited` event with no accompanying `FundingLedgerUpdated`). No new
finding — recorded as F12-S1-4 for completeness.

**Caveat (finding F12-S1-1, Low):** the acceptance doc §1 claims "Normal
mediated funding, settled spend, and legitimate withdrawals never move
`SHORT_obs`." The settled-spend leg is **false** (see §10). A busy unit
self-trips the *upper* halt by drift alone. That is a liveness/self-halt
issue, recoverable via rebaseline, and the detector reports it as
`HaltedShortfall` — it is not a false Healthy and does not affect the
brick side. But the doc's invariance premise is wrong, and the monitoring
schedule in §7 states no drift budget or ops-to-halt horizon.

---

## 5. Recovery drain cannot release locked surplus — PROVEN

Runbook Step 2 (`docs/F_S1_1_REDEPLOY_RECOVERY.md`) traces exactly onto
`withdrawFromEntryPoint` (`contracts/GasPassPaymaster.sol` L1733–1751) and
`withdrawalAllowance` (L1943–1950):

- `allowLedger = attributableFloat() = max(E_p − R − H, 0)` (L1931–1937);
  `allowLive = max(D_live − R − H, 0)` via the library pure form
  (lib L572–576). The gate takes `min(allowLedger, allowLive)` and reverts
  `WithdrawalExceedsAttributableFloat` above it (L1736–1737).
- A direct deposit raises **only** `allowLive`; `allowLedger` is a function
  of the mediated ledger only, so the `min` — and therefore the withdrawal
  — never grows by the donation. Confirmed by construction.
- `withdrawnTotal += amount` (L1739) debits `E_p` by exactly the amount
  withdrawn while `entryPoint.withdrawTo(payable(custody), amount)` (L1738)
  debits `D_live` by the same amount. Hence `SHORT_obs` is invariant under
  every withdrawal (the 8.5.8 test at `Phase858Sergeant1.t.sol` L710–716
  proves `SHORT_obs` unmoved by a legitimate withdrawal) and the surplus
  `D_live − E_p` is invariant too.
- **Hard bound:** `amount ≤ allowLedger ≤ E_p − H`, so after any sequence
  of allowed withdrawals `D_after ≥ (D_live − E_p) + H > surplus`. The
  locked surplus can never be withdrawn through the paymaster, in any
  amount, in any number of steps.
- **Recipient:** no `to` parameter exists; the recipient is
  `custodyRecipient()` (L1959–1961 → lib L580–588), the bound policy's
  sponsor read live from the registry (the owner while unbound). A donor
  cannot recover their donation through the withdrawal path, and neither
  can the operator redirect it.
- **Stake (Step 3):** `withdrawStake()` (L1795–1798) pays the whole stake to
  the same custody recipient; stake is outside `E_p` and the brick does not
  lock it (gated only by the EntryPoint's own unstake delay). Matches the
  runbook.
- **Termination:** each withdrawal reduces `allowLedger` by `amount`, so
  "repeat until the allowance is 0" terminates; the residual deposit is
  exactly the locked surplus plus at most `R + H` of attributable float
  the gate refuses to release.

Caveat F12-S1-3 (informational): `reservedTotalForBoundPolicy()` returns 0
on a reservation-layer read failure (`try/catch`, paymaster L1925–1935).
An unreadable layer inflates `allowLedger` by up to `R_true`, so a drain
could withdraw reservation-committed funds — but still bounded by
`E_p − H`, so the surplus stays unreachable. This is the pre-existing,
documented LOW-7 residual, not an F-S1-1 hole.

---

## 6. Redeploy runbook preserves the 1:1 binding — PROVEN

Traced each runbook step against `scripts/DeployPerPolicyUnit.s.sol` and
`contracts/GasPassRegistry.sol`:

- **New policy, new unit, never the old binding.** `createPolicy`
  (registry L462–500) enforces 1:1 at creation: if
  `paymasterPolicy[stored.paymaster]` is already set, it reverts
  `PaymasterAlreadyBound`. The deploy script's fresh run creates a new
  policy bound to the new paymaster and asserts the defender preview, the
  registry record, and the policy's paymaster field all agree
  (DeployPerPolicyUnit L~360–395).
- **Revocation never releases the binding.** `revokePolicy` (registry
  L577–592) sets status `REVOKED` (terminal: re-activation reverts,
  L513–514) and explicitly does **not** clear `paymasterPolicy` — "a
  paymaster is bound once, forever." The bricked paymaster can never host
  a replacement policy.
- **Second policy on one paymaster is impossible at two layers.**
  `GasPassPaymasterLib.setPolicyAllowed` (L1264–1304) requires
  `policy.paymaster == address(this)` (L1275–1277) and, when a policy is
  already bound and the live deposit is non-zero, reverts
  `PolicyAllowlistFrozenWhileFunded` on any new allow (L1301–1304). The
  registry layer already makes a second policy for the same paymaster
  uncreatable, so the allowlist freeze is a backstop, not the sole guard.
- **Reuse path cannot cross-bind.** The deploy script's reuse run (second
  invocation of the live two-step flow) reads the existing bound policy
  from `registry.paymasterPolicy(unit.paymaster)`, requires it non-zero,
  requires `policy.paymaster == unit.paymaster`, and requires
  `maxSpendPerTx` to match the config — otherwise `WiringMismatch`.
  Creating a second policy on the same paymaster would revert
  `PaymasterAlreadyBound` (script comment, step 6).
- **Pointers cannot be re-pointed over live funds.** `_requirePointersNotFrozen`
  (paymaster L1393–1408, CH-44) freezes `setRegistry` / `setDefender` /
  `setStreamController` / `setReservation` / `setFeeCeiling` / `setGuardian`
  once bound and `getDeposit() > 0`. A bricked unit after Step 2 still holds
  the locked surplus (`> δ > 0`), so it stays frozen. The runbook's "do not
  reuse the bricked paymaster, its defender, stream, or reservation" is
  therefore also enforced by the freeze, not only by procedure.
- **Switch window (Steps 4–7).** The new unit is funded and **activated**
  (deploy script step 11) *before* the old policy is revoked (runbook
  Step 6), so both policies are briefly ACTIVE simultaneously. This is safe:
  the old unit's validations still revert (`SHORT_obs` is invariant under
  the Step 2 drain, §5), so no op can be sponsored through it during the
  switch; the new unit is a separate policy with a separate deposit, so no
  funds are shared and no op can be double-sponsored. The runbook's golden
  rule (verify the new unit fully before revoking the old) is the correct
  ordering, and Step 5's checks (wiring attestation, library link,
  deployment verification, funding gate, brick detector on the new unit
  expecting `SHORT_obs == 0`, smoke op) are all real procedures in the repo.
- **Users are not carried over** (runbook Step 4 note): the deploy script
  authorizes a single configured user (step 9); a multi-user policy needs
  manual re-authorisation per user, as the runbook states in Steps 4 and 7.
  Procedural, documented, no gap.

No step in the runbook lets the old policy stay active on the new unit, lets
the new unit bind a second policy, or lets an op be sponsored through the
bricked unit during the switch.

---

## 7. R-23 pause-drain — CONDITIONAL

### What R-23 is (re-derived from current code)

The §6.1 pause-drain is a **charge** path, not a withdrawal: the stream
owner pauses/cancels the stream; the operator-bundler includes a victim op
(validated *before* the cancel lands, stream pinned in context) in the same
bundle after the cancel; the victim executes, its `postOp` reverts on the
R-1 guard (`StreamDebitFailed` / no fallback to base), and the EntryPoint
still charges the victim's deposit by `actualGasCost`, which flows to the
EntryPoint `beneficiary` — the bundler — with **zero ledger recording**
(`SpendSettled` never emitted, `settledSpent` unmoved). Custody bounds
withdrawals; it does not bound charges. The trigger roles are the stream
owner (A5c) and the operator-bundler (A5) — the only bundler that exists
for Atlantic is self-hosted — not a permissionless attacker. Who can pause:
the paymaster `pause()` is `onlyOwnerOrGuardian` (paymaster L1546); the
stream cancel is the stream owner's call. A compromised guardian can pause
but cannot unpause (L1551–1555, F-GUARD-1).

### Measurement (re-run by me)

Harness exists and was re-run:
`tests/regression/Phase859Sergeant2.t.sol::test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney`
— **PASS** (see §9):

- Victim `actualGasCost`: **398,726,000,000,000 wei** (398,726 gas @ 1 gwei)
- Bundle tx gas: **538,531 gas**
- Operator net @ 1 gwei: **−139,805,000,000,000 wei** (negative)
- Assertions confirmed by execution: cancel succeeds; victim reports
  `success=false` but **is charged**; deposit falls by exactly the charge;
  **zero** `SpendSettled`; exactly one `PostOpRevertReason`;
  `settledSpent` unmoved; `SHORT_obs` rises by exactly the charge.

### Verdict: exploitable as a charge path, loss-making at equal fees — CONDITIONAL

The drain **works** (PROVEN by execution through the real EntryPoint):
value moves from the deposit to the bundler-beneficiary with no ledger
record. But under the measured fee regime it **loses money**, and the loss
is structural, not coincidental: the bundle tx gas necessarily includes the
victim op's gas plus the cancel op plus overhead, so
`victimGas < txGas` always. Net per bundle:

```
net = victimGas × opFee − txGas × txPrice
```

with `opFee = min(maxFeePerGas, baseFee + maxPriorityFeePerGas)` and
`txPrice ≥ baseFee`. At equal fees the net is negative by the fixed
overhead (~140k gas in the measurement).

**Fee-conditionality (finding F12-S1-2, Low):** the "loses money" verdict
is not absolute. It flips to profitable iff the victim op's effective fee
exceeds the bundle tx's gas price by more than the gas ratio:

```
profitable  ⟺  opFee / txPrice  >  txGas / victimGas  ≈ 538,531 / 398,726 ≈ 1.3506
```

i.e. the victim op's priority fee must exceed ~35% of the base fee while
the bundler's own tx is included at (near) base fee — e.g. a user-set high
priority fee, or a bundler that is also the block builder and includes its
own tx for free. The prior "loses money" claim holds at equal fees; the
report should carry the >35% asymmetry threshold, not an unconditional
claim.

**Bound (derived, not just asserted):** each drained op raises `SHORT_obs`
by exactly its charge, and the next victim op must validate with
`SHORT_obs ≤ H_halt`. Total griefing drain per unit is therefore bounded
by `H_halt + one op's max charge` (`≤ 0.06 ether + maxSpendPerTx`), after
which validation halts with `UnaccountedShortfall` and the unit needs a
paused rebaseline to resume. The 8.5.8 repeated-drain test
(`Phase858Sergeant1.t.sol` L544–570) demonstrates `SHORT_obs` crossing
`H_halt` under repeated drains. There is **no on-chain fix** within this
architecture (the charge is EntryPoint protocol; the beneficiary is a
`handleOps` parameter invisible to validation) — the residual risk register
correctly keeps R-23 Critical / OPEN. My re-measurement confirms the
mechanics and bounds; it does not close R-23.

---

## 8. Practical attacks causing real economic loss

Attacker model, loss amount, who loses, bounded?

| Attacker | Attack | Loss | Who loses | Bounded? |
|---|---|---|---|---|
| **Permissionless donor** (any address, no key, no role) | Direct `depositTo(paymaster)` > δ, once or split | **Attacker loses their own donation** (≥ δ + 1 wei): it is locked in the bricked unit's deposit forever — no withdrawal path reaches it (§5), it buys no sponsored op, and the donor cannot recover it. **Victim loses no funds**: the attributed float is drainable to the sponsor; the loss is one redeploy + downtime for that policy unit. | Donor: donation (self-inflicted). Sponsor/policy: redeploy cost + availability. | **Yes — one policy unit.** No profit motive: the attack is strictly money-destroying for the attacker. The worst rational motive is pure griefing at a cost of ≥ 0.001 ether per unit bricked. |
| **Compromised sponsor** | Revoke / pause own policy; authorize malicious users (bounded by policy caps); change sponsor field via loosening `updatePolicy` (requires PAUSED) | Policy DoS (revoke is terminal for that policy). **No direct fund movement**: withdrawals are `onlyOwner` (paymaster owner = operator/timelock, not the sponsor). Redirecting future withdrawals to an attacker sponsor address would additionally require the owner to execute a withdrawal — owner collusion, i.e. the A5 class. | Policy users: availability. | **Yes — DoS only** without owner collusion. |
| **Malicious defender / registry pointer** | Swap defender / registry / stream / reservation pointers; malicious registry returns attacker as sponsor | **No on-chain path on a funded unit**: pointers freeze once bound + deposit > 0 (paymaster L1393–1408); all setters are `onlyOwner`. Pre-funding swaps are possible by the owner only, and are caught procedurally by the deploy script's wiring read-backs and `VerifyWiring` attestation. A malicious registry redirecting `custodyRecipient()` requires subverting the shared, non-upgradeable registry — i.e. the admin key (A5 / CH-9 key collapse). A malicious defender can only halt (fail-closed); it holds no funds and cannot move any. | — (no loss without A5) | **Yes — conditional on A5 exclusion + procedural verification.** No new path found. |
| **Griefing via R-23** (stream owner + operator-bundler, A5) | Cancel-stream + self-bundled victim op, repeated | Per-op drain = victim's `actualGasCost` to the bundler-beneficiary, unrecorded. **Total per unit ≤ H_halt + one max charge** (≤ 0.06 ether + maxSpendPerTx). Attacker net is **negative at equal fees** (−139,805 gwei measured); profitable only under a >~35% fee asymmetry (F12-S1-2). | Sponsor/policy deposit (unrecorded outflow); sponsor must rebaseline to resume. | **Yes — H_halt-bounded, insider-role only, loss-making at equal fees.** |
| **Compromised owner / guardian (A5, CH-9 key collapse)** | Owner can do anything the contract permits (withdraw to sponsor, pause, re-point unfunded units, rebaseline ≤ δ). Guardian can pause only. | Owner compromise is total by design (single operator key until the TimelockController exists, CH-22 open). Guardian compromise is pause-only DoS. | Everyone on the unit. | **Excluded class (A5)** — no claim is made here; key separation + timelock are the mitigations, both pending. No new finding. |

No practical attack in this scope produces unbounded loss, and no attack
lets an outsider extract value: every value-moving path either pays the
sponsor (custody), pays the EntryPoint beneficiary (R-23, bounded and
insider-only), or locks the attacker's own funds (F-S1-1 donation).

---

## 9. Test evidence (commands I ran)

Toolchain: Foundry at `~/.foundry/bin` (`export PATH="$HOME/.foundry/bin:$PATH"`).
All runs on commit `92c4612`, working tree clean, read-only.

### Detector suite (6/6 PASS)

```
forge test --match-contract Phase8511BrickDetectorTest -vv
Ran 6 tests for tests/regression/Phase8511BrickDetector.t.sol:Phase8511BrickDetectorTest
[PASS] test_detector_boundaryDeltaPlusOneWeiIsBricked() (gas: 101859)
[PASS] test_detector_boundaryExactlyDeltaIsHealthy() (gas: 101540)
[PASS] test_detector_brickedAboveDeltaDetected() (gas: 258386)
[PASS] test_detector_healthyUnitNotFlagged() (gas: 58777)
[PASS] test_detector_inBandGapNotFlagged() (gas: 101496)
[PASS] test_detector_shortfallSideBoundaries() (gas: 1778)
Suite result: ok. 6 passed; 0 failed; 0 skipped
```

The bricked-above-δ test also cross-checks the brick is real, not detector
opinion: `rebaselineDeposit()` on the 0.002-ether-bricked unit reverts
`UnaccountedSurplus(-0.002 ether, 0.001 ether)`.

### R-23 measurement (1/1 PASS)

```
forge test --match-test test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney -vv
[PASS] test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney() (gas: 3329099)
Logs:
  R23 victim actualGasCost (wei): 398726000000000
  R23 victim gas (at 1 gwei): 398726
  R23 bundle tx gas: 538531
  R23 operator net at 1 gwei (wei): -139805000000000
Suite result: ok. 1 passed; 0 failed; 0 skipped
```

### 8.5.8 direct-deposit + drift tests (4/4 PASS)

```
forge test --match-test "test_oe1_directDeposit|test_oe1_drift|test_R23|test_detector"
Ran 6 tests ... Phase8511BrickDetectorTest — 6 passed
Ran 1 test  ... Phase859Sergeant2Test — 1 passed
Ran 4 tests for tests/regression/Phase858Sergeant1.t.sol:Phase858Sergeant1Test
[PASS] test_oe1_directDepositInBandAdoptedByRebaseline() (gas: 1812259)
[PASS] test_oe1_directDepositTripsLowerSideNotUpper() (gas: 1574187)
[PASS] test_oe1_drift_batchAndStreamShapesWithinBudget() (gas: 4072216)
[PASS] test_oe1_drift_settledOpsWithinBudget() (gas: 3512173)
Ran 3 test suites in 166.06ms: 11 tests passed; 0 failed; 0 skipped
```

Drift logs (the evidence for F12-S1-1), all at 1 gwei:

```
OE1 drift op error (gas): 2722   (op 1, includes first-write premium)
OE1 drift op error (gas): 1030   (ops 2–5, steady state)
OE1 drift 300k-call op error (gas): 2722
OE1 drift stream op error (gas): 3031
```

where `errGas = trueCharge − recorded settledSpent`, all positive
(recorded < true ⇒ `SHORT_obs` rises). The test asserts per-op
`|errGas| ≤ 11,000` gas and cumulative `|SHORT_obs| ≤ 11,000` gas after
each of 5 ops — both pass — but the 5 measured errors are all positive and
the steady state is a constant +1,030 gas/op, i.e. a systematic
under-record bias, not zero-mean noise. No longer-run drift test exists in
the repo (5 ops is the longest measured horizon).

**Not re-run:** the full suite (claimed 769 passed / 0 failed / 2 skipped
and SDK 142/142). Those claims are out of my scope; the coordinator's
full-suite re-run covers them. I re-ran only the tests bearing on my scope.

---

## 10. Consolidated findings

### F12-S1-1 — LOW — Acceptance doc §1 invariance claim is false for settled spend; busy units self-trip the upper halt by drift

**Evidence.** `docs/F_S1_1_ACCEPTANCE.md` §1: "Normal mediated funding,
settled spend, and legitimate withdrawals never move `SHORT_obs`." The
mediated-funding and withdrawal legs are true (funding moves `E_p` and `D`
together; the 8.5.8 test at `Phase858Sergeant1.t.sol` L710–716 proves
`SHORT_obs` unmoved by a legitimate withdrawal). The settled-spend leg is
false: `_reconstructSettledCharge` (`GasPassPaymasterLib.sol` L1615–1645)
systematically **under-records** the true charge — measured `errGas =
trueCharge − recorded` is +2,722 / +1,030 / +1,030 / +1,030 / +1,030 gas
over 5 settled ops, +2,722 for a 300k-call op, +3,031 for a stream op
(§9). Each settled op therefore moves `SHORT_obs` **up** by ~1–3k gas
(toward `H_halt`, never toward the brick).

**Consequence.** Cumulative `SHORT_obs` grows ~linearly with op count. A
unit self-trips the upper halt (`SHORT_obs > 0.06 ether`) after roughly
`0.06 ether / (1,030 gas × fee)` ops: ~58,000 ops at 1 gwei, ~5,800 at
10 gwei, ~580 at 100 gwei (fewer for larger op shapes). This is a
**liveness** issue, not a brick and not a loss: it is recoverable via a
paused `rebaselineDeposit()` (a shortfall ≤ `H_halt` is adoptable), and the
detector reports it as `HaltedShortfall`, so monitoring catches it. It also
cannot cause a false `BrickedSurplus` (drift moves away from −δ) and can
only *raise* the effective brick tolerance to `δ + accumulated drift`.

**What is wrong.** (a) The acceptance record's §1 premise is inaccurate as
stated. (b) The monitoring schedule (§7: before every funding/top-up, short
interval while live) states no drift budget and no ops-to-halt horizon, so
an operator has no number to schedule against. (c) The only drift bound
proven is per-op (11,000 gas) over 5 ops; no cumulative bound over an
unbounded op count is proven — the 5-op test cannot establish one, and the
measured bias is systematic, so the cumulative bound does **not** follow
from the per-op bound.

**Recommendation.** Correct §1 to state that settled spend drifts
`SHORT_obs` positive by ~1–3k gas/op (measured) and that the upper halt is
therefore reachable by volume alone; record the ops-to-halt budget as a
function of fee; add a long-run drift test (e.g. 50+ ops) asserting the
cumulative `SHORT_obs` trajectory, or state explicitly that drift-halt is
an accepted operational event handled by the existing monitor +
rebaseline procedure. This does **not** make option (a) unsound — it
concerns the upper side, which was never the F-S1-1 brick.

### F12-S1-2 — LOW — R-23 "loses money" is fee-conditional, not absolute

**Evidence.** Re-measured (§7, §9): victim 398,726 gas vs bundle 538,531
gas, net −139,805 gwei at equal 1 gwei fees. Net per bundle is
`victimGas × opFee − txGas × txPrice`; it flips positive iff
`opFee / txPrice > txGas / victimGas ≈ 1.3506`, i.e. the victim op's
priority fee exceeds ~35% of the base fee while the bundler's tx is
included at (near) base fee (high user priority fee, or a bundler that is
also the block builder).

**Consequence.** The residual-risk wording should carry the >35% asymmetry
threshold rather than an unconditional "loses money". Total drain remains
bounded by `H_halt + one max charge` and the trigger remains A5-only, so
the risk rating does not change — only the precision of the claim.

### F12-S1-3 — INFORMATIONAL — Drain allowance can be inflated by an unreadable reservation layer (pre-existing LOW-7 residual)

`reservedTotalForBoundPolicy()` returns 0 when the reservation layer read
fails (`contracts/GasPassPaymaster.sol` L1925–1935). A Step-2 drain against
a broken layer could therefore withdraw up to `R_true` of
reservation-committed funds. The locked surplus is still unreachable
(`amount ≤ E_p − H` always, §5). No action for F-S1-1; noted so the
runbook's "allowance is the attributed float" is not overstated when the
layer is unreadable.

### F12-S1-4 — INFORMATIONAL — Detector is point-in-time (already documented)

A brick landing between polls is undetected until the next poll. Already
stated in the script's LIMITS section and mitigated by the `Deposited` /
`FundingLedgerUpdated` event-pair tripwire (acceptance record §7). No gap;
confirmed, no action.

---

## 11. Files read (with line citations)

**Scope files (read in full):**

- `docs/F_S1_1_ACCEPTANCE.md` — full (esp. §1 brick condition, §2
  fail-closed semantics, §4 provenance/override, §6 evidence, §7 monitoring)
- `docs/F_S1_1_REDEPLOY_RECOVERY.md` — full (Steps 0–8, prerequisites,
  what-not-to-do)
- `scripts/DetectBrickedPaymaster.s.sol` — full; `classify` L121–130,
  `detect` L137–150 (δ/H_halt read L139–140, `shortObserved()` L143),
  `run()` L157+
- `tests/regression/Phase8511BrickDetector.t.sol` — full (6 tests)

**Contract source (targeted reads, from source not reports):**

- `contracts/GasPassPaymaster.sol` — constants L602–627; `expectedDeposit`
  L1860–1862; `shortObserved` L1868–1876; `shortObservedAtValidation`
  L2042–2044; `_checkFundingLedger` L2055–2063; check-2b call site L2277;
  `rebaselineDeposit` L2002–2030; `withdrawFromEntryPoint` L1733–1751;
  `withdrawalAllowance` L1943–1950; `attributableFloat` L1931–1937;
  `custodyRecipient` L1959–1961; `fundPolicy` L1646–1662;
  `depositToEntryPoint` L1693–1711; `addStake` L1764–1772; `unlockStake`
  L1777; `withdrawStake` L1795–1798; `withdrawNative` L1810–1825;
  `getDeposit` L1824; `getDepositInfo` L1841; `pause` L1546; `unpause`
  L1555; `setPolicyAllowed` L1412–1417; `_requirePointersNotFrozen`
  L1393–1408; pointer setters L1332–1370; `setFeeCeiling` L1573–1580;
  `setGuardian` L1436–1451; `receive()` L1327; reservation-read
  `try/catch` L1925–1935
- `contracts/GasPassPaymasterLib.sol` — `checkFundingLedgerValue` L559–568;
  `attributableFloatValue` L572–576; `custodyRecipient` L580–588;
  `rebaselineAdjustment` L706–714; `setPolicyAllowed` L1264–1304 (freeze
  L1301–1304); `_reconstructSettledCharge` L1615–1645;
  `rebaselinePrechecks` (funding-gate re-run on rebaseline)
- `contracts/GasPassRegistry.sol` — `createPolicy` L462–500
  (`PaymasterAlreadyBound` L493–500, never-cleared record); `revokePolicy`
  L577–592; `paymasterPolicy` mapping L388; `activatePolicy` L505–529
  (revoked terminal L513–514)
- `contracts/IEntryPointV07.sol` — `depositTo` L144; `balanceOf` L147;
  `getDepositInfo` L158; `withdrawTo` L174; `addStake` L179;
  `unlockStake` L182; `withdrawStake` L186; `DepositInfo` struct L104–110
- `scripts/DeployPerPolicyUnit.s.sol` — full (fresh vs reuse step 6,
  wiring read-backs step 5, allowlist step 8, funding gate + fund step 10,
  activate step 11, `_deriveForFunding`)

**Canonical EntryPoint v0.7.0 (repo's own dependency, used as ground truth
for the prefund and deposit-path claims):**

- `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol`
  (package version 0.7.0) — `_validatePaymasterPrepayment` L520–560
  (prefund deducted **before** `validatePaymasterUserOp`); `_validatePrepayment`
  L620+
- `sdk/node_modules/@account-abstraction/contracts/core/StakeManager.sol` —
  `balanceOf` L38–40 (deposit only); `receive()` L42–44
  (`depositTo(msg.sender)`); `depositTo` L63–66; `_incrementDeposit`

**Tests read / re-run (see §9):**

- `tests/regression/Phase859Sergeant2.t.sol` — R-23 measurement L477–556
  (test L494–556), rig L577+
- `tests/regression/Phase858Sergeant1.t.sol` — drift tests L382–470
  (`DRIFT_BUDGET_GAS = 11_000`, L106); direct-deposit tests L735, L806;
  reverted-postOp gap / repeated-drain L477–625; withdrawal invariance
  L710–716

**Not modified:** nothing was written except this report. `git status`
remains clean apart from this file. This report was **not** committed.

---

## 12. Conclusion

For my scope (F-S1-1 and R-23), the Phase 8.5.11 acceptance is correctly
bounded:

- The brick condition as implemented matches the acceptance record exactly
  (formula, threshold, units, strictness, cumulativity), including the
  prefund compensation that makes the detector an exact mirror of live
  validation — verified against the canonical EntryPoint source and by
  execution (a 0.00137-ether-maxCost op validates fine).
- The only unattributed-surplus path is permissionless `depositTo`; stake,
  native balance, and the EntryPoint `receive()` cannot create unattributed
  surplus; detection is path-agnostic as a backstop.
- The detector reads δ and `H_halt` from the paymaster, classifies the
  exact validation quantity, and is pinned to 1 wei at both boundaries
  (6/6 tests pass).
- No false Healthy exists on the brick side; the locked surplus is
  unreachable through the recovery drain (`amount ≤ E_p − H` always,
  recipient fixed to the sponsor); the redeploy runbook preserves the 1:1
  binding at the registry, the allowlist, and the deploy-script layers, and
  the switch window cannot sponsor through the bricked unit.
- R-23 remains exploitable as a charge path (proven by re-executed
  measurement), loss-making at equal fees, bounded by `H_halt + one max
  charge`, insider-role only — and its "loses money" verdict is
  fee-conditional (profitable above a ~35% fee asymmetry), which should be
  recorded precisely (F12-S1-2).
- No practical attack in this scope causes unbounded economic loss; the
  permissionless-donation attack destroys the attacker's own funds.

Two Low findings need record correction, not code changes: the acceptance
doc's false claim that settled spend never moves `SHORT_obs` (F12-S1-1 —
measured systematic +~1–3k gas/op drift toward the upper halt, with an
ops-to-halt budget the monitoring schedule should state), and the
fee-conditionality of the R-23 loss-making verdict (F12-S1-2). Neither
makes the option (a) acceptance unsound. **F-S1-1 remains accepted as a
residual under option (a); it is not fixed, and this audit does not
authorize deployment or submission.**
