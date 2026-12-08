# Phase 8.5.13 — Sergeant 2 Report: CH-43 + CH-10 + C12-01

**Role:** Sergeant 2, Phase 8.5.13 implementation (local only).
**Scope:** CH-43 + CH-10 + C12-01 ONLY. CH-48, C12-02, D-3, ledger, gas
floors are other sergeants' — not touched.
**Base:** HEAD `25534e1` (Phase 8.5.12, Closer 12 FAIL). No commit made
(the coordinator commits). No deployment, transactions, PHRS, Mainnet,
private keys, or paid services. $0 spent.
**Toolchain:** forge 1.10.1, solc 0.8.24, optimizer 200, Cancun
(`export PATH="$HOME/.foundry/bin:$PATH"`).

## 0. Verdicts

| Item | Verdict |
|---|---|
| CH-43 (C12-04) | **FIXED** — on-chain code checks on all four pre-binding pointer setters + `VerifyWiring` enforced inside `deployUnit` (twice) + runbook Step 2c. |
| CH-10 (C12-05) | **FIXED** — FG-1 leg re-gated at binding (`ZeroMaxSpendPerTx` in `Lib.setPolicyAllowed`). Zero-cap policies stay creatable and activatable by design; they can no longer bind. |
| C12-01 (F-12-01) | **DOCUMENTED, no code change** — the fee ceiling is effectively immutable after first funding; no safe in-place re-setting path exists inside the freeze architecture. Proven by test + recorded as a deployment-time constraint (runbook Step 2d, setter docstring, §3 below). The adoption doc's false line is corrected by reference, not by editing the evidence file. |
| Full suite | **NOT GREEN — blocked by a concurrent-work regression, not my scope (§6).** My scope is green: new file 14/14, all four repaired tests pass, all constraining suites pass. The 11 failures are Sergeant 1's CH-48 stipends (Lib `settlePostOpLedgers`), proven by trace. |
| Paymaster size | **24,557 B — 19 B under the EIP-170 limit** (was 24,490 B / 86 B). FLAG — critically thin; see §6. |

## 1. Exact files changed (mine only)

Concurrent sergeants are editing the same repo. The `git diff` at the
time of writing also shows Sergeant 3's work (`OE1_POST_OP_TAIL_GAS`
16,800 → 17,944 in `GasPassPaymaster.sol` ~:719, `docs/F_S1_1_ACCEPTANCE.md`,
`docs/PHASE_8_5_11_D3_D6_ADOPTION.md`, plus untracked
`PHASE_8_5_13_PROOF_LEDGER_UPDATE.md`, `docs/D3_REDERIVATION_8_5_13.md`,
`scripts/recount_ledger.py`). **None of those are mine.** My changes:

