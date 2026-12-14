# Phase 8.5.13 — Fix Report: Closer 12 Findings

**Phase:** 8.5.13 (implementation) · **Date:** 2026-12-08 · **Repo:**
`~/workspace/pharos-gaspass/`, branch `master`, base HEAD `25534e1`
(Phase 8.5.12, Closer 12 — verdict FAIL, audited commit `92c4612`).
**Local only.** No deployment, no live transaction, no Mainnet, no PHRS,
no private keys, no paid services. $0 spent.
**Coordinator + exactly 3 sergeants** (separate scopes, built separately).
**Nothing in this phase authorises deployment or submission. Project
verdict stays FAIL until a fresh independent re-audit (closer 13) passes.**

## Headline

All seven Closer 12 findings assigned to this phase are closed or
resolved, and the coordinator-verified full suite is green:

| Finding | Before (Closer 12) | After (8.5.13) |
|---|---|---|
| CH-48 / C12-03 — postOp gas inflation via uncapped external calls | P, OPEN (new channel, PROVEN) | **D — fixed** (13 stipends; floor binds vs any single malicious pointer) |
| CH-43 / C12-04 — funded-unbound re-point window | P, OPEN (PARTIAL) | **D — fixed** (setter code checks + VerifyWiring enforced in deploy) |
| CH-10 / C12-05 — zero-cap policy bindable on pre-funded unit | P, OPEN (MISCLASSIFIED) | **D — fixed** (FG-1 re-gated at binding) |
| C12-01 — fee ceiling not resettable on live funded unit | P, OPEN (Medium) | **D — resolved as deployment-time constraint** (no safe in-place re-set exists; proven by test; exact procedure recorded) |
| C12-02 — settled-spend drift self-trips upper halt | P, OPEN (Low) | **D — fixed at source** (tail recalibration; drift +1,030 → +1 gas/op) |
| C12-06 — `D0_p` dead/stale; spec-form D-3 tautological | P, OPEN (Low) | **D — resolved** (spec form deleted; re-derivation delivered) |
| N-CFG-3 — D-3 re-derivation not attempted | NP | **C — re-derivation delivered, conditional** |

**Proof ledger (merged, coordinator-verified): 166 ids — P 58 / C 50 /
NP 13 / R 17 / S 13 / D 15** (was P 64 / C 49 / NP 14 / R 17 / S 13 /
D 9). Seven moves: N-CFG-3 NP→C; C12-01/02/03/04/05/06 P→D.
See `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md` (recount by script,
reproduced exactly).

**Tests (coordinator-verified): Forge 794 passed / 0 failed / 2
skipped (796 total, 52 suites); SDK vitest 142/142 (11 files).**
**Sizes: paymaster 24,557 B (19 B under the EIP-170 limit —
critically thin); lib 20,563 B.**

## 1. What was fixed

### 1.1 CH-48 / C12-03 — postOp gas stipends (Sergeant 1)

**Problem.** `settlePostOpLedgers` made 13 external calls with no
`{gas:}` stipend, so a malicious/slow pointer could inflate postOp gas
past the 650k floor. Closer 12 cited lib lines :791/:859/:910/:933/
:938/:961.

**Fix.** 13 `POSTOP_*_CALL_GAS` constants
(`contracts/GasPassPaymasterLib.sol:304–316`) + 13 `{gas:}`
annotations on every postOp external call. Final stipends (sum
565,500): `isStreamCancelled` 28,000; `accruedQuota` 6,000;
`spendFromStream` 48,000; registry `recordSpend` 196,000;
`recordStreamDailySpend` 30,000; `hasReservation` 3,500; `settle`
85,000; defender `recordSpend` 60,000; `recordAttempt` 47,000;
`recordFailure` 35,000; `isPolicyActiveStored` 3,000;
`getAuthorization` 6,000; `checkEntitlement` 18,000.

