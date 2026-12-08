# D-3 Re-derivation from the single code-form `E_p` — Phase 8.5.13

**Phase:** 8.5.13, Sergeant 3 (D-3 re-derivation + records + C12-02 + proof ledger)
**Date:** 2026-12-08 · **Repo:** `~/workspace/pharos-gaspass/`, HEAD `25534e1` (Phase 8.5.12)
**Scope:** local only. No deployment, no live transaction, no Mainnet, no PHRS,
no private keys, no paid services, $0 spent.
**Status:** the re-derivation is DELIVERED here. Ledger row N-CFG-3 moves
NOT PROVEN → CONDITIONAL on the preconditions in §9 (it does NOT move to
PROVEN — see §7). Ledger row D-3r stays CONDITIONAL; D-3 stays REFUTED as
stated. Nothing here authorises deployment or submission; the project
verdict stays FAIL until a future closer passes.

**Line citations.** Every `file:line` citation in this doc was re-verified
against the tree at the time of writing (2026-12-08, Phase 8.5.13).
Sergeants 1–2 were editing the same contracts concurrently, and their
insertions shifted the lib's line numbers twice during this phase alone
(the lib's `OE1_POST_OP_TAIL_GAS` constant moved `:263 → :266 → :318`
within hours, with no value change). Function names and quoted code are
the stable identifiers; the coordinator MUST re-verify line numbers at
merge. The paymaster's cited lines were stable across the phase.

## 0. Choice: option (ii) — delete the spec-form identity, re-derive from code

The task offered two options. **Option (ii) is chosen: DELETE the spec-form
identity `E_p ≡ D0_p + N_p − X_p` from the design records and re-derive D-1,
GATE-HOT, and the D-13 bound purely from the code-form `E_p`.** Option (i)
(make the gates read `fundingSnapshot`) is REJECTED, for these reasons:

1. **`D0_p` cannot be made live without changing what `E_p` means.** The
   snapshot is written only by `fundPolicy`
   (`contracts/GasPassPaymaster.sol:1732`, `fundingSnapshot[policyId] =
   depositAfter`), where `depositAfter` is the LIVE deposit — it includes
   any unattributed direct deposit present at funding time. The legacy
   funding path `depositToEntryPoint` never sets it (the whole test suite
   funds 10 ether this way and runs with `D0_p = 0` while `E_p` is
   correct — pinned by `test_d3_telescopingLemma_codeFormEp`), and
   `rebaselineDeposit` never updates it (contradicting 8.5.6 §3, which
   says `D0_p` is "updated only by a gated rebaseline-as-funding-event").
   Making gates read it would require redefining it on every writer
   (legacy path + rebaseline + fundPolicy), i.e. inventing a new
   variable, not reviving the specified one.
2. **It would cost validation gas on a critically thin floor.** Any gate
   read of `fundingSnapshot` lands in `validatePaymasterUserOp`, whose
   worst case is 297,329 gas vs the 300,000 floor (0.89% headroom, and
   Method A already reads 300,710 — a breach). An extra SLOAD + branch
   risks the floor for zero proof gain.
3. **It would change the brick condition.** The two-sided check
   (`-δ ≤ SHORT_obs ≤ H_halt`) is defined over `E_p` and live `D`. A
   snapshot-reading gate would compare against a stale value and could
   mask a real direct deposit (the snapshot includes unattributed funds
   at funding time) — i.e. option (i) risks weakening the F-S1-1
   detection it would have to preserve.
4. **Option (ii) changes zero code.** The gates already read exactly the
   code-form `E_p`; the derivation below is over what the gates actually
   read, so it is checkable against the shipped code line by line, with
   no new trust assumption.

**Naming disambiguation (read this first).** "D-1" is overloaded in this
project. In this document D-1 means the FLOAT INVARIANT (8.5.4
ACCOUNTING_MODEL §1, exact form; 8.5.6 ARCHITECTURE §3 restatement) — NOT
the owner-decision D-1 (8.5.6 §10, "O-E1, closer (b)", ledger row D-1,
CONDITIONAL, unchanged by this phase). GATE-HOT means the withdrawal gate
(8.5.4 §4 / 8.5.6 §3 restatement). D-13 means the same-bundle bound
(8.5.6 FLOAT_PROOF §5.6/§7.2; ledger row D-13, PROVEN at unit level).
"Epoch" below always means **since the last `rebaselineDeposit`** (or
since deployment if none has run) — the code-form epoch, defined in §1.