| File | Lines (new numbering) | Change |
|---|---|---|
| `contracts/GasPassPaymaster.sol` | `:1360-1362` (`setRegistry`), `:1373-1375` (`setDefender`), `:1388-1390` (`setStreamController`), `:1406-1408` (`setReservation`) | Each setter calls `_requireHasCode(newPointer)` after `_requirePointersNotFrozen()`. |
| `contracts/GasPassPaymaster.sol` | `:1416-1450` | New `_requireHasCode(address)` internal helper (hand-written assembly — see §2.1). |
| `contracts/GasPassPaymaster.sol` | `:1642-1653` (doc comment on `setFeeCeiling`) | Comment-only C12-01 correction (zero bytecode impact). |
| `contracts/GasPassPaymasterLib.sol` | `:294-299` | New error `ZeroMaxSpendPerTx(bytes32 policyId)`. |
| `contracts/GasPassPaymasterLib.sol` | `:1287-1317` (`setPolicyAllowed`, allow path) | FG-1 re-gate: `if (policy.maxSpendPerTx == 0) revert ZeroMaxSpendPerTx(policyId);` right after the `WrongPaymasterBound` check. Also corrected the stale 8.5.10 comment that cited CH-10 for the defender latch (the misclassification itself). |
| `scripts/VerifyWiring.s.sol` | whole file, +~110 lines | New `VerifyWiringLib` library holding the check logic as `internal view verify()`; `VerifyWiring` contract kept as a thin CLI/test wrapper with the identical external interface (`verify(address)`, `WiringCheckFailed`, `run()`). No check changed. |
| `scripts/DeployPerPolicyUnit.s.sol` | `:13` (import), `:57-62` (header), `:319-327` (after step 5), `:424-430` (after step 8) | `VerifyWiringLib.verify(unit.paymaster)` runs after wiring (pre-binding) and after binding (pre-funding). |
| `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` | `:303-389` (new Steps 2c + 2d) | Step 2c: wiring attestation REQUIRED. Step 2d: fee-ceiling irreversibility + exact procedure. |
| `tests/regression/Phase8513Sergeant2.t.sol` | NEW, 14 tests | Regression suite (§5). |
| `tests/regression/MandatoryReservation.t.sol` | `:4` (import), `:31-35` (`using`), `:98-117` (test setup) | 8.5.13 test repair (§5.2): codeless-reservation state now reached by `stdstore` slot write; downstream assertion unchanged. |
| `tests/regression/Phase85Sergeant3.t.sol` | `:4` (import), `:83-87` (`using`), `:193-215` (test setup) | 8.5.13 test repair (§5.2): codeless-defender state now reached by `stdstore` slot write; downstream assertion unchanged. |
| `tests/regression/Remediation.t.sol` | `:4` (import), `:40-44` (`using`), `:161-173` (test setup) | 8.5.13 test repair (§5.2): EOA stream-controller state now reached by `stdstore` slot write; downstream assertion unchanged. |
| `tests/unit/GasPassPaymaster.t.sol` | `:4` (import), `:18-22` (`using`), `:156-170` (test setup) | 8.5.13 test repair (§5.2): codeless-registry state now reached by `stdstore` slot write; downstream assertion unchanged. |
| `PHASE_8_5_13_S2_REPORT.md` | NEW (this file) | Report to the coordinator. |

NOT modified: any `PHASE_8_5_12_*.md`, `GATE_D_*`, or `PHASE_8_5_*.md`
file. In particular `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` (which holds
the false D-6 "resettable" line) was NOT edited — the correction is
recorded by reference in the runbook Step 2d, the setter docstring, and
§3 of this report.

## 2. (a) CH-43 — close the funded-unbound re-point window

### 2.1 On-chain code checks (paymaster setters)

All four pre-binding setters now reject a codeless new pointer with
the existing `PointerHasNoCode` error (same selector as the constructor
check, `0xccf748ac`, verified by `cast sig`); `address(0)` stays
allowed for the three optional pointers ("not configured"); `setRegistry`
still rejects zero first (`ZeroAddress`).

Size drove the form. The Solidity form of one shared helper cost
**+109 B** (24,490 → 24,599 — 23 B OVER the EIP-170 limit, F-858-1
re-opened). The assembly form costs **+65 B** (→ 24,555; after the §2.2
fix, 24,557 — 19 B margin). Precedent: `_linkedStreamCancelled` in the
same file uses hand-written assembly for exactly this reason.

### 2.2 A bug the tests caught in my own first assembly draft (disclosed)

My first assembly helper used `if and(pointer, iszero(extcodesize(pointer)))`.
That is WRONG: `and(pointer, 1)` masks to the address's **lowest bit**,
so it reverted only for ODD codeless addresses. Three of my four setter
tests passed by luck (their `makeAddr` labels happened to be odd);
`test_8513_CH43_setDefenderRejectsCodelessAddress` failed
(`makeAddr("eoa-defender")` is even, `0xf8…8052`), which exposed it.
Fixed to `if and(gt(pointer, 0), iszero(extcodesize(pointer)))`.
Each setter test now tries TWO codeless addresses of opposite parity
(the `makeAddr` label plus `address(0x1234)`, even) so this class of
mistake cannot pass silently again. The fix is in the landed code and
all 14 tests pass; the buggy draft never left the working tree.

### 2.3 Deploy-script enforcement