**How they were sized (and the two bugs found while sizing).** All
honest costs from the Foundry trace (P84 worst-case opReverted,
cold/first-write, max across shapes). The critical correction: the
trace bracket is NET of the 4,800 gas refund the storage-based
`ReentrancyGuard` earns on the `_status` reset (2→1) — but the refund
is only realised at transaction end, so a call needs the GROSS (net +
4,800) to complete. The v1 stipends were sized from net values and
under-sized every `nonReentrant` callee by 4,800.
- **Bug 1 (11 failures in S2's Run 2):** defender `recordSpend` at
  56,000 did all its work, emitted `SpendRecorded`, then returned
  `[ReentrancySentryOOG]` on the unlock SSTORE; the Lib try/catch
  emitted `DefenderReportFailed("recordSpend")` and
  `defender.getTotalSpent()` stayed 0. Fixed by gross sizing
  (defender recordSpend 53,979 + 4,800 = 58,779 → 60,000;
  recordAttempt 45,884 → 47,000; recordFailure 33,973 → 35,000;
  spendFromStream 45,608 → 48,000). All 11 pass.
- **Bug 2 (3 further failures on the full-suite re-run):**
  `recordStreamDailySpend` OOGed at 9,000 in the LOW-10 shape. In
  that shape `recordSpend` is called with amount 0, so its
  `_dailySpent += 0` is a no-op and `recordStreamDailySpend` pays the
  full first-write SSTORE (22,100) for 27,799 total — vs 7,899 in the
  P84 shape where `recordSpend` (nonzero) had already done the
  first-write. Failing: `test_low10_streamPortionConsumesDailyLedger`,
  `test_low10_secondStreamOpBlockedByDailyLimit`,
  `test_checkpoint_staleUnderAdmitsThenCheckpointAdmits` (cascade:
  the under-recorded daily ledger lets a later op through). Fixed by
  raising the stipend to 30,000 (27,799 + 2,201 margin). All 3 pass.

**PostOp floor vs adversarial pointers** (harness
`tests/regression/Phase8513Sergeant1CH48.t.sol`, burning mocks,
burnGas 200,000, opReverted):

| Case | Measured | Floor | Headroom |
|---|---|---|---|
| Honest (real contracts) | 626,543 | 650,000 | 23,457 (3.61%) |
| Burning REGISTRY | 647,172 | 650,000 | 2,828 |
| Burning DEFENDER | **649,123** | 650,000 | **877** |
| Burning RESERVATION | 544,607 | 650,000 | 105,393 |
| Burning STREAM | 112,931 (gas-to-revert, fail-closed) | 650,000 | — |
| Burning REG+RES+DEF | 585,081 | 650,000 | 64,919 |

**Verdict: the floor binds against any single malicious pointer**
(the realistic CH-48 threat). The all-pointers-burning aggregate
(base ~131,490 + Σ stipends 565,500 = ~696,990) exceeds the floor —
but it cannot complete in practice because the stream fail-closed
reverts first (112,931). See §4 for the 700k-floor decision (NOT
adopted in this phase).

**Validate floor — M2 vs Method A: the floor HOLDS.** M2: 297,329
(P84's own test) / 294,973 (S1 fixture). Method A: 300,710 (710
over). Binary search (real `handleOps`, canonical EntryPoint v0.7.0
etched): minimum `paymasterVerificationGasLimit` = 300,000 exactly —
but that is the paymaster's OWN `PmVerificationGasTooLow` check
(`GasPassPaymaster.sol:2702–2706`), not the AA36 meter (confirmed:
L=299,999 reverts `PmVerificationGasTooLow(299999, 300000)`).
Decisive: Foundry **resets the access list between top-level calls**
(`isStreamCancelled` top-level #1 = 33,278, #2 = 33,269, both cold;
inner #1 = 31,111 cold, #2 = 2,605 warm), so **every M2 measurement
IS a cold measurement** — the `docs/GAS_REPORT.md`/P84 premise is
correct. Method A overstates by ~710+ via test-frame overhead (~5,091
in the postOp trace). **The 710-gas "breach" is a measurement artifact,
not a real breach. Method A is the wrong methodology; M2 is the better
estimate. No floor change needed.** The 63/64 forwarding haircut was
ruled OUT in the harness (gasleft measured 1,039,961,179 before the
defender's recordSpend — the full stipend IS forwarded; the "191,493
forwarded of 192,500" is the registry call's consumption, not the
forwarded amount). It could still bind in production for late calls;
flagged for the re-audit.

**Tests.** `tests/regression/Phase8513Sergeant1CH48.t.sol`, 8/8
passing (honest unchanged; burning registry/reservation/defender/
all-non-stream bounded under the floor; burning stream reverts
fail-closed; unstipended-vs-stipended proof; validate M2 after fix).
**Fail-on-old-code evidence (three forms):** (1) test 7 —
unstipended burning `recordSpend` consumes 233,527 (full 200k burn +
overhead), stipended at 196,000 consumes 196,636; old lib had NO
stipend (verified from HEAD). (2) The 11 S2 Run-2 failures failed on
v1 stipends, pass on v2. (3) The 3 low10/checkpoint failures failed
on the 9,000 `recordStreamDailySpend`, pass on 30,000. No `git stash`
comparison (unsafe with concurrent editors). Note: burning tests'
validation M2 reads 300,176–318,517 because the forwarding wrapper
adds ~5k–21k overhead — a test artifact; the floor assert is only in
the honest tests (real pointers, M2 294,973).

**Residuals in this scope.** (1) Thin defender stipend margins
(~1,000–1,200) and thin single-defender floor margin (877). (2)
**`windowSeconds > 0` gap:** a policy with `windowSeconds > 0` pays
one extra `_windowTxCount` SSTORE in `recordSpend` (~+20,000
first-write) that 196,000 does not cover — first op of a new window
epoch fails best-effort (`SpendRecordFailed`; funding ledger still
correct; registry quota under-counted by one op, self-correcting next
op). `defaultPolicy` has `windowSeconds: 0`, so no test exercises
it. Covering it properly needs the registry stipend raised AND the
postOp floor at 700k (see §4). (3) All-pointers-burning aggregate
over the floor (~696,990 vs 650,000) — same 700k fix. (4)
`spendFromStream` refund tension (unexplained): it succeeded at v1
43,000 though computed gross is 45,608; sized at 48,000 for safety.
(5) 63/64 haircut in production for late calls — re-audit should
check late-call gasleft. (6) S1's changes are lib-only; the
paymaster's +67 B is the other sergeants' work.

### 1.2 CH-43 / C12-04 — funded-unbound re-point window (Sergeant 2)

**Fix.** (1) Code checks on all four pre-binding setters
(`setRegistry`/`setDefender`/`setStreamController`/`setReservation`,
`contracts/GasPassPaymaster.sol:1360–1408`): each calls the new
`_requireHasCode(address)` helper (`:1416–1450`, hand-written
assembly — Solidity form cost +109 B, over the limit; assembly form
+65 B). Reverts the existing `PointerHasNoCode` (`0xccf748ac`);
`address(0)` stays allowed for optional pointers. A first assembly
draft used `if and(pointer, iszero(extcodesize(pointer)))` — masks to
the lowest bit, reverts only for ODD codeless addresses; caught by
`test_8513_CH43_setDefenderRejectsCodelessAddress`
(`makeAddr("eoa-defender")` is even). Fixed to `gt(pointer, 0)`; each
setter test now tries two codeless addresses of opposite parity.
(2) `VerifyWiring` enforced in `deployUnit`
(`scripts/DeployPerPolicyUnit.s.sol`): `VerifyWiringLib.verify(unit.
paymaster)` after step-5 wiring (pre-binding) and after step-8
binding (pre-funding); either failure aborts the deploy.
`scripts/VerifyWiring.s.sol` refactored (checks extracted into
`VerifyWiringLib`, identical external interface). (3) Runbook Step 2c
(REQUIRED wiring attestation).

**Tests.** `tests/regression/Phase8513Sergeant2.t.sol`, 14/14 pass (4
CH-43 setter rejections, 2 positives, 2 deploy attestation incl.
foreign-reservation rejection, 2 CH-10 incl. positive bind-and-fund,
4 C12-01 pins). **Fail-on-old-code:** disposable copy
(`~/workspace/tmp-8513-s2-old/`, S2's 5 source files reverted to HEAD
`25534e1`, repo untouched): 8 passed, 6 failed — exactly the six fix
tests fail; fixed tree 14/14. C12-01 tests pass on both trees by
design (they pin existing behaviour). **Four pre-existing tests had
to be repaired:** they deliberately wired codeless pointers via the
setters (8.5.10 workaround: "construct valid, then swap the pointer
while unbound") to prove downstream fail-closed behaviour; the
mandated setter checks made those setups unreachable, so they failed
at the setter with `PointerHasNoCode`. Repaired by reaching the same
state via direct `stdstore` slot write (`checked_write`) with
original assertions unchanged:
`test_mandatory_codelessReservationAddress_reverts`,
`test_med2_codelessDefenderCheck1FailsClosed`,
`test_regression_stream_eoaControllerValidationReverts`,
`test_postOp_codelessRegistryEmitsAndSettles`. All four pass again.

**Residuals.** Singleton deploy path (`DeployGasPass`/
`ConfigureGasPass`) does not call `VerifyWiring` (standalone command
+ runbook only — the task named `DeployPerPolicyUnit` only); the
setter code checks DO cover the singleton path. Same-bytecode
redeploys indistinguishable on-chain. Unfunded unbound units can
still be re-pointed, but only at code-bearing addresses (by design,
pre-binding).

### 1.3 CH-10 / C12-05 — zero-cap policy must not bind (Sergeant 2)

**Fix.** FG-1 leg re-gated at binding: `setPolicyAllowed` (allow path
only; disallow is always safe and unchecked) reverts
`ZeroMaxSpendPerTx(bytes32)` (`0x6213a113`) when
`policy.maxSpendPerTx == 0`
(`contracts/GasPassPaymasterLib.sol:294–299`, `:1287–1317`). Also
corrected the stale 8.5.10 comment that cited CH-10 for the defender
latch (the misclassification itself).

**Option justified with evidence.** NOT `SponsorshipPolicy.validate()`
— rejecting zero there would break `test_gate_maxSpendPerTxZero`
(pins zero-cap policies ARE creatable, refused only by the funding
gate) and contradict documented `0 = UNLIMITED` semantics; creation
of a zero-cap policy is legitimate, only BINDING it is the exposure.
NOT an activation gate — would break
`test_crit2_attackerSponsorActivateAuthorizeCannotSpend` (CRIT-2
property: allowlist, not activation, is the second gate). NOT a full
funding-gate re-run at binding — infeasible (deploy-only mode binds
before defender params exist; a full re-run would fail
`defender-cap-zero` on every live two-step deploy). Update path needs
no extra gate: FG-7 blocks cap-removal-to-zero while funded, and the
deposit never reaches zero.

**Residual sliver (recorded, not closed).** Bind-while-nonzero →
update-to-zero while UNFUNDED (deposit 0, FG-7 passes) → reactivate →
legacy-fund with a NEVER-CONFIGURED defender (whose zero params skip
the `depositToEntryPoint` gate). Requires an owner to skip defender
configuration AND use the legacy funding path AND mutate the cap
inside the "owner trusted until bound+funded" window. Closing it
needs the rejected activation gate. A future re-audit may give it its
own row.

### 1.4 C12-01 — fee ceiling irreversibility (Sergeant 2)

**Outcome: DOCUMENTED as a deployment-time constraint, no code
change.** Three candidate guards evaluated and rejected with evidence:
(1) paused-only bypass is theater (ceiling is read only on
funding/derivation paths, never in validate/checkSpending/postOp);
(2) unconditional owner re-set desynchronizes the defender's stored
`C_p`/`T_p`, so the next funding/rebaseline fails
`defender-cap-mismatch` — proven in test; (3) atomic re-set +
re-derivation + defender update is not implementable in a setter
(paymaster is not defender admin; 19 B margin). **Procedure
(runbook Step 2d):** before first funding, read the LIVE Atlantic
base fee, set the ceiling to base fee + safety multiple, record
fee/multiple/ceiling in the deployment record (never copy the 1 gwei
test fixture); if the live base fee later exceeds the ceiling, new
fundings/rebaselines revert fail-closed and already-funded policies
keep validating — do not fund further; to change the ceiling, deploy
a FRESH unit with the new ceiling, migrate users/reserver, drain the
old unit, abandon it (fresh policy required, 1:1 binding CH-26).
Tests pin: freeze binds on bound+funded units; pause does not
unfreeze; max withdrawal leaves 0.0406286 ether behind (deposit never
reaches 0); desync proof + coordinated recovery works only while
unfunded. The adoption doc's false line is corrected by reference
(dated D-6 correction in `docs/PHASE_8_5_11_D3_D6_ADOPTION.md`).

**Coordinator judgment (J-13-05a).** The task framed this item as
"implement a safe re-setting path OR prove why it cannot be done
safely and record it as a deployment-time constraint with the exact
procedure". Sergeant 2 delivered the second branch with test proof.
The row therefore moves P→D — the obligation (resolve the
irreversibility question) is satisfied; the ceiling's immutability
after first funding is a recorded design fact, not an open defect.
The constraint is stated prominently here and in the ledger so no
future reader mistakes the D for a code fix.

### 1.5 C12-02 — settled-spend drift (Sergeant 3)

**Fix — recalibration at the drift source, NOT a threshold raise.**
`OE1_POST_OP_TAIL_GAS` 16,800 → **17,944** (+1,144) in both copies
(`contracts/GasPassPaymaster.sol:744`,
`contracts/GasPassPaymasterLib.sol:318`, with recalibration
comments). Reconstruction is linear in that constant with slope 0.9
(+1 tail gas = +1 recorded, −0.1 via the 10% penalty term). Residual
+1 gas/op is deliberately the safe side of zero. `H_halt` stays 0.06
ether — raising it above ~0.0603 would exceed the proven gross
masking bound and weaken the halt; a fixed threshold can never fix
unbounded linear drift anyway.

**Measured.** Steady-state error +1,030 → **+1 gas/op** (first-op
1,693 gas, one-time nonce-0 effect); cumulative `SHORT_obs` 1,742 gas
after 50 ops; ops-to-halt ~60M @ 1 gwei / ~6M @ 10 / ~600k @ 100 (was
~58k / ~5.8k / ~580). Existing drift tests now read 1,693 / 1 / 1 /
1 / 1 (was 2,722 / 1,030 × 4); 300k-call op 1,693; stream op 2,002.

**Tests.** `tests/regression/Phase8513Sergeant3.t.sol`, 3/3 pass:
(1) 50-op long-run drift; (2) halt still trips on genuine shortfall
(10 drift ops execute, then a 3-op bundle at 50 gwei aborts with
`UnaccountedShortfall`; deposit/target/ledger unchanged); (3)
telescoping lemma (`SHORT_obs == Σ(true−recorded) − D_dep` exact in
wei; `fundingSnapshot == 0` on the legacy path).
**Fail-on-old demonstrated** (disposable copy
`~/workspace/tmp-8513-mut/`, constants reverted, repo untouched):
50-op test FAILS at op 10 (cumulative 11,992 > 11,000 gas); halt +
lemma tests PASS on old code, as designed.

### 1.6 D-3 re-derivation + record corrections (Sergeant 3)

**Choice: option (ii) — DELETE the spec-form identity, re-derive
from the code form.** Option (i) (make gates read `fundingSnapshot`)
rejected for three proven reasons: (1) `D0_p` cannot be made live
without redefining it — the snapshot is written only by `fundPolicy`
to the *live* deposit (including unattributed direct deposits), never
set by the legacy `depositToEntryPoint` path, never updated by
`rebaselineDeposit`; (2) any gate read would cost validation gas on a
0.89% floor; (3) it would change the brick condition. Option (ii)
changes zero code. Derivation doc:
`docs/D3_REDERIVATION_8_5_13.md` (476 lines; all `file:line`
citations re-verified at write time — note the lib's lines shifted
twice during the phase from concurrent edits, so function names +
quoted code are the stable identifiers).

**Key result.** With code-form `E_p = fundedTotal +
ledgerAdjustment − settledSpent − withdrawnTotal` and `SHORT_obs =
E_p − D − prefund_current` (validation) / `E_p − D` (at rest), the
telescoping lemma `SHORT_obs = X_rev + E − D_dep` per epoch (pinned
by execution) yields: **D-1 (code form):** two-sided float bound
`−δ ≤ SHORT_obs ≤ H_halt`; the 8.5.6 §3 restatement collapses to
`D_dep + δ ≥ E`; the loose `F ≥ 0` form is REFUTED as a code
property. **GATE-HOT (code form):** `min(allowLedger, allowLive)`
with `allowLedger = max(E_p − R − H, 0)`, `allowLive = max(D − R −
H, 0)`; direct deposits can never fund an op through it (spending
half) nor be drained by it (withdrawal half). **No bypass exists**
(checked all 15 transitions). **D-13 (code form):** same-bundle bound
`X_rev ≤ H_halt + maxSpendPerTx`, plus per-epoch T1, under
precondition P-FLOAT-1 (`maxSpendPerTx ≠ 0`; check 8 skips zero-cap).
Masking bound carried from U-7 §7.3 test 9, not re-proven — hence
N-CFG-3 moves to CONDITIONAL, not PROVEN. **Caveat:** the masking-bound
interleave was not re-measured on shipped code; that blocks N-CFG-3 /
D-3r promotion to P.

**Record corrections (dated amendments, original text preserved).**
- `docs/F_S1_1_ACCEPTANCE.md` **§8 (new):** the §1 claim "settled
  spend never moves `SHORT_obs`" is FALSE — measured +1,030 gas/op
  steady state pre-fix (+2,722 first op); after recalibration +1
  gas/op. Corrected drift budget stated. F-S1-1 acceptance itself
  unchanged.
- `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` **D-3 correction (C12-06):**
  spec-form identity DELETED as an executable definition; `D0_p`
  recorded dead/stale; code-form `E_p` adopted; re-derivation
  delivered. **D-6 correction (C12-01):** ceiling effectively
  IMMUTABLE after first funding; re-setting possible ONLY for
  never-funded units; deploy procedure must treat the initial value
  as irreversible. Originally written CONDITIONAL; now CONFIRMED by
  Sergeant 2's landed work.

## 2. Coordinator independent verification

The coordinator re-ran and re-checked everything on the merged tree
(HEAD `25534e1` + all three sergeants' changes):

- **Full Foundry suite: 794 passed / 0 failed / 2 skipped (796
  total, 52 suites), 128.89s.** Count reconciles exactly: baseline
  771 + 25 new tests (S1 8 + S2 14 + S3 3) = 796; the 2 skips are the
  baseline skips. Sergeant 1's reported 804/806 (55 suites) included
  scratch probe files that were deleted before the merge; the
  clean-tree count is 796.
- **SDK vitest: 142 passed / 142 (11 files).** No SDK files touched.
- **Sizes (`forge build --sizes`):** paymaster **24,557 B (19 B
  margin)**; lib 20,563 B; registry 19,976 B; defender 10,893 B —
  all match the sergeants' measurements.
- **Ledger recount:** `scripts/recount_ledger.py` (durable, in-repo)
  reproduces every headline exactly, stage by stage (8.5.9 → 8.5.10
  → 8.5.11 → 8.5.12 → 8.5.13 S3-scope); exit 0. Merged headline
  verified by independent section-sum cross-check (§4.5 of the ledger
  update).
- **Diff review:** 11 modified files + 8 new files; hunks are
  disjoint across sergeants (paymaster: S3 tail constant + S2 setter
  checks/helper/comment; lib: S1 stipends + S3 tail constant + S2
  CH-10 error/gate; scripts: S2 VerifyWiring/deploy; docs: S2
  runbook + S3 corrections). No `PHASE_8_5_12_*.md`, `GATE_D_*`, or
  `PHASE_8_5_*.md` audit-evidence file was modified. No contract,
  SDK, or script file was modified outside the three scopes.
- **The S2 Run-2 regression is fully resolved:** the 11 stipend
  failures + 3 low10/checkpoint failures found during the phase were
  fixed by Sergeant 1's v2 stipends (gross sizing, §1.1) and the
  merged suite is green. The coordinator sent S1 the trace evidence
  and S1 re-sized before finishing.

## 3. Coordinator decisions

- **J-13-05 — C12-01/03/04/05 → D.** Each is judged closed on its
  own evidence: C12-03 (stipends bind; floor holds vs the realistic
  single-pointer threat; residuals recorded in §1.1); C12-04
  (setter code checks close the codeless-pointer hole on every path
  including singleton; the unattested singleton *attestation* step is
  a residual, not the hole); C12-05 (binding a zero-cap policy now
  reverts; the update-while-unfunded sliver is a distinct,
  owner-misconfiguration-gated residual recorded in §1.3); C12-01
  (task's second branch satisfied with test proof + exact procedure,
  §1.4). All four carry their residuals in the ledger rows so a
  future auditor can re-open them.
- **J-13-06 — postOp floor stays 650k; Sergeant 1's 700k proposal
  NOT adopted in this phase.** Reasons: (1) the floor binds vs the
  realistic threat at 650k (877 gas headroom, deterministic
  first-write maximums); (2) the 700k figure has design precedent
  (8.5.2 D-C10, for the never-implemented A-P escrow design) but the
  shipped code + SDK pin 650k (`POST_OP_GAS_FLOOR = 650_000`,
  `PAYMASTER_POST_OP_GAS_FLOOR = 650_000n`); raising it changes gas
  economics (bundlers must supply more postOp gas) and ripples into
  SDK config, GAS_REPORT, and the WORST/H_MIN_FLOAT derivations;
  (3) the all-pointers aggregate is unreachable in practice (stream
  fail-closed reverts first). The 700k question — with the
  windowSeconds gap as its concrete driver — is left as an explicit
  decision for the user / next re-audit (§5).
- **J-13-07 — confirm Sergeant 3's J-13-01…J-13-04.** C12-02 P→D
  (fixed at source + guarded; a "stays P, smaller flag" reading
  would leave the ledger claiming a proven self-trip mechanism that
  no longer exists); C12-06 P→D (both halves closed; `D0_p` being
  dead is the recorded design fact, not a defect awaiting a fix);
  N-CFG-3 NP→C (not P — masking bound carried, P-FLOAT-1 depends on
  C12-05); `H_halt` NOT raised.

## 4. What was NOT fixed / remaining risks

- **R-23 pause-drain (Critical, OPEN).** No on-chain fix was
  attempted in this phase — none has been proven safe through nine
  phases. Bounded residual, for the user's explicit acceptance:
  victim 398,726 / bundle 538,531 / net −139,805 gwei at equal fees;
  profitable above ~35% fee asymmetry; bounded by `H_halt` + one max
  charge. **User decision — do not decide here.**
- **F-S1-1 explicit (a) vs (b) choice (user decision).** Still rests
  on the DEFAULT under "Sob pass kor", not an explicit owner choice.
  Acceptance unchanged by this phase; brick remains possible by
  construction; detector + redeploy runbook stand. **Do not decide
  here.**
- **PostOp floor 700k decision (user / re-audit decision).** Needed
  to cover the windowSeconds>0 gap and the all-pointers aggregate
  with margin; changes gas economics. See §3, J-13-06.
- **Critically thin margins (all flagged, none fixed).** Paymaster
  EIP-170 margin **19 B** — any further paymaster addition re-opens
  F-858-1. Validate headroom 0.89% (M2; Method A breach resolved as
  measurement artifact, §1.1). PostOp single-defender headroom 877
  gas; defender stipend margins ~1,000–1,200.
- **`windowSeconds > 0` gap.** First op of a new window epoch fails
  best-effort (`SpendRecordFailed`; funding ledger correct;
  self-correcting next op). No current policy uses it
  (`defaultPolicy` windowSeconds: 0).
- **63/64 haircut in production** (ruled out in the harness; could
  bind for late calls under a real EntryPoint) and the
  **`spendFromStream` refund tension** (succeeded at v1 43,000 though
  computed gross is 45,608; sized at 48,000 for safety) — both flagged
  for the re-audit.
- **CH-10 update-while-unfunded sliver** (§1.3) and **CH-43 singleton
  attestation gap** (§1.2) — recorded residuals.
- **B2-9r NOT PROVEN.** Enumeration completeness is not proven by a
  fix phase; a future closer must re-enumerate. D-3r stays C
  (masking-bound interleave not re-measured on shipped code). D-3
  stays R as stated (restatement lives in D-3r).
- **Deployment-time items still open:** D-5 timelock NOT instantiated;
  D-6 `FEE_CEILING` value UNSET; D-4 live PHRS cost per policy
  UNMEASURED. External blockers unchanged: competition link,
  testnet-only deployer wallet, PHRS funding (~0.0165 PHRS),
  alternate Atlantic RPC / Debug-API key, git remote URL.
- **Calibration guard:** the 50-op drift test must be re-run after
  any future postOp-path change (it catches steady-state drift
  shifts).

## 5. User decisions still needed (flagged, not decided)

1. **F-S1-1 explicit (a) vs (b)** — fail-closed acceptance is a
   default, not an explicit owner choice. Override to (b) needs fresh
   review + regression tests + closer re-run.
2. **R-23 pause-drain acceptance** — bounded residual above; accept
   it explicitly or order a fix attempt.
3. **PostOp floor 650k vs 700k** — 700k covers the windowSeconds gap
   and the all-pointers aggregate with margin; costs more gas per op.
4. **Deployment inputs** — competition link, testnet deployer wallet,
   PHRS funding, Debug-API key, git remote URL — plus explicit
   approval + screenshot review before any submission.

## 6. Files changed

| File | Change |
|---|---|
| `contracts/GasPassPaymaster.sol` | S2: 4 setter code-check call sites + `_requireHasCode` helper + C12-01 comment; S3: `OE1_POST_OP_TAIL_GAS` 16,800 → 17,944 + comment |
| `contracts/GasPassPaymasterLib.sol` | S1: 13 stipend constants + 13 `{gas:}` annotations; S2: `ZeroMaxSpendPerTx` error + FG-1 binding gate; S3: tail constant + note |
| `scripts/DeployPerPolicyUnit.s.sol` | S2: `VerifyWiringLib.verify` after step-5 and step-8 |
| `scripts/VerifyWiring.s.sol` | S2: checks extracted into `VerifyWiringLib` |
| `scripts/recount_ledger.py` | NEW (S3): durable ledger recount script |
| `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` | S2: Step 2c (wiring attestation) + Step 2d (fee-ceiling irreversibility) |
| `docs/F_S1_1_ACCEPTANCE.md` | S3: appended §8 correction (drift premise + budget); original §1 preserved |
| `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` | S3: appended D-3 (C12-06) + D-6 (C12-01) corrections; original text preserved |
| `docs/D3_REDERIVATION_8_5_13.md` | NEW (S3): D-1 / GATE-HOT / D-13 re-derivation from code-form `E_p` |
| `tests/regression/Phase8513Sergeant1CH48.t.sol` | NEW (S1): 8 tests |
| `tests/regression/Phase8513Sergeant2.t.sol` | NEW (S2): 14 tests |
| `tests/regression/Phase8513Sergeant3.t.sol` | NEW (S3): 3 tests |
| `tests/regression/MandatoryReservation.t.sol`, `tests/regression/Phase85Sergeant3.t.sol`, `tests/regression/Remediation.t.sol`, `tests/unit/GasPassPaymaster.t.sol` | S2 §5.2 repairs (stdstore slot-write bypass, assertions unchanged) |
| `PHASE_8_5_13_FIX_REPORT.md` (this file), `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md`, `PHASE_8_5_13_TEST_RESULTS.md` | Phase deliverables |
| `PHASE_8_5_13_SERGEANT1_CH48_REPORT.md`, `PHASE_8_5_13_S2_REPORT.md`, `PHASE_8_5_13_S3_REPORT.md` | Sergeant reports (S3's is the coordinator's transcription of its delivered report) |

**Next step: closer 13** — a fresh independent re-audit of this tree.
It must re-enumerate (B2-9r), re-measure sizes/gas, verify the
stipend coverage (incl. windowSeconds shapes and late-call 63/64),
and rule on the 700k floor. Do NOT begin it in this phase. Do NOT
deploy or submit without it passing plus the user's explicit approval
and the missing deployment inputs.