## 1. Definitions — code form only

The single code-form identity (PROVEN by Closer 12 S2 across all 15
transitions; see §2):

```
E_p  := fundedTotal + ledgerAdjustment − settledSpent − withdrawnTotal
```

| Symbol | Code definition | File:line |
|---|---|---|
| `E_p` | `expectedDeposit()`: `int256(fundedTotal) + ledgerAdjustment − int256(settledSpent) − int256(withdrawnTotal)`; pure form `GasPassPaymasterLib.expectedDepositValue`; third inline copy in check 10c | `GasPassPaymaster.sol:1941-1943`; `GasPassPaymasterLib.sol:605-611`; check 10c `:1193-1194` |
| `D` | Live EntryPoint deposit, `entryPoint.balanceOf(address(this))` | `GasPassPaymaster.sol:1949-1957` (`shortObserved`) |
| `SHORT_obs` | `E_p − D − prefund_current` at validation; `E_p − D` at rest (prefund 0). Negative = unattributed surplus; positive = unaccounted outflow | `GasPassPaymaster.sol:2123-2125`, `:2136-2144` |
| `δ` | `FUNDING_DELTA = 0.001 ether` | `GasPassPaymaster.sol:608`; lib `:209` |
| `H_halt` | `FUNDING_HALT_BOUND = 0.06 ether` | `GasPassPaymaster.sol:619`; lib `:211` |
| `H` | `FUNDING_FLOAT_TARGET = 0.0406286 ether` | `GasPassPaymaster.sol:627`; lib `:213` |
| `R` | `reservedTotalForBoundPolicy()` — committed reservations for the bound policy (0 for non-mandatory policies) | `GasPassPaymaster.sol:1975-2003` |
| `X_rev` | Cumulative TRUE charge of reverted postOps since last rebaseline. NOT stored anywhere (a reverted frame rolls its writes back); derived from balance differences. See §3. | — (derived) |
| `E` | Cumulative NET reconstruction error since last rebaseline: Σ over settled ops of (true charge − recorded charge), in wei. After the 8.5.13 recalibration (C12-02): +1 gas/op steady state, ~1,693 gas one-time first-op/nonce-0 effect. | `GasPassPaymasterLib.sol:1703-1729` (`_reconstructSettledCharge`) |
| `D_dep` | Cumulative direct deposits (`EntryPoint.depositTo`, permissionless) since last rebaseline. Never touches `E_p`. | — (derived; cf. `GasPassPaymaster.sol:431-437` header) |
| `P_{i−1}` | Outstanding prefunds of already-validated ops in the current bundle (each = that op's `maxCost`, debited by the EntryPoint before its validation). | Canonical EntryPoint v0.7.0 `_validatePaymasterPrepayment` (see S1 §1) |
| Epoch | Since the last `rebaselineDeposit()` (which sets `E_p := D_live`, hence `SHORT_obs := 0`), or since deployment. Rebaseline folds the gap into `ledgerAdjustment`; it does NOT reset `fundedTotal` / `settledSpent` / `withdrawnTotal` (cumulative since deployment). | `GasPassPaymaster.sol:2083-2111` |

**What is DELETED.** The spec-form identity `E_p ≡ D0_p + N_p − X_p`
(8.5.6 ARCHITECTURE §3; adopted in `docs/PHASE_8_5_11_D3_D6_ADOPTION.md`
D-3) is DELETED as an executable definition. It holds only by
definitional fiat: the `DepositRecorded` comment
(`GasPassPaymaster.sol:975-986`) defines the spec's since-reset `N_p` as
`netFunded − D0_p + ledgerAdjustment` (where `netFunded =
fundedTotal − withdrawnTotal`), which folds `ledgerAdjustment` and `D0_p`
into `N_p` by construction. The equivalence is therefore tautological,
not a checkable property of the code (Closer 12 F-12-02 / C12-06).
`D0_p` (`fundingSnapshot`) is recorded as DEAD/STALE: written only by
`fundPolicy` (`:1732`), read by NO gate (only the deploy script's
read-back, tests, and the SDK ABI), never set by the legacy funding path,
never updated by rebaseline. The adoption record is corrected accordingly
(see `docs/PHASE_8_5_11_D3_D6_ADOPTION.md`, "Correction — Phase 8.5.13
(C12-06 / D-3)").

## 2. Transition table — the code-form `E_p` across all 15 transitions

Reproduced from Closer 12 S2 §1 (PROVEN there; the `ΔSHORT_obs` column is
added here because the derivation telescopes over it). `SHORT_obs` is the
at-rest value (`E_p − D`, prefund 0) unless noted.

| # | Transition | Ledger moves | Live `D` moves | `ΔSHORT_obs` | Verdict (S2) |
|---|---|---|---|---|---|
| T1 | Gated funding `fundPolicy` | `fundedTotal += amt`; snapshot = `D_after` | `D += amt` | 0 | PROVEN |
| T2 | Legacy funding `depositToEntryPoint` | `fundedTotal += amt`; snapshot NOT updated | `D += amt` | 0 | PROVEN |
| T3 | Permissionless direct `depositTo` | none | `D += amt` | `−amt` (→ `D_dep`) | PROVEN |
| T4 | `postOp` success | `settledSpent += chargeTrue` (reconstructed) | `D −= actual charge` | `+err` = true − recorded (→ `E`) | PROVEN |
| T5 | `postOp` reverted (frame rolls back) | none | `D −= actual charge` | `+charge` (→ `X_rev`) | PROVEN |
| T6 | Gated withdrawal | `withdrawnTotal += amt` | `D −= amt` | 0 | PROVEN |
| T7 | Reconciliation `rebaselineDeposit` | `ledgerAdjustment += (D_live − E_p)`; only if `SHORT_obs ∈ [−δ, H_halt]` | none | `SHORT_obs := 0` (epoch resets) | PROVEN |
| T8 | Reservation `reserve` / `release` / `markFailed` | none (`R` lives in the reservation contract) | none | 0 (`E_p` independent of `R`) | PROVEN |
| T9 | Stake `addStake` / `unlockStake` / `withdrawStake` | none | none (stake outside `D`) | 0 | PROVEN |
| T10 | Native withdrawal `withdrawNative` | none | none (native `B` is a separate bucket) | 0 | PROVEN |
| T11 | Pause / unpause | none | none | 0 | PROVEN |
| T12 | Policy revoke / `setPolicyAllowed(false)` | none; `boundPolicyId` never cleared | none | 0 | PROVEN |
| T13 | Rebind after registry-read failure | none, but attribution changes (same ledger, new policy) | none | 0 as formula; attribution NOT preserved | CONDITIONAL |
| T14 | `setFeeCeiling` | none | none | 0 | PROVEN |
| T15 | Funding-gate derivation / `checkFundingGate` | none (pure reads) | none | 0 | PROVEN |

Consequence used by every proof below: **between rebaselines,
`SHORT_obs` moves ONLY via T3 (down by the deposit), T4 (up by the
reconstruction error), and T5 (up by the unrecorded charge).** Every other
transition leaves it invariant. T7 resets it to 0 and opens a new epoch.

## 3. Lemma L1-code — the telescoping identity (per epoch)

**Statement.** At any at-rest moment in an epoch (since the last
rebaseline, or since deployment),

```
SHORT_obs = X_rev + E − D_dep
```

where `X_rev`, `E`, `D_dep` are the epoch accumulations in §1.

**Proof.** Telescoping over §2. At the epoch start `SHORT_obs = 0`
(deployment: `E_p = D = 0`; rebaseline: T7 sets `E_p := D_live` by
construction). Each subsequent event changes `SHORT_obs` only as
tabulated: T3 adds `−amt` to `SHORT_obs` and `+amt` to `D_dep`; T4 adds
`+(true − recorded)` to `SHORT_obs` and to `E`; T5 adds `+charge` to
`SHORT_obs` and to `X_rev`; all other transitions add 0 to both sides.
Summation over the epoch gives the identity. ∎

**At validation of op `i` in a bundle**, the EntryPoint has already
debited the prefunds of ops `1..i` (canonical v0.7.0
`_validatePaymasterPrepayment`, verified against the shipped dependency
by Closer 12 S1 §1), so the live `D` the paymaster reads already reflects
them, and the check subtracts the current op's own prefund:

```
SHORT_obs(i) = X_rev + P_{i−1} − D_dep + E
```

where `P_{i−1}` is the outstanding prefunds of the already-validated ops
in this bundle. (This is FLOAT_PROOF L1, re-derived here from the
code-form `E_p` + §2 instead of from the spec-form variables.)

**Test pin.** `tests/regression/Phase8513Sergeant3.t.sol::
test_d3_telescopingLemma_codeFormEp` — fund 10 ether (legacy path),
in-band direct deposit 0.0005 ether, settle 5 ops at 1 gwei, and assert
`SHORT_obs == Σ(true_i − recorded_i) − 0.0005 ether` in exact integer
wei, plus the code-form `E_p` identity at the end state, plus
`fundingSnapshot(policyId) == 0` (the legacy path never sets `D0_p`
while the identity holds — the spec form is not executable). The
`X_rev` leg is pinned by the existing
`test_oe1_revertedPostOp_gapIsExactlyTheCharge`
(`tests/regression/Phase858Sergeant1.t.sol`), which proves `SHORT_obs`
rises by exactly the unrecorded charge on a reverted postOp. The lemma
test is a derivation pin, not a fix regression test: the identity holds
on the old tail constant too (it is accounting, not calibration) — it
passes on both.

## 4. D-1 restated in code form — the two-sided float bound

**The 8.5.6 §3 restatement as written is NOT re-derived.** It reads
"`A_p + X_p + SHORT_p ≥ D0_p + N_p − δ`". Substituting the code-form
meanings (`A_p := D`; `X_p := settledSpent`; `SHORT_p := X_rev`, the
only code-meaningful reading; `D0_p + N_p = fundedTotal −
withdrawnTotal + ledgerAdjustment = E_p + settledSpent` via the
`DepositRecorded` fiat at `:975-986`) gives:

```
D + settledSpent + X_rev ≥ E_p + settledSpent − δ
⟺ D − E_p + X_rev ≥ −δ
⟺ −SHORT_obs + X_rev ≥ −δ          (at rest)
⟺ D_dep − E ≥ −δ                    (by Lemma L1-code)
⟺ D_dep + δ ≥ E
```

i.e. the restated D-1, translated into code terms, says "cumulative
direct deposits plus δ cover the cumulative net reconstruction error".
That is a horizon-dependent inequality about error vs deposits, not the
solvency invariant — it holds today only because `E` is small (≈1,742
gas after 50 ops post-recalibration) and fails over a long enough horizon
whenever `E` outgrows `D_dep + δ` (pre-fix: after ~1M ops at 1 gwei with
no deposits). It is therefore NOT re-derived as stated; it is REPLACED
by the code-form D-1 below.

**D-1, code form (PROVEN).** At every validation that passes, and at
every at-rest moment after a passing validation:

```
−δ ≤ SHORT_obs ≤ H_halt
```

i.e. `D − H_halt ≤ E_p ≤ D + δ` at rest (modulo the in-flight prefund
at validation). In words: the mediated ledger never exceeds the live
deposit by more than δ of unattributed inflow, and never falls short of
it by more than `H_halt` of unaccounted outflow, at any point where a
sponsored op is admitted.

**Proof.** (a) Enforcement: `_checkFundingLedger`
(`GasPassPaymaster.sol:2136-2144`, called from `validatePaymasterUserOp`
at `:2358` as check 2b) reverts `UnaccountedSurplus` iff
`SHORT_obs < −δ` and `UnaccountedShortfall` iff `SHORT_obs >
H_halt`; the pure form `checkFundingLedgerValue`
(`GasPassPaymasterLib.sol:620-627`) is identical and gates rebaseline
(`GasPassPaymaster.sol:2100-2110`). No sponsored op is admitted while
the bound is violated. (b) Between validations, `SHORT_obs` moves only
via T3/T4/T5 (§2), and the next validation re-checks before any further
sponsored op executes — so a violation can exist at rest only until the
next validation, which halts. (c) Rebaseline re-anchors `SHORT_obs :=
0` inside the band. ∎

**What this does to the loose form.** The loose D-1 "`F_p = D_p − E_p ≥
0` at all times" (8.5.4 §1) is REFUTED as a code property: a single
reverted postOp makes `F = D − E_p = −charge < 0` by construction
(`test_oe1_revertedPostOp_gapIsExactlyTheCharge`). The protection is the
halt, not `F ≥ 0`. The exact form "`F_p = D_p − E_p − SHORT_p ≥ 0`"
(8.5.4 §1) is likewise not executable as written, because `SHORT_p`
(the recorded reverted charge) has no code counterpart — the reverted
charge is never recorded (FLOAT_PROOF §3: the only surviving signal is
the balance difference). Its code-form content is exactly the two-sided
bound above: `F = D − E_p = D_dep − X_rev − E` (Lemma L1-code, at rest),
so `F` is bounded below by `−H_halt` and above by `+δ` at every admitted
point — that IS the code-form D-1. The ledger row D-1 (owner-decision closer
(b)) is untouched by this restatement.

**Drift note (C12-02).** The upper side is reachable by volume alone
whenever `E` grows linearly: pre-fix `E` grew +1,030 gas/op, so a busy
unit self-tripped `SHORT_obs > H_halt` after ~58k ops @ 1 gwei. The
8.5.13 recalibration (C12-02) recentres the steady-state error at +1
gas/op, so the horizon is ~60M ops @ 1 gwei (see
`PHASE_8_5_13_PROOF_LEDGER_UPDATE.md` §2.2 and the 50-op guard test).
The bound itself is unchanged; the drift that consumed it is removed at
source. `H_halt` is NOT raised (it sits at/below the proven gross
masking bound, §7).

## 5. GATE-HOT restated in code form — the `min` withdrawal gate

**The 8.5.4 §4.6 form as written is NOT re-derived.** It is stated in
terms of `F_p = D_p − E_p − SHORT_p` with `SHORT_p` unstored (§4), so
gates (0) "`F_p − R_p ≥ H_p`" and (1) "`amount ≤ F_p − R_p − H_p`" have
no code counterpart. Gate (2) is the shipped gate. Restated:

**GATE-HOT, code form (PROVEN).** `withdrawFromEntryPoint`
(`GasPassPaymaster.sol:1814-1829`) pays only the custody recipient
(`custodyRecipient()`, `:2040-2042` → lib `:641-649`) and only up to

```
amount ≤ min(allowLedger, allowLive)
allowLedger = max(E_p − R − H, 0)      (ledger leg — mediated funding only)
allowLive   = max(D − R − H, 0)        (live leg — live deposit)
```

i.e. the two legs of `withdrawalAllowance()` (`:2024-2034`, via
`attributableFloat()` `:2012-2017` and the library pure form
`attributableFloatValue`, lib `:633-636`).

**Proof.** Direct from code: the gate takes the `min` and reverts
`WithdrawalExceedsAttributableFloat` above it (`:1818`); each
withdrawal debits `withdrawnTotal` by exactly the amount (`:1820`), so
`SHORT_obs` is invariant under every withdrawal (T6); the recipient has
no `to` parameter (S1 §5 verified). The 8.5.4 gate (2) ("`amount ≤ E_p −
R_p` AND `amount ≤ D_p − R_p − H_p`") is the same conjunction with the
code-form `E_p` and the float target `H` on both legs — PROVEN as
implemented. Gates (0)/(1) in `F_p` terms are REPLACED by the two legs:
the "float-reducing" leg is the live leg, the "escrow-reducing" leg is
the ledger leg. ∎

**Direct-deposit separation (PROVEN).** A direct deposit raises ONLY
`allowLive`; `allowLedger` is a function of the mediated ledger only, so
the `min` — and therefore the withdrawal — never grows by the donation
(S2 consistency table; S1 §5: `amount ≤ E_p − H` always, so the locked
surplus `D_live − E_p` is unreachable through the paymaster). The same
separation holds on the spending side: validation check 10c
(`GasPassPaymasterLib.sol:1179-1201`) recomputes the same code-form
`E_p` inline and caps the op's worst-case cost at `E_p − R − H`, so a
direct deposit can never fund an op either.

**No bypass exists (PROVEN).** 8.5.4 §4.5 names a drain procedure
(`drainToSponsor`) as "the ONLY bypass of GATE-HOT". No such bypass
exists in code: the recovery drain in the F-S1-1 runbook IS the gated
`withdrawFromEntryPoint` (same `min`, same recipient, same
`SHORT_obs`-invariance — S1 §5). Any future bypass would be a new
privileged path and requires a fresh security review; it must NOT be
added as a quick patch (cf. `docs/F_S1_1_ACCEPTANCE.md` §4 on option
(b)).

## 6. D-13 restated in code form — the same-bundle bound

**Lemma L2-code (check enforcement).** The last validation that passes
in a bundle has `SHORT_obs ≤ H_halt` (upper side) and `≥ −δ` (lower
side) — check 2b, §4(a). Hence at that point, by §3,

```
X_rev + P_{N−1} − D_dep + E ≤ H_halt
```

**Lemma L3-code (execution tail).** After the last passing validation,
at most one further op's charge can land without a new validation, and
it is ≤ `maxSpendPerTx`: the op's prefund (`maxCost`) was bounded by
check 8 (`GasPassPaymasterLib.sol:1111-1112`: `worstCaseCost >
maxSpendPerTx` reverts `MaxSpendPerTxExceeded`), and the EntryPoint
charges at most the prefund. **Precondition P-FLOAT-1:
`maxSpendPerTx ≠ 0`.** Check 8 is SKIPPED when `maxSpendPerTx == 0`
(lib `:1111-1112`), and the funding gate is the only place that rejects
zero-cap (lib `:1575-1576`); a pre-funded unit can therefore bind a
zero-cap policy ungated (Closer 12 C12-05 / CH-10, Sergeant 2's scope
in 8.5.13 — fix claimed in `PHASE_8_5_13_S2_REPORT.md`, pending
coordinator verification; see §9 P13-01). With `maxSpendPerTx == 0` the tail is bounded only by
prefund / deposit / float, and the bound below does NOT hold as stated.

**D-13, code form (PROVEN at unit level, under P-FLOAT-1).** The
cumulative unaccounted outflow charged within one bundle without an
intervening passing validation satisfies

```
X_rev(bundle) ≤ H_halt + maxSpendPerTx
```

and per epoch (Theorem T1, the corrected D-3 — FLOAT_PROOF §5.6,
restated with the code-form epoch and Lemma L1-code):

```
X_rev ≤ H_halt + maxSpendPerTx + D_dep + E_mask
```

where `D_dep` = direct deposits since last reset (= `maskedAtMost_p`)
and `E_mask` = cumulative net masking-direction reconstruction error
(≤ `μ·C_p`; see §7). The `D_dep` term is the S1-N3 correction — the
original D-3 omitted it and is REFUTED as stated (ledger row D-3, R,
unchanged).

**Proof.** By L1-code + L2-code: at the last passing validation `X_rev
+ P_{N−1} − D_dep + E ≤ H_halt`; the execution tail adds at most one
prefund ≤ `maxSpendPerTx` (L3-code); rearranging gives T1. The
same-bundle form follows by restricting the epoch to one bundle
(`P_{N−1}` is the outstanding prefunds inside it). ∎

**Test evidence.** `test_oe1_sameBundlePrefundCounting_abortsAtThirdOp`
(3 ops at 50 gwei, prefund 0.0585 ether each: op 3's validation sees
`SHORT_obs = 0.117 > 0.06` and the bundle aborts with
`UnaccountedShortfall`) + the two-ops-succeed control
(`tests/regression/Phase858Sergeant1.t.sol`) + the new
`test_c1202_haltStillTripsOnGenuineShortfall`
(`tests/regression/Phase8513Sergeant3.t.sol`), which repeats the same
mechanism after 10 settled ops (expected shortfall `S0 + 2 prefunds`,
with `S0` the drift residue read live). Ledger row D-13 stays PROVEN
(unit level); no move.

## 7. The masking bound — CARRIED, not re-proven (promotion blocker)

With the two-sided check, FLOAT_PROOF §6 / 8.5.5 U-7 §7.3 (test 9)
states the PROVEN masking bound: **gross masked drain ≤ 0.0603 ether,
net unaccounted drain ≤ H ≈ 0.04063 ether** (R1: c = 0.00122, d = δ =
0.0004063, H_halt = 0.03941 → V ≤ 0.0590886 + 0.00122; interleave bound
measured 0.0591 ether). This bound is CARRIED into the code-form
derivation, NOT re-proven here: test 9 ran on the R1 fixture under the
§7 treatment, not on the shipped per-policy-unit code. The shipped code
implements the §7 treatment (two-sided check + `min` withdrawal gate +
B-1:1 topology — §4, §5, and D-4/CH-37), so the carry-over is justified
as a treatment-level result, but a re-run of the interleave measurement
against the shipped code is NOT in this phase's scope and is recorded as
the promotion blocker for D-3r: **D-3r stays CONDITIONAL until the
masking-bound interleave is re-measured on the shipped code.** Likewise
`μ` in `E_mask ≤ μ·C_p` (FLOAT_PROOF §5.2) is ESTIMATED (≈0.020
worst-case / ≈0.001 refined), not measured on this tree.

## 8. What is DELETED from the records (summary)

| Deleted / replaced | Where it lived | Replacement in this phase |
|---|---|---|
| Spec-form identity `E_p ≡ D0_p + N_p − X_p` as an executable definition | 8.5.6 ARCH §3; adoption doc D-3 | Code-form `E_p` (§1); adoption-doc correction (C12-06 / D-3) |
| `D0_p` as "deposit at funding, updated by rebaseline" | 8.5.6 ARCH §3 | Recorded DEAD/STALE (§1); `fundingSnapshot` kept as a deploy-script read-back only, never a gate input |
| D-1 restatement `A_p + X_p + SHORT_p ≥ D0_p + N_p − δ` as stated | 8.5.6 ARCH §3 | Code-form two-sided bound (§4); shown to collapse to `D_dep + δ ≥ E` |
| GATE-HOT (0)/(1) in `F_p` / `SHORT_p` terms; drain-procedure bypass | 8.5.4 §4, §4.5 | Two legs of the `min` gate (§5); NO bypass exists |
| Loose D-1 `F_p = D_p − E_p ≥ 0` at all times | 8.5.4 §1 | REFUTED as a code property (§4); the halt is the protection |
| "Resettable fee ceiling / re-set after a base-fee breach is an owner action" | Adoption doc D-6 | Corrected in the adoption doc (C12-01; see §10) — the ceiling is effectively immutable after first funding |
| "Settled spend never moves `SHORT_obs`" | `docs/F_S1_1_ACCEPTANCE.md` §1 | Corrected in the acceptance doc (C12-02; see §10) — settled spend moves it by the reconstruction error per op |

Deletions are recorded as dated corrections appended to the living
records, never as silent rewrites (see §10). Audit-evidence files
(`PHASE_8_5_12_*.md`, `GATE_D_*`, `PHASE_8_5_*.md`) are NOT modified.

## 9. Preconditions and residuals (numbered for the ledger)

| # | Precondition / residual | Status |
|---|---|---|
| P13-01 | **P-FLOAT-1: `maxSpendPerTx ≠ 0`.** D-13/T1 as stated need a non-zero per-op cap (check 8 skips zero-cap). C12-05 (zero-cap bindable on a pre-funded unit) was OPEN at write time — Sergeant 2's scope in 8.5.13, NOT fixed here. **Update (2026-12-08, `PHASE_8_5_13_S2_REPORT.md` §0/§4): Sergeant 2 claims CH-10/C12-05 FIXED (FG-1 re-gated at binding, `ZeroMaxSpendPerTx` in `Lib.setPolicyAllowed`); not independently verified by this sergeant — the coordinator confirms it before treating P13-01 as satisfied.** | OPEN (other sergeant; fix claimed, pending verification) |
| P13-02 | **B-1:1 topology.** The derivation assumes one paymaster + one deposit per policy (FLOAT_PROOF §4.6, P-FLOAT-4). Enforcement is registry + allowlist (D-4, C; CH-37 CLOSED by code at `createPolicy`), conditional on the registry pointer not being re-pointed (F-12-04 / C12-04, Sergeant 2's scope — fix claimed in `PHASE_8_5_13_S2_REPORT.md`, but 4 adapted tests still fail, see the ledger update §5). | CONDITIONAL |
| P13-03 | **Masking bound carried, not re-proven** (gross ≤ 0.0603, net ≤ H; U-7 §7.3 test 9, R1 fixture). Re-measurement on the shipped code is the D-3r promotion blocker. | CONDITIONAL (§7) |
| P13-04 | **Reconstruction coefficients conditional** (ledger row D-10, P). The formula is PROVEN; the calibration constants are binary-specific. 8.5.13 recentres the steady-state error at +1 gas/op on THIS tree; any postOp-path change (e.g. Sergeant 1's CH-48 stipends) must re-run the drift tests — the 50-op test is the guard that catches a shift. | CONDITIONAL (guarded) |
| P13-05 | **Shape-dependent residual drift.** The +1 gas/op steady state is measured for base-shape ops; the 300k-call op error is 1,693 gas (first-op/nonce-0, one-time per account) and the stream op 2,002 gas (same + ~300 gas shape tail). Untested op shapes carry the same 11,000-gas per-op budget as their bound; no shape is proven to drift linearly. | BOUNDED, not eliminated |
| P13-06 | **T13 (first-write premium) / nonce-0 effect.** The first op of an account mis-estimates `preOpGas` by +17,100 gas (S856-NEW-1), i.e. a ~1,710-gas penalty error — one-time per account, absorbed in the budget, NOT cumulative drift. | ACKNOWLEDGED |
| P13-07 | **Attribution on rebind (T13).** The formula is preserved across a registry re-point + re-allowlist, but attribution is not — owner-only deliberate recovery path (S2 F-12-04). The derivation is per-ledger, not per-policy, across a rebind. | CONDITIONAL |

## 10. Record corrections made in this phase (see also the ledger update)

- **D-3 / C12-06:** dated "Correction — Phase 8.5.13 (C12-06 / D-3)"
  appended to `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` (D-3 section):
  spec-form identity deleted; code-form definition adopted; `D0_p`
  recorded dead/stale; re-derivation delivered here (this file).
- **D-6 / C12-01:** dated "Correction — Phase 8.5.13 (C12-01)"
  appended to the adoption doc (D-6 section): the fee ceiling is
  effectively IMMUTABLE after first funding (frozen by
  `_requirePointersNotFrozen` once bound+funded; the deposit can never
  reach 0, floored at `E_p − R − H`); re-setting after a base-fee breach
  is possible ONLY for units never funded; the deploy procedure must
  treat the initial value as irreversible. CONFIRMED by Sergeant 2's
  landed work (`PHASE_8_5_13_S2_REPORT.md` §0/§3: C12-01 "DOCUMENTED,
  no code change" — the ceiling is effectively immutable after first
  funding; their only setter change is comment-only, zero bytecode
  impact, so this correction matches the landed behaviour).
- **F-S1-1 / C12-02:** dated "Correction — Phase 8.5.13 (C12-02)" appended
  to `docs/F_S1_1_ACCEPTANCE.md` (§1 premise + §7 monitoring): settled
  spend DOES move `SHORT_obs` (measured +1,030 gas/op steady state
  pre-fix; +1 gas/op after the 8.5.13 recalibration); corrected drift
  budget + ops-to-halt horizon table. The F-S1-1 acceptance itself
  (option (a)) is NOT changed — only the drift premise is corrected.

## 11. Test evidence

| Test | Result |
|---|---|
| `Phase8513Sergeant3Test.test_c1202_longRunDrift_50opsWithinBudget` (new) | PASS — per-op errors 1,693 (first) then 1, 1, 1, …; cumulative SHORT_obs after 50 ops 1,742 gas |
| `Phase8513Sergeant3Test.test_c1202_haltStillTripsOnGenuineShortfall` (new) | PASS — 10 drift ops execute, then 3-op bundle at 50 gwei aborts with `UnaccountedShortfall(S0 + 2 prefunds)` |
| `Phase8513Sergeant3Test.test_d3_telescopingLemma_codeFormEp` (new) | PASS — `SHORT_obs == Σerr − D_dep` exact in wei; code-form `E_p` identity; `fundingSnapshot == 0` |
| Fail-on-old (disposable copy `~/workspace/tmp-8513-mut/`, constants reverted to 16,800, repo untouched) | 50-op test FAILS at op 10 (cumulative 11,992 > 11,000 gas); halt + telescoping tests PASS on old code (as designed) |
| Existing drift tests `Phase858Sergeant1Test.test_oe1_drift_*` (2 tests) | PASS on the fixed tree — errors now 1,693 / 1 / 1 / 1 / 1 (was 2,722 / 1,030 × 4); 300k-call 1,693 (was 2,722); stream 2,002 (was 3,031) |
| Full Foundry suite + sizes | See `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md` §5 (run by this sergeant at the end of the phase) |

## 12. Ledger consequences

- **N-CFG-3: NP → C.** The re-derivation is delivered (this document);
  CONDITIONAL on P13-01…P13-07 (§9), principally the carried masking
  bound (P13-03) and P-FLOAT-1 (P13-01; C12-05 fix claimed by Sergeant 2,
  pending coordinator verification — see §9).
- **D-3r: C — unchanged.** The bound is re-derived from code-form `E_p`
  (T1, §6), but the masking-bound carry-over keeps it CONDITIONAL.
- **D-3: R — unchanged.** The original statement stays REFUTED as
  stated (rule 6); the restatement lives in D-3r.
- **D-1 (ledger row, owner-decision closer (b)): C — unchanged.**
- **D-13: P — unchanged** (unit level; derivation confirmed, §6).
- **D-10: P — unchanged** (formula PROVEN; coefficients CONDITIONAL —
  recalibrated values recorded in the row note).
- **C12-06: P flagged OPEN → D (DISCHARGED).** The finding (dead `D0_p`
  + missing re-derivation) is resolved: the spec form is deleted from
  the records and the re-derivation is delivered here. The discharge
  does NOT claim the masking bound is re-proven — that lives in D-3r
  (stays C).
- **C12-02: P flagged OPEN → D (DISCHARGED).** See the ledger update
  §2.2 (recalibration + 50-op guard + record correction).