`VerifyWiring` was unenforced (invoked by no deploy script, absent from
the runbook). Fix, mirroring the CH-47 `VerifyLibraryLinkLib` precedent:
the checks moved into `VerifyWiringLib` (internal library, inlines into
the caller — no helper-contract deployment), and `DeployPerPolicyUnit.deployUnit`
calls `VerifyWiringLib.verify(unit.paymaster)` twice: after step-5 wiring
(pre-binding) and after step-8 binding (pre-funding, when the
bound-policy leg first applies). Either failure aborts the deploy.
The `VerifyWiring` Script contract keeps its exact external interface,
so the existing CH-43 tests (`Phase8510Sergeant1Test`, `new VerifyWiring()`
+ `verify()` + `WiringCheckFailed.selector`) pass unchanged, and the
standalone CLI (`forge script scripts/VerifyWiring.s.sol` with
`GASPASS_PAYMASTER`) still works.

The old read-backs cannot catch what the attestation adds: the
foreign-reservation regression test (§4) proves a reuse-mode deploy with
unit B's reservation on unit A's paymaster passed every pre-8.5.13
check (the paymaster's own pointer equals the passed address) and is
now rejected (`reservation stream controller mismatch` — the
reservation's back-pointers name unit B's stream controller).

### 2.4 Runbook

New **Step 2c (REQUIRED: wiring attestation)** in
`docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`: the enforced procedure, the
standalone command, the five checks, what it cannot check (same-bytecode
redeploys are indistinguishable on-chain — the record must pin the
INTENDED registry address), and abandon-on-failure.

### 2.5 What CH-43 does NOT close (residuals)

- The constructor never took a `reservation_` argument; the reservation
  is still wired only via the post-deploy setter — now code-checked.
- `VerifyWiring` is enforced in `DeployPerPolicyUnit` only. The
  singleton path (`DeployGasPass.s.sol` + `ConfigureGasPass.s.sol`)
  does NOT call it — a hand-rolled/singleton deploy can still skip the
  attestation. The runbook Step 2c documents the standalone command
  for those flows; enforcing it in the singleton scripts was out of
  scope (task named `DeployPerPolicyUnit` only).
- Two same-bytecode deployments remain indistinguishable on-chain
  (documented in Step 2c); the record pins intent, not the chain.
- The freeze still returns early when `boundPolicyId == 0`: an
  UNFUNDED, unbound unit can still be re-pointed — but only at
  code-bearing addresses now, and the attestation runs before binding
  and funding. The remaining pre-binding risk is a wrong-but-real
  contract, which is what the attestation + record exist to catch.

## 3. (b) CH-10 — zero-cap policy must not bind

### 3.1 Option chosen: FG-1 leg at binding (NOT validate(), NOT activation)

The fix is one check in `GasPassPaymasterLib.setPolicyAllowed`
(allow path only; disallow is always safe and unchecked):
`if (policy.maxSpendPerTx == 0) revert ZeroMaxSpendPerTx(policyId);`

**Why NOT `SponsorshipPolicy.validate()` — rejected on evidence:**
`validate()` is called on every create/update. Rejecting zero there
would (1) break `test_gate_maxSpendPerTxZero`, which pins that a
zero-cap policy CAN be created via the registry and is then refused
only by the funding gate ("maxSpendPerTx == 0 means UNLIMITED in
shipped code — the gate refuses to size an unlimited policy"), and
(2) contradict the documented `0 = UNLIMITED` semantics for spending
caps in `SponsorshipPolicy.sol` and `test_FG7_draftPolicyCapToZeroAllowed`
(DRAFT cap removal to zero is allowed). Creation of a zero-cap policy
is legitimate; only BINDING it to a paymaster is the exposure.

**Why NOT an activation gate — rejected on evidence:**
`test_crit2_attackerSponsorActivateAuthorizeCannotSpend` creates the
zero-cap attacker policy, ACTIVATES it, and asserts
`isPolicyActive(id)` is true — its documented point is that the
allowlist (not activation) is the second gate that stops the attacker.
An activation gate would break that test and rewrite a CRIT-2 security
property. Binding is the paymaster-exposure choke point: nothing can
sponsor without the allowlist.

**Why NOT a full funding-gate re-run at binding — infeasible:**
deploy-only mode binds BEFORE defender params exist, so a full gate
re-run would fail `defender-cap-zero` on every live two-step deploy.
Only the FG-1 leg (`maxSpendPerTx != 0`) is enforced at binding.

**Why the update path needs no extra gate:** FG-7 blocks
cap-removal-to-zero on any non-DRAFT policy while the deposit is
nonzero (`CapRemovedWhileFunded`), and the deposit can never reach
zero (`test_FG7_stillBlockedAfterMaxWithdrawal`). A DRAFT policy can
be updated to zero-cap, but it must then bind (blocked by the new
gate) and fund (blocked by the funding gate's `maxSpendPerTx-zero`)
before it can sponsor. The remaining sliver — bind-while-nonzero,
update-to-zero while UNFUNDED (deposit 0, FG-7 passes), reactivate,
then legacy-fund with a NEVER-CONFIGURED defender (whose zero params
skip the `depositToEntryPoint` gate) — requires an owner to skip
defender configuration AND use the legacy funding path AND mutate the
cap inside the "owner trusted until bound+funded" window; it is
recorded here as a residual, not closed. Closing it would require the
activation gate rejected above.

### 3.2 Evidence base (all verified by reading code/tests, not assumed)

- Funding gate rejects zero-cap only on funding calls
  (`Lib._derive` → `"maxSpendPerTx-zero"`, `:1487-1488`).
- `depositToEntryPoint` runs the gate ONLY when a policy is bound AND
  defender params are all nonzero (`Lib:528-540`); while unbound it is
  ungated — the pre-funded hole.
- `setPolicyAllowed` and `activatePolicy` previously checked nothing
  about `maxSpendPerTx` (confirmed by grep + S3).
- `checkSpending` skips check 8 when `maxSpendPerTx == 0`
  (`Lib:1050`), so a bound zero-cap policy sponsors with per-op spend
  bounded only by prefund/deposit/float.

## 4. (c) C12-01 — fee ceiling is NOT resettable on a live funded unit

### 4.1 Outcome: DOCUMENTED as a deployment-time constraint (no code change)

I evaluated the implementation alternative and rejected it with
evidence. The three candidate guards:

1. **Paused-only bypass** (`if (!paused()) _requirePointersNotFrozen()`):
   theater. The freeze does not read `paused`, and — decisively — the
   ceiling is read ONLY on funding/derivation paths (`_derive`,
   `fundingDerivation`, `checkFundingGate`, `fundPolicy`,
   `depositToEntryPoint` gate, `rebaseline`; verified by grep — NO
   reader in `validatePaymasterUserOp`, `checkSpending`, or `postOp`).
   Pause therefore changes nothing about what a re-set could affect:
   it cannot strand or re-price in-flight ops, because the ceiling
   never touches them. A paused-only guard would claim safety it does
   not provide.
2. **Unconditional owner-only re-set while live**: fails closed the
   wrong way. A new ceiling desynchronizes the defender's stored
   `C_p`/`T_p` from the derivation, so the NEXT funding/rebaseline
   fails with `defender-cap-mismatch` until the defender is
   re-derived and updated — proven in test
   (`test_8513_C1201_ceilingChangeWithoutDefenderRederivationBricksFunding`).
   It trades one funding halt (ceiling too low) for another (cap
   mismatch), blocks rebaseline (the drift-halt recovery) in between,
   and re-opens exactly what CH-44 froze ("resizing the gate under
   live funds must not be a silent admission change").
3. **Atomic re-set + re-derivation + defender update in one call**:
   not implementable in a setter — the paymaster is not the defender
   admin, so it cannot call the defender setters; it would need new
   roles/wiring across two contracts, a multi-transaction procedure,
   and paymaster size that does not exist (19 B margin, §5). Out of
   scope and high-risk.

So there is no honest minimal safe in-place path. The ceiling is a
deployment-time constant.

### 4.2 Proof (tests — all pass; they PIN existing behaviour)

- `setFeeCeiling` reverts `PointersFrozenWhileFunded` on a
  bound+funded unit (exact args pinned).
- Pause does NOT unfreeze it (same revert while paused).
- Maximal withdrawal leaves `H` (0.0406286 ether) behind — deposit
  never reaches 0 — and the ceiling stays frozen after the drain.
  Remaining deposit after max drain is asserted `> 0` (measured
  0.0406286 ether in the test run).
- Desync proof (bound-but-UNFUNDED unit): the ceiling CAN be re-set
  while unfunded, but the funding gate then fails
  `defender-cap-mismatch`; re-deriving + updating the defender
  restores it. The coordinated procedure works only while unfunded —
  which is exactly the state a live unit is never in again.

### 4.3 Exact procedure (recorded in runbook Step 2d + setter docstring)

1. BEFORE first funding, read the LIVE Atlantic base fee; set
   `GASPASS_UNIT_FEE_CEILING_WEI` to base fee + safety multiple.
   Record the live base fee, the multiple, and the ceiling in the
   deployment record next to the unit. Never copy the 1 gwei test
   fixture into a deployment.
2. If live base fee later exceeds the ceiling, new fundings and
   rebaselines revert fail-closed (`basefee-above-feeCeiling`);
   already-funded policies keep validating. Do NOT fund that unit
   further.
3. To change the ceiling: deploy a FRESH unit with the new ceiling
   (`DeployPerPolicyUnit`, same procedure as a normal per-policy
   deployment — see `docs/F_S1_1_REDEPLOY_RECOVERY.md` Steps 4–6),
   migrate users/reserver to the new policy, drain the old unit via
   its withdrawal allowance, abandon the old unit. A fresh policy is
   required (1:1 binding forbids re-pointing a policy at another
   paymaster, CH-26).
4. This corrects the adoption record's D-6 line ("re-setting it after
   a base-fee breach is an owner action",
   `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` §D-6): true only for
   never-funded units. That file is audit evidence and was NOT edited.

## 5. Tests

New file `tests/regression/Phase8513Sergeant2.t.sol` — **14 tests,
14 passed, 0 failed** on the fixed tree
(`forge test --match-contract Phase8513Sergeant2Test`):

| Test | Proves |
|---|---|
| `test_8513_CH43_setReservationRejectsCodelessAddress` | `setReservation(EOA)` → `PointerHasNoCode` (odd + even addr) |
| `test_8513_CH43_setRegistryRejectsCodelessAddress` | same for `setRegistry` |
| `test_8513_CH43_setDefenderRejectsCodelessAddress` | same for `setDefender` |
| `test_8513_CH43_setStreamControllerRejectsCodelessAddress` | same for `setStreamController` |
| `test_8513_CH43_zeroOptionalPointersStillAllowed` | `address(0)` still accepted (positive) |
| `test_8513_CH43_codeBearingPointersStillAccepted` | real contracts still accepted (positive) |
| `test_8513_CH43_deployUnitRejectsForeignReservation` | reuse-mode cross-wired reservation → `WiringCheckFailed("reservation stream controller mismatch")` |
| `test_8513_CH43_deployUnitAcceptsGoodUnit` | good unit deploys through both attestations (positive) |
| `test_8513_CH10_prefundedZeroCapPolicyCannotBind` | pre-funded unit: create + activate zero-cap OK, bind → `ZeroMaxSpendPerTx` |
| `test_8513_CH10_nonzeroCapPrefundedPolicyBindsAndFunds` | nonzero-cap binds + gate passes + FG-11 top-up funds (positive) |
| `test_8513_C1201_feeCeilingFrozenOnBoundFundedUnit` | freeze binds (pin) |
| `test_8513_C1201_pauseDoesNotUnfreezeFeeCeiling` | pause is not an escape hatch (pin) |
| `test_8513_C1201_maxWithdrawalCannotReachZeroDeposit` | deposit never reaches 0; ceiling stays frozen (pin) |
| `test_8513_C1201_ceilingChangeWithoutDefenderRederivationBricksFunding` | desync proof + coordinated recovery (pin) |

### 5.1 Fail-on-old-code evidence (disposable copy, repo untouched)

Method (no `git stash` — other sergeants have uncommitted work in the
same tree): copied the repo to `~/workspace/tmp-8513-s2-old/`,
reverted ONLY my five source files there to HEAD `25534e1`
(`git show HEAD:<path>`, verified 0 matches for `_requireHasCode` /
`ZeroMaxSpendPerTx` / `VerifyWiringLib`), kept my test file (one
reference patched to the raw selector `0x6213a113`, since the new error
name does not exist on old code — otherwise the file does not compile
there, which is itself a signal). Result on old code: **8 passed,
6 failed** — exactly the six fix tests fail with "next call did not
revert as expected" (4 setter tests, deploy foreign-reservation,
zero-cap bind), while all 8 positives/pins pass. On the fixed tree the
same file is **14/14**. The copy is left in place for inspection; it is
outside the repo and does not pollute the merge.

Note the C12-01 tests pass on BOTH trees by design: they pin existing
behaviour that justifies the documentation outcome; there is no code
change for (c) to fail against.

### 5.2 Four pre-existing tests had to be repaired (CH-43 moved the check earlier)

The first full-suite run on the fixed tree failed **4 tests** — all
pre-existing tests that deliberately wire a codeless pointer **via the
setters** to prove the downstream fail-closed behaviour:

| Test | File | Proved (downstream) |
|---|---|---|
| `test_mandatory_codelessReservationAddress_reverts` | `tests/regression/MandatoryReservation.t.sol` | validation reverts `ReservationNotConfigured` with a codeless reservation |
| `test_med2_codelessDefenderCheck1FailsClosed` | `tests/regression/Phase85Sergeant3.t.sol` | validation reverts `DefenderHalted` with a codeless defender |
| `test_regression_stream_eoaControllerValidationReverts` | `tests/regression/Remediation.t.sol` | validation reverts `StreamControllerNotConfigured` with an EOA controller |
| `test_postOp_codelessRegistryEmitsAndSettles` | `tests/unit/GasPassPaymaster.t.sol` | postOp emits `SpendRecordFailed` and settles with a codeless registry |

Each test's own comment documents the 8.5.10 workaround it relied on:
"construct valid, then swap the pointer while unbound (the freeze
engages only once bound+funded)". The CH-43 fix mandated by this phase
closes exactly that swap path, so the setups became unreachable through
any public function — the tests failed at the setter with
`PointerHasNoCode`, not at their assertions. This is the intended
consequence of the fix, not a regression: the check moved earlier
(setter) and got stronger (the state can no longer be wired at all).

The repair preserves the downstream coverage instead of deleting it:
each test now reaches the same codeless-pointer state by a direct
`stdstore` slot write (`stdstore.target(pm).sig("x()").checked_write(addr)`,
test-only bypass, with a Phase 8.5.13 comment at the setup), and the
original assertion is unchanged. Two forge-std notes: this version's
write API is snake_case `checked_write` (not `checkedWrite`), and the
`using stdStorage for StdStorage;` directive must be declared inside
each test contract (the one in `StdCheats` does not propagate) — hence
the import + `using` line in each of the four files. The setter
rejection itself is covered by the new §5 tests. All four tests pass
again on the fixed tree (re-run individually, then in the full suite,
§6). The downstream fail-closed code stays as defense-in-depth for a
state that is now unreachable except by direct storage manipulation.

## 6. Sizes + full suite

`forge build --sizes` (current combined tree):

| Contract | Before (8.5.12) | After | Margin |
|---|---|---|---|
| GasPassPaymaster (runtime) | 24,490 B | **24,557 B** | **19 B** under EIP-170 24,576 |
| GasPassPaymasterLib | 20,467 B | **20,563 B** (combined tree) | 4,013 B |
| GasPassRegistry | 19,976 B | 19,976 B | 4,600 B |

Paymaster: CH-43 cost +67 B (+65 B assembly helper + 4 call sites,
+2 B for the §2.2 `gt()` fix); S3's `OE1_POST_OP_TAIL_GAS` change is
size-neutral (both values are 2-byte PUSH2 immediates), so 24,557 B is
the paymaster size attributable to my scope + S3. **FLAG: the paymaster
margin is now 19 B, down from 86 B.** Any future paymaster addition
re-opens F-858-1; the size test (`Phase859SizeLimitTest`, asserts
runtime ≤ 24,576) is the guard and passes (4/4, §6.2). Atlantic
enforcement of EIP-170 remains UNVERIFIED (as before).

Library: my CH-10 change cost **+40 B** (20,467 → 20,507 B, measured
before the concurrent Lib edits). The Lib is now 20,563 B because
Sergeant 1's CH-48 work landed in the same file afterwards (+56 B:
the 13 stipend constants at `Lib:241-299` plus the stipended call
sites — the diff hunks `@@ -241`, `@@ -260`, `@@ -774`–`@@ -958`
are S1's, mine are `@@ -288` (error) and `@@ -1275` (binding check)).

### 6.1 Full suite — two runs

**Run 1** (`forge test`, 260.9 s, tree with my code complete, before the
§5.2 test repairs): **789 passed, 4 failed, 2 skipped (795 total)** —
the 4 failures were exactly the §5.2 setter-conflict tests.

**Run 2** (`forge test`, 160.6 s, after the §5.2 repairs, on the current
combined tree): **783 passed, 11 failed, 2 skipped (796 total)** — one
test added by another sergeant between runs (796 vs 795). All four
§5.2 tests now pass. The 11 failures are NEW and are all in the
postOp-settlement recording family — **none is in my scope, none is
caused by my changes** (my changes do not touch `postOp`,
`settlePostOpLedgers`, daily ledgers, or failure feeds; and these same
11 tests PASSED in Run 1 with my code already in place — the only
difference is Sergeant 1's CH-48 Lib change landing between the runs,
Lib 20,507 → 20,563 B).

### 6.2 The 11 failures — Sergeant 1's CH-48 stipend regression (NOT mine, do not fix here)

All 11 assert a recorded value that stayed 0 (or, for the checkpoint
test, a wrong split) after `postOp`:

| Test | Suite |
|---|---|
| `test_p84_postOp_worstCase_opReverted`, `test_p84_postOp_worstCase_revokeTripwire_opReverted` | `tests/gas/GasProfilesPhase84.t.sol` |
| `test_fdef1_opSucceededPostOpRecordsNoFailure`, `test_fdef1_opRevertedPostOpRecordsFailure`, `test_fdef1_twoRevertedOpsCountTwo` | `tests/regression/Phase84FollowUpFixes.t.sol` |
| `test_TN1_N1_sponsoredOpSpendsOnlyA` | `tests/regression/Phase858TN1.t.sol` |
| `test_low10_streamPortionConsumesDailyLedger`, `test_low10_secondStreamOpBlockedByDailyLimit` | `tests/regression/Phase85Sergeant3.t.sol` |
| `test_crit2_spendRateThresholdTripsBreaker` | `tests/regression/PolicyAllowlist.t.sol` |
| `test_checkpoint_staleUnderAdmitsThenCheckpointAdmits` (recorded 1.17e15 vs expected 3e14) | `tests/regression/StreamCheckpoint.t.sol` |
| `test_postOp_recordsSpendAndCounts` | `tests/unit/GasPassPaymaster.t.sol` |

**Mechanism, proven by trace** (`forge test --match-test
test_postOp_recordsSpendAndCounts -vvvv`, saved at
`/tmp/trace1.log`): the registry side SUCCEEDS —
`GasPassRegistry::recordSpend` returns `[Stop]`, `SpendRecorded`
emitted, `getUserSpent`/`getPolicySpent`/`getTotalSpent` all read
0.01065 ether. The defender side FAILS: `SelfDefendingController::
recordSpend` (stipend 56,000) does all its work and emits
`SpendRecorded`, then returns **`[ReentrancySentryOOG]`** — it runs
out of gas on the `nonReentrant` sentry-unlock SSTORE at the very end,
so the whole subcall reverts; the Lib's try/catch swallows it and
emits `DefenderReportFailed("recordSpend")`, leaving
`defender.getTotalSpent()` at 0. `recordAttempt` (stipend 43,000)
fails identically (`AttemptRecorded` emitted, then
`ReentrancySentryOOG`, then `DefenderReportFailed("recordAttempt")`).
So the stipends, sized from the P84-shape measurement (recordSpend
53,979 → 56,000; recordAttempt 41,084 → 43,000), do not cover the
honest cost on other shapes (first-write SSTOREs: zero→non-zero user
totals here vs the measured shape), and the shortfall bites at the
sentry unlock — after the work is done, so the revert is silent
except for the `DefenderReportFailed` event. Notably even the two
P84 tests themselves now fail, so the stipends do not cover the shape
they were measured on either. The fix belongs to Sergeant 1 (re-size
the stipends across shapes, accounting for first-write SSTOREs, the
63/64 forwarding haircut — the trace shows the registry call
forwarded 191,493 of the 192,500 stipend — and the reentrancy-unlock
tail gas); I did not touch S1's code. The coordinator should treat
the phase as NOT GREEN until S1 fixes this and the full suite is
re-run.

**Targeted suites (from Run 2 — all green except the CH-48
failures above):** `Phase8513Sergeant2Test` 14/14 ✓;
`Phase8510Sergeant1Test` 14/14 ✓ (CH-42/CH-44/CH-43, incl. the
`VerifyWiring` wrapper tests); `Phase858ConfigGateTest` 34/34 ✓;
`PolicyAllowlistTest` 9/10 (1 fail = `test_crit2_spendRateThresholdTripsBreaker`,
CH-48, above); `Phase859SizeLimitTest` 4/4 ✓; `MandatoryReservationTest`
23/23 ✓; `RemediationTest` 16/16 ✓; `GasPassPaymasterTest` 55/56
(1 fail = `test_postOp_recordsSpendAndCounts`, CH-48, above);
`Phase85Sergeant3Test` 21/23 (2 fails = the `low10` tests, CH-48,
above); `Phase8513Sergeant3Test` 3/3 ✓; `ERC7562RemediationTest`
28/28 ✓.

SDK vitest was NOT re-run: no SDK file was touched by my changes
(Solidity + deploy scripts + runbook + tests only).

## 7. What was NOT fixed / remaining risks in my scope

- **Full suite NOT GREEN — CH-48 stipend regression (Sergeant 1's
  scope, §6.2):** 11 postOp-recording tests fail on the current tree
  because S1's stipends are too tight for the defender's
  `nonReentrant` calls (proven `ReentrancySentryOOG` on the sentry
  unlock). My scope is green, but the phase cannot be called complete
  until S1 re-sizes the stipends and the suite is re-run. I did not
  touch S1's code.
- **Paymaster size margin 19 B** (§6) — the binding constraint on
  any future paymaster work, including Sergeant 1's CH-48 stipends if
  they touch the paymaster. My CH-43 checks are the minimum viable
  form; there is no further golf available in them without dropping a
  setter (not permitted by the task).
- **CH-43 singleton path unenforced** (§2.5): `DeployGasPass` /
  `ConfigureGasPass` do not call `VerifyWiring`; only the standalone
  command + runbook cover them.
- **CH-10 update-while-unfunded sliver** (§3.1): bind-nonzero →
  update-to-zero while unfunded → reactivate → legacy-fund with a
  never-configured defender. Requires owner misconfiguration inside
  the trusted window; closing it needs the activation gate, which
  would rewrite a documented CRIT-2 property.
- **C12-01 has no code fix by design** (§4): a too-low ceiling on a
  live unit is a permanent funding halt until the unit is abandoned
  and replaced. The procedure is documented; nothing enforces the
  ceiling choice at deploy time beyond the existing
  `ProcedureRequiresFeeCeiling` (nonzero) guard — there is no
  "ceiling ≥ live base fee × multiple" check in the script.
- **Concurrent-edit note:** Sergeant 3's `OE1_POST_OP_TAIL_GAS`
  change shares `GasPassPaymaster.sol` with my edits (different
  hunks, no conflict); the coordinator should confirm the merge keeps
  both. I did not touch any file another sergeant owns.
- **F-S1-1 (a)/(b) and R-23:** not decided (user decisions) — untouched.
- No Phase 8.5.14 or re-audit begun. No commit made.
