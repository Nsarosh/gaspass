# Phase 8.5.6 — Float Solvency Proof (Sergeant 1: parts A + B)

- **Repo:** `~/workspace/pharos-gaspass/`, base HEAD `7275456` (Phase 8.5.5, DESIGN FAIL).
- **Mode:** DESIGN ONLY. No production-contract or SDK changes. No deployment, no live transactions, no Mainnet, no PHRS, no paid services/APIs. No private keys or seed phrases. Budget $0.
- **Scope:** (A) float/solvency protection under reverted postOp; (B) B-DRAIN v2 as defence-in-depth. Part (C) is in `PHASE_8_5_6_GAS_FRAME.md`.
- **Harness:** disposable, `/tmp/s856-s1/` (rebuilt from `~/workspace/854-reaudit-backup/harness/` after a VM restart wiped `/tmp`; durable backup of my test file + trace script at `~/workspace/856-s1-work/`). All measurements below are against the **pinned contracts** (byte-identical to the 425d262 / e6c549d state). The live working tree's `contracts/` were modified mid-phase by another agent (Phase 8.5.8 work, currently non-compiling at `GasPassPaymaster.sol:1331`); none of my measurements depend on that working tree.
- **Status vocabulary:** PROVEN / CONDITIONAL PASS / NOT PROVEN / REFUTED / SPECIFIED, as in `PHASE_8_5_5_PROOF_LEDGER.md`. A design proposal is NOT proof. A test specification is NOT a test result. A passing unit test is NOT an integration proof.
- **Units:** 1 gwei gas price unless stated; R1 fixture values (H_halt = 0.03941 ether, H_p = 0.0406286 ether, maxSpendPerTx = 0.00122 ether, W′ = 1,310,600 gas, δ = H/100 = 0.0004063 ether).

## 0. Executive verdicts

| Item | Verdict |
|---|---|
| (A) Float rule S856-FLOAT **as a design** (restated ledger + two-sided check + ledger withdrawal gate + gated rebaseline + 1:1 topology) | **CONDITIONAL PASS** — proof complete modulo preconditions P-FLOAT-1…7 (§10), all unshipped |
| (A) Float rule **as a system property of the shipped code** | **NOT PROVEN** — no implementation exists; 0 of 5 U-7 §7 conditions met in code (8.5.5 U7 :283) |
| (B) B-DRAIN v2 **as delivered** (stored SHORT_p, cumulative funding-only N_p, resetCap() clearing SHORT_p) | **REFUTED** — unimplementable as specified (S1-N2, S1-N3; D-3 REFUTED as stated) |
| (B) B-DRAIN v2 **§9b redesign** (stateless validation-time gap check + net N_p + re-baselining resetCap) as defence-in-depth | **CONDITIONAL PASS** — engages in two independent disposable prototypes (8.5.5 OE1 13/13; my F1-protected run); per-epoch ceiling measured; coefficients conditional (D-10) |
| Programme verdict | **DESIGN FAIL — IMPLEMENTATION PROHIBITED** (unchanged: O-E1 NOT PROVEN, U-7 NOT PROVEN, B2-9 REFUTED) |

**The one-sentence result.** The float rule can be made sound, but only as a restatement: drop the incoherent `E_p`, keep a net since-reset ledger `L_p`, observe the gap as a derived quantity `SHORT_obs = L_p − A_p − prefund` at validation, halt on **both** sides of it (upper: drain; lower: direct-deposit surplus), gate withdrawals by the ledger, and rebaseline only as a gated funding event. Under that rule the per-epoch unaccounted loss is bounded by `H_halt + maxSpendPerTx + maskedAtMost + reconstruction error`, and with the two-sided check the PROVEN masking bound applies instead: gross masked drain ≤ ~0.0603 ether, net drain ≤ H ≈ 0.04063 ether at R1. **Do NOT use D-4's 0.00403-ether margin as the float safety margin** — it is ~15× smaller than the proven gross masking bound (8.5.5 LEDGER §5; 8.5.7 PROOF_LEDGER_UPDATE §1.6).

## 1. Accounting ground truth (EntryPoint v0.7.0, canonical)

Source: `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` (canonical v0.7.0, codehash pinned by the 8.5.4 re-audit fixture `tests/fixtures/entrypoint-v07-runtime.hex`).

| Fact | Source | Consequence for the float |
|---|---|---|
| Prefund debited **before** `validatePaymasterUserOp` | `_validatePaymasterPrepayment` L520–556 | Inside validation, live `balanceOf` already reflects the current op's prefund debit — the `−prefund` term in SHORT_obs **exactly cancels** it (S856 finding, §5.3). The check sees the true gap V, not V − prefund. |
| Validation loop precedes execution loop; a failed validation aborts the whole bundle | `handleOps` L174–208 | A halt at validation protects the whole bundle, including ops validated earlier in the same bundle. One-op tail only (see §7.2). |
| Inner revert → `PostOpRevertReason` event, then `_postExecution(postOpReverted, …)` charging `min(actualGasCost, prefund)` | `_executeUserOp` L76–152 | A reverted postOp **still charges the deposit**; the charge is real money out of the sponsor's deposit, recorded nowhere on-chain. |
| `postOp` is tried **exactly once** when `mode != postOpReverted`; on catch, `revert PostOpReverted(reason)`; **no retry** | `_postExecution` L685–752 (L704 guard, L711) | The 8.5.4 design's implied retry is REFUTED (8.5.5 OE1 §5.2). `PostOpReverted` is an **error** (`IEntryPoint.sol:126`); `PostOpRevertReason` is the **event** (`IEntryPoint.sol:74–79`). Monitors must watch the event, never the error. |
| Penalty = 10% of unused execution gas | `_postExecution` L718–729, `PENALTY_PERCENT = 10` (L46) | Part of every postOp charge; the penalty identity closes exactly (gap G = 0, 7/7 variants). |
| Charge capped at prefund in postOpReverted mode | `_postExecution` L730–747 | Per-op charge ≤ prefund ≤ maxSpendPerTx (when the per-op bound holds — see P-FLOAT-1). |
| `INNER_REVERT_LOW_PREFUND` consumes the full prefund, no postOp | `_executeUserOp` L76–152 | PROVEN unreachable as a trigger: `pmPostOpGasLimit` ≥ 650k vs max postOp try 431k (8.5.5 OE1 §4). |
| Prefund = Σ declared limits × maxFeePerGas | `_getRequiredPrefund` L402–417 | `maxSpendPerTx` (R1: 0.00122 ether) is the per-op exposure unit. |
| `preOpGas = preGas − gasleft() + userOp.preVerificationGas` | `_validatePrepayment` L~674 | preOpGas is **not a constant**: it varies with account nonce state (S856-NEW-1, §5.4). |
| `actualGas = preGas − gasleft() + preOpGas` | `innerHandleOp` L361–362 | The charge passed to postOp is a measured quantity, not a declared one. |

## 2. Actor model (all actors modelled explicitly)

| Actor | Capability | What it can do to the float | What it cannot do |
|---|---|---|---|
| **A1 — authorised user** (sponsored UserOp sender) | Submit ops within its policy's allowlist; spend its own reservation | Spend settled funds up to its reservation + defender cap; nothing else | **No A1-reachable reverted-postOp trigger exists** (8.5.5: T-1–T-15 hunted to dead ends; `_isAllowedTarget` hard-denies paymaster, registry, EntryPoint and stream controller for every policy, so a sponsored op can never call `cancelStream`/`pauseStream`/`setSpender`/`createStream`). Max per-epoch unaccounted loss via A1 alone = **0 on current evidence**. |
| **A2 — sponsor** (funds the policy; owns the paymaster) | `depositToEntryPoint`, `withdrawFromEntryPoint(to, amount)` (onlyOwner, **arbitrary `to`**), direct `depositTo` on EntryPoint | Mask 1:1 by direct deposit (self-funded prepay); recover any deposit via `withdrawFromEntryPoint` to any address (8.5.5 U7 test 7); as bundler, recover charges as beneficiary (S2-N12; quantified in §9) | Cannot make a reverted postOp *not* charge; cannot write state inside a reverting postOp frame (§3) |
| **A3 — policy-instance fault** (misconfiguration) | `updatePolicy` can lower `maxSpendPerTx` to 0 while funded (S3-N6) | Delete the per-op bound; set defender to zero without revert (S2-N9) | Validation fails closed on a bad policy (T-10); a fault is not an adversary |
| **A4 — shared-code fault** (EntryPoint / shared contracts) | — | — | **Excluded from the claim** (no claim is made against A4) |
| **A5 — operator** (≥8 key-holders conflated: timelock proposer/executor/canceller, guardian, registry admin, shared reserver, monitor, NFT minter, deployer — S3-N9; no timelock exists, R-26) | Owner-only `cancelStream`/`pauseStream`; self-hosted bundler | **The ONLY actor that can pull the demonstrated trigger** (mid-flight cancel/pause → victim postOp reverts → deposit charged, ledgers Δ 0). Pause-drain moves deposit value to the EntryPoint beneficiary (R-23, §9) | Cannot exceed the per-epoch bound once the §9b halt is in place; cannot make the halt fire for another policy's deposit under 1:1 topology |
| **A6 — bundler** (controls ordering/inclusion) | Order ops in a bundle; collect charges as beneficiary | Recover charges as beneficiary; cannot create the trigger without the owner action; solvency vs A6 is **bounded by B-DRAIN v2 at best, not "isolated"** (re-audit §11.2(d)) | Cannot charge more than `min(actualGasCost, prefund)` per op; cannot read events on-chain |

**Honest labelling (closer (b)).** The demonstrated trigger is **owner-gated, unreachable by A1 in default deployment**. Nothing in this document represents it as an attacker-reachable exploit. The float rule below protects sponsor funds against the trigger **whoever** pulls it — including the operator — and bounds the damage per reset epoch. That is the honest form of the O-E1 closure: restate the float rule, B-DRAIN v2 as defence-in-depth.

## 3. The revert boundary — what can and cannot persist

Measured by my F2 test (`test_s856_f2_revert_boundary_halt_flag_rolls_back`, PASS) and by the 8.5.5 OE1 prototype test 8 (halt-write rolls back, charge 223,823 gwei) and the O-E1 probe (2/2 PASS).

**What persists after a reverted postOp:**
- The deposit debit: `min(actualGasCost, prefund)` — real money, charged even though the postOp reverted. O-E1 probe: 418,674 wei == actualGasCost exactly.
- The `PostOpRevertReason` event (monitor-only; not readable on-chain).
- `UserOperationEvent(success=false)`.

**What rolls back (proven by F2: `haltFlag` false + ledger unchanged after a reverting postOp; true + ledger decreased after a succeeding one):**
- Every SSTORE inside the reverting postOp frame: `SHORT_p += charge`, any halt flag, any `X_p` update, any settled mark.
- `recordSpend` / stream debit / `SpendSettled` emission — all rolled back. Zero `SpendSettled` in the O-E1 probe and in my F9 run.

**Consequence.** On-chain, the **only** surviving signal of a reverted-postOp charge is the balance difference `L_p − A_p`. Hence the drain observation **must** be a derived quantity computed from live `balanceOf` at validation time; it **cannot** be a stored counter written by postOp. Any design that records the charge inside postOp is unimplementable (this is the S1-N2 refutation of the delivered B-DRAIN). Events are monitor-only: no on-chain detector can count `Deposited` events (EVM code cannot read events; `Deposited(account, totalDeposit)` carries no sender/amount — 8.5.5 U-7-F2).

## 4. S856-FLOAT — the corrected float rule

### 4.1 Definitions (drop the incoherent `E_p`)

S3-N1 proved `E_p` is defined twice incompatibly (under §2.2 the GATE-HOT precondition is unsatisfiable; under the escrow reading `SHORT_obs ≤ 0` always, so `DrainHalt` can never fire; `creditEscrowFromFloat` cannot change `E_p`; D-1 double-counts reverted charges). **S856-FLOAT drops `E_p` entirely** and uses two quantities only:

- `L_p` — the paymaster's **expected deposit, net since last reset** (stored, maintained by the rules in §4.2). It is the only stored ledger.
- `A_p` — the live EntryPoint deposit, `entryPoint.balanceOf(address(this))`, read at validation time.
- Float: `float_p = A_p − R_p` (live deposit minus outstanding reservations). No escrow ledger is needed; the float is a derived quantity, not a stored one.

Observation (view, computed at validation, never stored):

```
SHORT_obs = L_p − A_p − prefund_current        (signed)
```

### 4.2 Ledger maintenance rules for `L_p`

| Event | `L_p` update | Notes |
|---|---|---|
| Funding (`depositToEntryPoint(a)` via the paymaster) | `L_p := balanceOf` after the deposit lands (re-baseline to live) | Funding is a re-baseline, not an increment — avoids double-counting |
| Direct deposit to EntryPoint (bypassing the paymaster) | **never touches `L_p`** | This is the masking term `Dir`; tracked off-chain via `Deposited` events and as `maskedAtMost_p` (§6) |
| Gated withdrawal (`withdrawFromEntryPoint(a)`) | `L_p -= a` | Only through the ledger gate (§4.4); the shipped arbitrary-`to` withdrawal must be replaced |
| Successful postOp (opSucceeded / opReverted, postOp ran) | `L_p -= charge_true` | Exact-charge reconstruction (§5.2); settled ops only |
| Reverted postOp | **no update** (nothing can be written — §3) | The charge shows up as `SHORT_obs > 0` at the next validation — this is the detection mechanism |
| `resetCap()` (timelock only, requires `R_p == 0`) | `L_p := balanceOf` live; emits `ResetCap` with the forgiven amount | Re-baseline; forgives exactly the accumulated gap (see §4.5) |

### 4.3 The two-sided validation check (§9b + U-7 §7.1 combined)

At every `validatePaymasterUserOp`, compute `SHORT_obs` and enforce:

```
revert DrainHalt      iff SHORT_obs >  H_halt      (upper side: unaccounted drain)
revert UnaccountedSurplus iff SHORT_obs < −δ       (lower side: direct-deposit surplus)
```

- **Upper side** is the §9b redesign (8.5.5 OE1 §9b). It bounds cumulative unaccounted drain per reset epoch (§5, Theorem T1).
- **Lower side** is the 8.5.5 U-7 §7.1 treatment. Without it, an attacker prepays `d` per cycle and the gross drain is **unbounded** (1:1 prepay, arbitrarily many cycles — U-7 §7.3). With it, the PROVEN masking bound applies (§6).
- `δ` is the surplus tolerance (R1: `δ = H/100 = 0.0004063 ether`). It must be **frozen while funded** and measured by 16B (see §10, P-FLOAT-6).

### 4.4 Ledger-based withdrawal gate (U-7 §7.2)

Withdrawals are allowed up to `min(allow_ledger, allow_live)`:

- `allow_ledger` — from the mediated ledger only (`N_p`, `X_p`, `R_p`): never more than the paymaster's own accounted funds.
- `allow_live` — from live `balanceOf`.

Without this gate, a direct deposit inflates the withdrawal allowance 1:1 (8.5.5 U7 test 5: GATE-HOT allowance 9.95937 → 10.95937 ether on a +1 ether direct deposit; attributable float −0.95937 ether). The shipped `withdrawFromEntryPoint(to, amount)` (onlyOwner, arbitrary `to`) recovers any deposit to any address (U7 test 7) and must be replaced by the gated version.

### 4.5 Gated rebaseline (U-7 §7.4, corrected)

`rebaselineDeposit()` as specified in 8.5.4 **launders surplus** (U-7-F7: a funding-gate bypass primitive) and must be re-specified as a **funding event**: timelock caller, unit paused, `R_p == 0`, no unacknowledged direct-deposit alert; re-runs the funding gate from the new baseline `D0' = A_live`; sets `D0 := A_live`, `maskedAtMost += (A_live − D0_old)`, emits `DepositRebaselined`. Top-ups re-run the funding gate. **No rebaseline while `SHORT_obs < −δ`** unless the gate re-run is performed — the rebaseline is the only way the lower-side surplus is ever forgiven, and it must be an explicit, audited funding decision, never a silent sync.

### 4.6 Topology precondition

The rule assumes **one paymaster + one deposit per policy, ENFORCED** (Option B-1:1; `createPolicy` reverts if the paymaster is already bound — 8.5.5 U-7 §8.1). Under the shipped shared-deposit topology, attribution is undefined: two ACTIVE allowlisted policies with one 10-ether deposit claim `F_p + F_q = 20 ether > D` (U7 test 8), and any gate reading live `D` inherits the error. The alternative is Option B-PM (paymaster-granularity accounting; per-policy money independence dropped as a claim). Without either, the float rule is NOT PROVEN (P-FLOAT-4).

## 5. Proof — corrected D-3, solvency corollary, and the findings that change it

### 5.1 Lemmas

**L1 — Prefund accounting (exact, given the corrected ledger).** At op `i`'s validation, `A_p(i)` reflects the prefunds of ops `1..i` (EntryPoint debits the current op's prefund *before* `validatePaymasterUserOp`, §1). Hence, with `X_rev` = cumulative true reverted-postOp charge since last reset, `D_dep` = cumulative direct deposits since last reset, `P_{i−1}` = outstanding prefunds of already-validated ops, and `E` = cumulative net reconstruction error:

```
SHORT_obs(i) = X_rev + P_{i−1} − D_dep + E
```

**L2 — Check enforcement.** The last validation that passes has `SHORT_obs ≤ H_halt` (upper side) and `SHORT_obs ≥ −δ` (lower side), so at that point `X_rev + P_{N−1} − D_dep + E ≤ H_halt`.

**L3 — Execution tail.** After the last passing validation, at most one further prefund can be charged without a new validation: ≤ `maxSpendPerTx` (given P-FLOAT-1: the per-op bound is non-zero and unraisably-while-funded).

**L4 — Halt persistence.** `SHORT_obs` is a derived live quantity. It decreases only via 1:1 direct deposits or a timelock `resetCap()` re-baseline. No stored state can be written by a reverted postOp (§3, F2). The halt therefore persists across bundles by construction — measured in F1-protected: after the trip, the next bundle reverts `DrainHalt`, deposit delta 0, deposit frozen at the trip point.

### 5.2 Exact-charge reconstruction (settled ops only)

For a settled op, the charge is reconstructed as:

```
charge = actualGasCost + (F_PREAMBLE + tGas)·fee + penalty·fee
```

with `F_PREAMBLE = 1,261` (measured; 1,257–1,261 across variants), `tGas` measured at the **last** point before the `L_p` write, `preOpGas` from the validated formula, and the mode mapping pinned: opSucceeded/opReverted → `X_p`; reverted postOp → nothing stored. Measured residual: **9,714 gas/op** in my F2 calibration (masking direction — undercount), within the 11,000 design epsilon; the 8.5.5 §9b prototype measured 6,776 gas/op independently (test 9). The residual is bounded by `μ·C_p` given the hard cap on recorded spend (μ ≈ 0.020 worst-case / ≈ 0.001 refined — **ESTIMATED**; 15B/16B must measure, §10 P-FLOAT-7).

### 5.3 Finding S856-PREFUND — the prefund-debit cancellation (PROVEN, measured)

The EntryPoint debits the current op's prefund before `validatePaymasterUserOp` (§1), so the live `balanceOf` inside validation already reflects it and the `−maxCost` term in `SHORT_obs` **exactly cancels** it. Measured in F1-protected: the tripping validation reverted `DrainHalt(39,542,064)` with total unaccounted 39,542,064 wei — the observed gap equals the true gap V. **Consequence:** the tight per-epoch bound is `H_halt + one per-op charge` (≤ maxSpendPerTx), NOT `H_halt + one prefund`. The prefund-based bound is kept only as a conservative check. (F3's numbers are outside-validation readings; inside validation they shift by +prefund; the halt decision is identical.)

### 5.4 Finding S856-NEW-1 — preOpGas is not a constant (PROVEN, measured)

preOpGas varies with account nonce state: **63,422 (nonce 0) vs 46,322 (nonce 1), Δ exactly 17,100** — the nonce slot's 0→1 first-write premium inside `validateUserOp` (F2 traces). A single owner-set `preOpGasEst` calibrates only the steady state; the first op of an account mis-estimates preOpGas by +17,100, overstating its penalty by 1,710 gas (creep direction, absorbed in the epsilon budget). Any implementation must either calibrate per-nonce-state or carry the 17,100 in the epsilon.

### 5.5 Finding S856-NONCE — nonce rollback on validation-abort (PROVEN, measured)

A bundle aborted at validation rolls the account nonce update back (the whole `handleOps` reverts), so the halted bundle does **not** consume its nonce — the next op must **reuse** it. Measured in F1-protected: the post-reset bundle initially failed `FailedOp(0, "AA25 invalid account nonce")` until the nonce was reused (`haltedNonce = nonce − 1`). This is a liveness/UX fact for any operator tooling around the halt, not a soundness hole: the halt itself was verified working (`DrainHalt(39,542,064, 39,410,000)` at validation).

### 5.6 Theorem T1 — corrected D-3 (per-epoch loss bound)

**Statement.** Under preconditions P-FLOAT-1…7, the unaccounted reverted-postOp charge per reset epoch satisfies:

```
X_rev ≤ H_halt + maxSpendPerTx + D_dep + E_mask
```

where `D_dep` = direct deposits since last reset (= `maskedAtMost_p`), `E_mask` = cumulative net masking-direction reconstruction error (≤ `μ·C_p`).

**Proof.** By L1–L3: at the last passing validation `X_rev + P_{N−1} − D_dep + E ≤ H_halt`; the execution tail adds at most one prefund ≤ maxSpendPerTx (L3); rearranging gives the bound. The `D_dep` term is the S1-N3 correction — the original D-3 omitted it and is REFUTED as stated. ∎

**With the two-sided check, the PROVEN masking bound replaces the `D_dep` term** (8.5.5 U-7 §7.3, test 9): for a maximal validation-passing sequence starting at `SHORT_obs = 0` with per-op drain `c ≤ maxSpendPerTx` and per-cycle deposit `d ≤ δ`, gross drain `V ≤ c·H_halt/(c−d) + c`. See §6.

### 5.7 Corollary C1 — solvency

`float_p = A_p − R_p ≥ −E_mask` at all times after funding, **given** float ≥ `H_p` at funding/reset **and** reservation-time admission `R_p + w ≤ A_p − H_p` (B-CAP-RESERVE (b) as a precondition). **Without the admission check, C1 is NOT PROVEN** (S2-N1: `R_p > 0` with `D_p == 0` is reachable because `reserve()` never checks the deposit). The corollary bounds the float's deficit by the reconstruction error only — the halt and the masking bound do the rest of the work.

## 6. Maximum loss bound (R1 numbers)

| Bound | Value (ether) | Status |
|---|---|---|
| `H_halt` (halt threshold) | 0.03941 | Measured (design constant) |
| `H_p` (float headroom) | 0.0406286 | Measured (design constant) |
| maxSpendPerTx (per-op unit) | 0.00122 | Measured (R1 fixture) |
| Corrected D-3, no two-sided check: `H_halt + maxSpendPerTx + D_dep + E_mask` | 0.04063 + `D_dep` + `E_mask` | **PROVEN** (T1, modulo P-FLOAT-1…7); `D_dep` unbounded without the lower side |
| **PROVEN masking bound, with two-sided check: gross masked drain** | **≤ 0.0603** (≈ 1.5× `H_halt`) | **PROVEN** (8.5.5 U-7 §7.3, test 9; R1: c = 0.00122, d = δ = 0.0004063, H = 0.03941 → V ≤ 0.0590886 + 0.00122; interleave bound measured 0.0591 ether) |
| **PROVEN masking bound, with two-sided check: net unaccounted drain** | **≤ H ≈ 0.04063** | **PROVEN** (U-7 §7.3(a): `V − Dir ≤ H_halt + maxSpendPerTx`) |
| Attacker prepay to reach the gross bound | ≈ 0.0197 ether | Measured (U-7 §7.3) — the attacker must self-fund ~⅓ of the gross drain |
| D-4's claimed margin (superseded) | 0.00403 | CONDITIONAL PASS as a formula; **~15× smaller than the proven gross bound — do NOT use as the safety margin** |
| Unprotected drain (no halt): 256 mock bundles | 0.04062 and growing, slope 158,619 wei/op, no ceiling | **Measured** (F1-unprotected; deposit-sized loss, 10 ether in the rig) |
| Protected drain (with §9b halt): 241 bundles to trip | **0.039542064**, inside `(H_halt, H_halt + one per-op charge]` | **Measured** (F1-protected; tight bound) |

**Measurable protection of the §9b halt:** converts an unbounded deposit-sized loss into a ~0.041 ether per-epoch bound — a **~244× reduction** at R1 funding (10 ether → 0.041 ether). That is the number that justifies keeping B-DRAIN v2 as defence-in-depth (§7).

## 7. Part (B) — B-DRAIN v2 as defence-in-depth

### 7.1 What is kept, what is discarded

| Component | Verdict |
|---|---|
| Delivered B-DRAIN (stored SHORT_p written by postOp; cumulative funding-only N_p; resetCap() clearing SHORT_p; D-3 as stated) | **REFUTED — do not keep.** Stored SHORT_p is unwritable (postOp reverts roll it back, §3); resetCap() cannot clear a value that was never written; withdrawals inflate SHORT_obs under the delivered formula (F3 false-halt, §8); D-3 omits the direct-deposit term (S1-N3). |
| §9b redesign (stateless validation-time gap check; net-since-reset N_p; re-baselining resetCap(); pinned mode mapping; restated D-3; specified syncDeposits) | **KEEP as defence-in-depth, CONDITIONAL PASS.** Engages in two independent disposable prototypes; per-epoch ceiling measured here (F1-protected). |

### 7.2 Specification of the kept mechanism

- **Trigger source:** the derived gap `SHORT_obs = L_p − A_p − prefund_current`, computed at validation time from live `balanceOf` vs the stored net ledger. No stored SHORT_p, no in-postOp halt flag (`validatePaymasterUserOp` is `view` — GasPassPaymaster.sol:1261 — so a check there can only revert, never set a persistent flag).
- **Trigger authority:** the paymaster's `validatePaymasterUserOp`, enforced by the EntryPoint's bundle-abort: a validation revert aborts the whole `handleOps` (L174–208). No new authority is introduced; the mechanism rides on existing EntryPoint semantics.
- **Persistence guarantees:** derived, not stored — persists across bundles by construction (L4, §5.1). It **cannot** be cleared by any on-chain action except a 1:1 direct deposit (which pays for the gap) or a timelock `resetCap()` re-baseline. No persistence is invented: nothing is claimed to survive a revert boundary that §3 shows cannot survive it.
- **Recovery authority:** timelock only. `resetCap()` requires `R_p == 0`, the unit paused, and no unacknowledged direct-deposit alert; it re-baselines `L_p := balanceOf` and emits `ResetCap` with the forgiven amount (§4.5). Measured in F1-protected: after `syncLedger()` re-baseline, the next bundle executes again and a fresh poisoned op reverts its postOp (new epoch accrues fresh charge) — recovery works and does not mask the new epoch.
- **Same-bundle behavior:** the halt **cannot** engage within the bundle whose postOps revert (8.5.5 OE1 §9c). Same-bundle protection comes only from prefund-counting conservatism: the bundle's total prefunds are bounded by `H_halt + maxSpendPerTx`. The first drain bundle is always possible; the halt bounds the cumulative drain. The float must be sized without relying on the halt firing (closer (b)).
- **Maximum exposure before activation:** the corrected D-3 bound per reset epoch — `H_halt + maxSpendPerTx + D_dep + E_mask` at R1 (≈ 0.04087 ether + `D_dep` + `E_mask`); with the two-sided check, gross ≤ 0.0603 ether, net ≤ H ≈ 0.04063 ether (§6).
- **Measurable additional protection:** §6, last row — ~244× reduction in per-epoch exposure vs the unprotected drain. The protection is measurable in three independent quantities: (i) the trip point (241 bundles, 0.039542064 ether — inside the tight bound, F1-protected); (ii) the post-trip freeze (deposit delta 0 on the next bundle); (iii) the recovery (re-baseline re-enables execution without masking the new epoch).

### 7.3 What the mechanism does NOT do

- It does not prevent the first drain bundle (§9c). It does not attribute a charge to a policy (it bounds the aggregate). It does not stop a direct deposit from masking (the lower side bounds it; it does not eliminate it — sub-δ dust masking remains, bounded by §7.3, not eliminated). It does not protect against an operator who re-baselines the ledger maliciously (recovery authority is the timelock — P-FLOAT-5). It aborts whole bundles including innocent ops when it trips (liveness cost, unpriced — a bundle containing one draining op and N healthy ops loses all N; the 8.5.5 prototype test 10 measured exactly this: 2 healthy ops abort at op index 1, `DrainHalt(1,170,000 gwei, 1,000,000 gwei)`).
- **False-halt surface.** The check counts outstanding prefunds as drain by design. At R1, ~33 max-size ops per bundle is the false-halt ceiling (prefund-counting conservatism). The delivered formula additionally false-halts on legitimate withdrawals (F3) — the corrected formula does not (F3, §8).

## 8. Evidence — tests actually run (all in `/tmp/s856-s1/`)

Command: `forge test --match-test "test_s856_" -vv` → **9 passed, 0 failed, 0 skipped.** File: `tests/gas/S856S1Float.t.sol` (durable backup `~/workspace/856-s1-work/S856S1Float.t.sol`).

| Test | Result | Key measured values |
|---|---|---|
| F1 unprotected (`test_s856_f1_unprotected_linear_drain`) | PASS | 256 bundles; first-op charge 175,719 wei; steady-state 158,619 wei/op; first-op premium exactly 17,100 gas (EntryPoint nonce slot 0→1 first-write); total unaccounted 40,623,564,000,000,000 wei; linearity from steady state within 1%; first-bundle handleOps exec gas 181,320; **bundler net before base+calldata = −5,601 gas/op** (≈ −33k standalone after ~21k base + ~6k calldata; collected/paid ≈ 0.83) |
| F1 protected (`test_s856_f1_protected_halt_engages_and_persists`) | PASS | **241 single-op poisoned bundles before trip; total unaccounted at trip 39,542,064,000,000,000 wei**, strictly inside `(H_halt, H_halt + one per-op charge]` (tight corrected D-3 bound) and inside the conservative `(H_halt, H_halt + one prefund]`; halt persists (next bundle reverts `DrainHalt`, deposit delta 0); recovery via `syncLedger()` re-baseline works |
| F2 revert boundary (`test_s856_f2_revert_boundary_halt_flag_rolls_back`) | PASS | haltFlag false + ledger unchanged after reverting postOp (deposit charged); true + decreased after succeeding postOp; calibrated reconstruction error **9,714 gas** (masking direction, undercount), within the 11,000 epsilon; preOpGas 63,422 (nonce 0) vs 46,322 (nonce 1) — S856-NEW-1 |
| F3 withdrawal (`test_s856_f3_withdrawal_false_halt_delivered_formula`) | PASS | Delivered-formula SHORT_obs after legitimate 0.05 ether owner withdrawal: **+48,830,000,000,000,000 wei > H_halt** — false halt; corrected-formula SHORT_obs after withdrawal: −1,170,000,000,000,000 wei (identical to before; withdrawal does not move it); withdrawal reached the sponsor as expected |
| F4 masking 1:1 (`test_s856_f4_direct_deposit_masks_one_to_one`) | PASS | Direct depositTo +1 ether: deposit +1:1, one `Deposited` event (off-chain visible only), zero `SpendSettled`, registry `getTotalSpent()` unchanged; derived SHORT_obs drops by exactly the deposit amount |
| F4b plain transfer (`test_s856_f4b_plain_transfer_no_deposit`) | PASS | 0.01 ether plain transfer: native balance +0.01 ether, EntryPoint deposit unchanged, no `Deposited` event (S3-N3) |
| F6 cold vs warm (`test_s856_f6_cold_vs_warm_first_op`) | PASS | A(op1, cold) = 716,784; A(op2, warm) = 374,872; ΔA = 341,912. Full decomposition in the gas document (§5); the loop-1-warming explanation is REFUTED there (allowlist effect 8,564 gas; warming −3 gas) |
| F8 evaluateAndTrip (`test_s856_f8_evaluate_and_trip_loop_cost`) | PASS | `evaluateAndTrip` W=86400 = **3,485,829 gas**; W=600 = 55,259 gas; `getSpendRate` W=86400 = 3,458,183 gas — confirms S3-N10's ~3M estimate empirically (measured, not estimated). Requires `vm.warp(1_700_000_000)` before `_deployRig` and a nonzero threshold (threshold 0 early-returns before the loop) |
| F9 pause-drain economics (`test_s856_f9_pause_drain_bundler_economics`) | PASS | §9 — op1 139,198 gwei; op2 418,674 gwei; deposit delta 418,674; beneficiary receipt 557,872; tx gas 550,349; operator net **−131,675 gas** before base+calldata |

**Baselines reproduced in the same harness (independent reproduction, not re-derivation):**
- `forge test --match-contract "^G8Test19B$" -vv` → **11 passed, 0 failed** (values exact vs GAS_METHODOLOGY §1.1).
- `forge test --match-contract "GasProfilesPhase84Test" -vv` → **13 passed** (validation worst 263,370; postOp opReverted 590,104; tripwire 565,984; settle-revert 477,488; valid path 560,325).
- `forge test --match-contract "^S1Oe1Probe$" -vv` → O-E1 probe **2/2 PASS** (op2 actualGasCost 418,674,000,000,000 wei == deposit delta; SpendSettled 0; PostOpRevertReason 1). The 6 inherited 19B tests in that file FAIL with `FailedOpWithRevert(0, "AA33 reverted", …)` — known harness artifact (the file's setUp re-points the rig's stream controller), not a finding.
- 8.5.5 suites re-run against **pinned** contracts (`/tmp/855-oe1-pinned`, `/tmp/u7-pinned`, remappings repointed to `~/workspace/854-reaudit-backup/harness/contracts/`): OE1 prototype **13/13 PASS**; U7 harness **10/10 PASS**. (A direct re-run against the live repo currently fails to compile because the working tree's `contracts/` are mid-edit by another agent — Phase 8.5.8, non-compiling at `GasPassPaymaster.sol:1331` — which is why the pinned repoint was necessary. The harnesses themselves are intact.)

## 9. R-23 pause-drain economics (F9 — measured, equal gas prices)

The pause-drain moves deposit value to the EntryPoint beneficiary (the bundler), bypassing GATE-HOT custody (R-23, Critical, OPEN; S3 §6.1 measured 406,483 gwei beneficiary receipt for the real paymaster). F9 measures both sides on the real paymaster:

| Quantity | Measured |
|---|---|
| op1 (cancel) actualGasCost | 139,198 gwei |
| op2 (victim) actualGasCost = victim charge | **418,674 gwei** (= the re-audit probe value exactly) |
| Paymaster deposit delta | 418,674 gwei (= op2cost exactly) |
| Beneficiary receipt | 557,872 gwei (= op1cost + op2cost exactly — EntryPoint `_compensate`) |
| Bundle handleOps tx gas (gasleft delta) | 550,349 gas |
| Pure-bundler net before base+calldata | +7,523 gas (≈ −21,500 after the 21,000 base — **negative** once the base is counted) |
| **Operator-as-bundler net before base+calldata** | **−131,675 gas** (≈ −160,000 after ~29k base+calldata) |

**Qualification of R-23.** At equal gas prices the pause-drain is **loss-making griefing, not profitable theft**: the operator pays ~131,675 gas (+ ~29k base+calldata) to drain 418,674 gas of sponsor funds — a **~2.6:1 griefing leverage** (sponsor loss : operator loss ≈ 418,674 : 160,675). It turns profitable only if the victim op's effective fee exceeds the bundler's tx gas price by **~38%** (break-even ratio (txGas + base + calldata)/op2cost ≈ 1.38) — a narrow, monitor-visible priority-fee condition, not the default. No third-party bundler profits from including the bundle either (pure-bundler net negative after base). The drain is therefore bounded twice: by the §9b halt per epoch (§6) and by its own negative economics at equal prices. The F1 mock measurement agrees in direction (bundler net −5,601 gas/op before base+calldata; collected/paid ≈ 0.83; break-even fee ratio ≈ 1.21 for the mock).

**Partial measurement toward R-B29-10** (shared-operator adversarial test, SPECIFIED in 8.5.5) and adjacent to F-U7-4 (bundler-beneficiary recovery of masked funds, SPECIFIED, not run). A full R-B29-10 (operator + self-hosted bundler + live fee spread) is still SPECIFIED, not run.

## 10. Preconditions P-FLOAT-1…7 (all unshipped — the CONDITIONAL PASS hangs on them)

| ID | Precondition | Source / evidence |
|---|---|---|
| P-FLOAT-1 | `maxSpendPerTx ≠ 0` and unraisably-while-funded (no zero-cap hole) | S3-N6 / S2-N5: `updatePolicy` may lower maxSpendPerTx to 0 while funded, deleting the per-op bound. No such guard exists in shipped code. |
| P-FLOAT-2 | Reservation-time admission check `R_p + w ≤ A_p − H_p` (B-CAP-RESERVE (b)) | S2-N1: `reserve()` never checks the deposit; `R_p > 0` with `D_p == 0` reachable. C1 depends on it. |
| P-FLOAT-3 | `recordSpend` succeeds or fails closed; no silent undercount | CH-14: silent undercount breaks the trip input. Unmeasured in this phase. |
| P-FLOAT-4 | One-paymaster-per-policy ENFORCED (Option B-1:1), or the B-PM restatement adopted | S2-N2 / U-7-F3 / U-7 §8.1: `createPolicy` does not enforce it; `scripts/DeployGasPass.s.sol:290` deploys ONE paymaster today. No per-policy deployment procedure exists (T-N1 not run). |
| P-FLOAT-5 | Withdrawal gate `min(allow_ledger, allow_live)` replaces the shipped arbitrary-`to` withdrawal; rebaseline is a gated funding event (timelock, paused, `R_p == 0`, no unacknowledged surplus alert) | U-7 §7.2 / §7.4; U7 tests 5, 7. No timelock exists (R-26). |
| P-FLOAT-6 | `δ` measured (16B's proper role) and frozen while funded; `E`/`SHORT_obs` maintained per the §9b design with `A_p` read live | U-7 §7.3 proof limitations; D-10 coefficients CONDITIONAL. |
| P-FLOAT-7 | Reconstruction-error coefficients `μ` measured (15B/16B) | D-10: formula PROVEN, coefficients CONDITIONAL PASS. My F2 (9,714 gas) and the 8.5.5 prototype (6,776 gas/op) are two independent calibrations, not a bound. |

## 11. Residual risks (carried, not closed)

- **R-01 (O-E1, Critical, OPEN):** no A1-reachable trigger. The float rule bounds the damage whoever pulls the trigger; it does not create an A1 trigger, and none is claimed.
- **R-02 (U-7, Critical, OPEN):** no closure in code. The masking bound is PROVEN under the SPECIFIED §7 treatment; 0 of 5 conditions in U7 :283 are met in shipped code. The §7 treatment itself is a design, not an implementation.
- **R-03 (B2-9, Critical, OPEN):** enumeration REFUTED; new channels N1–N6, N8, N15. N3/N5/N6 FAIL under both topologies; N1/N2 CLOSED-BY-ASSUMPTION only under B (no deployment procedure).
- **R-09 (GATE-HOT `E_p` defined twice, High, OPEN):** resolved in this document by dropping `E_p` (§4.1) — the resolution is a design restatement, not a code fix.
- **R-10 (masking bound vs D-4 margin ~15×, Medium, OPEN):** resolved in this document by adopting the PROVEN bound and superseding D-4's margin (§6) — again, a restatement, not a code fix.
- **R-11/R-12 (N1/N2, Critical/High, OPEN):** per-policy deployment procedure + T-N1 not run (8.5.7's recommended next phase).
- **R-13/R-14/R-15 (N3/N5/N6, High/Medium, OPEN):** FAIL under Option B itself.
- **R-17 (N10 withdrawStake, Medium):** exploitability **REFUTED by execution** (8.5.7 T-N10 6/6 PASS; canonical EntryPoint zeroes stake before transfer; `onlyOwner` blocks non-owner re-entry). The missing `nonReentrant` itself remains a PROVEN deviation (hygiene item). B-2″ clause (3) reentrancy half: PASS for the `withdrawStake` deviation.
- **R-22 (N13/N15 unattributed inflows, High, OPEN):** selfdestruct surplus is unattributed (U-7-F9); reconciliation must compare EntryPoint raw native balance vs Σ deposits + Σ stakes; surplus must be quarantined, never spendable. Off-chain only.
- **R-23 (pause-drain, Critical, OPEN):** qualified by §9 (loss-making at equal prices, ~2.6:1 griefing leverage, ~38% fee-spread break-even) and bounded per epoch by the §9b halt (§6). Not closed: an operator willing to pay the griefing cost can still drain one bundle's worth per epoch before the halt engages.
- **R-24 (A5 monolith, High, OPEN):** ≥8 key-holders conflated; timelock does not exist.
- **R-25 (8.5.1-MED-1, Critical, OPEN, user order 2026-12-07 ~23:02 Dhaka):** MUST-FIX before final submission — per-policy escrow or mandatory non-zero defender cap. Unaffected by this phase.
- **R-26 (timelock does not exist, High, OPEN):** P-FLOAT-5 depends on it.
- **R-28/R-29 (FRAME / 650k floor, Medium):** see the gas document — FRAME reconciled, 700k floor RETAINED, 650k passes frame / fails delta.
- **R-38 (harnesses ephemeral in /tmp, Medium, OPEN):** demonstrated live this phase — a VM restart wiped `/tmp/s856-s1/` and `/tmp/s854-reaudit/`; rebuilt from `~/workspace/854-reaudit-backup/`. Durable copies of my work are at `~/workspace/856-s1-work/`.
- **S-2 STALE-BOUND:** listed PROVEN (given rate bound + timeout) in the 8.5.5 ledger with a note to downgrade to CONDITIONAL or staff the evaluation cadence (re-audit closer 11); the downgrade was not applied (8.5.7 PROOF_LEDGER_UPDATE §1.6). Carried as CONDITIONAL here.

## 12. Ledger deltas (for the coordinator's ledger — do NOT quote the 8.5.5 headline)

The 8.5.5 ledger headline **39/36/9/7/8 must not be quoted**: 39 + 36 + 9 + 7 + 8 = 99 ≠ 89, and the master table itself contains **85 rows, not 89** (16 + 14 + 30 + 15 + 10), independently re-counted by the 8.5.7 coordinator (PROOF_LEDGER_UPDATE §1). The updated ledger is **87 rows** (85 master + 2 addendum A-1/A-2). This document uses the 8.5.7 recount as its baseline.

| Row | Change proposed by this document | Evidence |
|---|---|---|
| D-3 | REFUTED as stated → **restated (T1, §5.6)**: `X_rev ≤ H_halt + maxSpendPerTx + D_dep + E_mask`; with the two-sided check, the PROVEN masking bound applies (gross ≤ 0.0603, net ≤ H) | F1-protected trip inside the tight bound; U-7 §7.3 |
| S-4 | PROVEN (given D-3) → **must be re-derived once D-3 is restated** (8.5.5 LEDGER §5 already flags this; the §3 row still carries a PROVEN-leading status — misleading as written, 8.5.7 §1.6) | T1 (§5.6) is the re-derivation |
| D-4 | CONDITIONAL PASS (margin 0.00403 ether) → **superseded as a safety margin** by the PROVEN masking bound (~15× larger); keep as a formula-only row | §6; U-7 §7.3 |
| D-10 | Formula PROVEN / coefficients CONDITIONAL PASS — **unchanged**; two further independent calibrations recorded (F2: 9,714 gas; prototype: 6,776 gas/op) | §5.2 |
| D-12b (B-DRAIN §9b redesign engages) | SPECIFIED → **CONDITIONAL PASS** (engagement measured in a second independent prototype: my F1-protected run) | §8, F1-protected |
| D-13 (same-bundle bound) | PROVEN (unit level) — **unchanged** | OE1 §9c; §7.2 |
| D-14 (masking bound) | CONDITIONAL PASS — **unchanged** (its "≥119 settled ops" derivation still depends on unmeasured coefficients) | §6 |
| U-7g (masking bound) | PROVEN — **unchanged** | U-7 §7.3, test 9 |
| U-7h (enforceable treatment) | SPECIFIED — **unchanged** (this document restates it as S856-FLOAT; no implementation exists) | §4 |
| U-7i / U-7j (`F_p ≥ 0`, `F_p − R_p ≥ H_p`) | NOT PROVEN — **unchanged** (no on-chain enforcement in shipped code) | §5.7 |
| N10 | NOT PROVEN (exploitability) → **NOT EXPLOITABLE — drain REFUTED by execution** (8.5.7 T-N10 6/6 PASS; missing `nonReentrant` remains PROVEN deviation) | 8.5.7 T_N10_EVIDENCE.md |
| CH-3 | REFUTED as stated → **DELETED — vacuous, PROVEN by execution** (8.5.7 T-N5b 4/4 PASS; `policyOf` zero on-chain readers) | 8.5.7 T_N5B_EVIDENCE.md |
| N-B29-1 / N-B29-2 | SPECIFIED → **DISCHARGED** (8.5.7) | 8.5.7 FINAL_REPORT §3 |
| B-2″ clause (1) | NOT PROVEN; **no longer needs a CH-3 exception** (8.5.7) | 8.5.7 FINAL_REPORT §3 |
| B-2″ clause (3) | NOT PROVEN → **PASS for the `withdrawStake` deviation** (8.5.7); B-2″ itself stays SPECIFIED | 8.5.7 FINAL_REPORT §3 |
| S856-NEW-1 (preOpGas nonce variance) | **New row proposed: PROVEN** (63,422 vs 46,322, Δ 17,100) | §5.4, F2 traces |
| S856-PREFUND (prefund-debit cancellation) | **New row proposed: PROVEN** (check sees true gap V) | §5.3, F1-protected |
| S856-NONCE (nonce rollback on validation-abort) | **New row proposed: PROVEN** (halted bundle does not consume nonce) | §5.5, F1-protected |
| S856-F9 (R-23 economics) | **New row proposed: PROVEN** (operator net −131,675 gas; break-even ~1.38 fee ratio; ~2.6:1 griefing leverage) | §9, F9 |

**Note on 8.5.6-internal inconsistencies (flagged, not adopted):** 8.5.7 FINAL_REPORT §5 records that `PHASE_8_5_6_PROOF_LEDGER.md:312–313` still lists N-B29-1/N-B29-2 as SPECIFIED "not yet run" while other 8.5.6 documents claim T-N10/T-N5b ran, and that its B2-8 row carries a dual status (CONDITIONAL PASS with a note that CH-3 is REFUTED). Those are other sergeants' files; this document does not repeat either error — it cites the 8.5.7 authoritative runs (6/6 and 4/4) and treats CH-3 as DELETED.

## 13. Specified, not run (this phase — not coverage)

| Item | Status | Why not run |
|---|---|---|
| F-U7-1…7 (falsification tests for the §7 treatment) | SPECIFIED, not run | Need the §7 treatment implemented in a disposable harness; design-only phase |
| T-N1 (two full Option B units; N1/N2 demonstrated by execution) | SPECIFIED, not run | Needs the per-policy deployment procedure written first (8.5.7's recommended next phase) |
| 15B/16B/17B (binding-path gas + validation-worst measurement incl. the lower-side check) | SPECIFIED, not run | Measurement program; partially covered by F8 (21B loop cost) and the gas document |
| F-B29-10 (full shared-operator adversarial test) | SPECIFIED; **partially measured** by F9 (real-paymaster pause-drain economics, equal prices) | Full version needs a live fee spread + self-hosted bundler + operator-as-bundler end-to-end |
| F-B29-11/12 | SPECIFIED, not run | Out of Sergeant-1 scope |
| 14B–22B gas program | SPECIFIED, not run (except 19B reproduced 11/11 and F8 partial 21B) | See the gas document §12 |

## Appendix — exact test commands

All from `/tmp/s856-s1/` with `export PATH="$HOME/.foundry/bin:$PATH"` (Foundry 1.10.1, solc 0.8.24, cancun):

```
forge test --match-test "test_s856_" -vv          # 9 passed, 0 failed
forge test --match-contract "^G8Test19B$" -vv     # 11 passed, 0 failed
forge test --match-contract "GasProfilesPhase84Test" -vv  # 13 passed, 0 failed
forge test --match-contract "^S1Oe1Probe$" -vv    # O-E1 probe 2/2 PASS (6 inherited 19B fail — known harness artifact)
```

8.5.5 suite re-runs (pinned contracts, remappings repointed to `~/workspace/854-reaudit-backup/harness/contracts/`):

```
cd /tmp/855-oe1-pinned && forge test              # 13 passed, 0 failed
cd /tmp/u7-pinned && forge test                   # 10 passed, 0 failed
```

Trace generation (part C; see the gas document for the recompute):

```
forge test --match-contract "^G8Test19B$" --match-test "<variant>" -vvvv
forge test --match-contract "GasProfilesPhase84Test" --match-test "test_p84_postOp_worstCase_opReverted" -vvvv
forge test --match-contract "^S856S1FloatTest$" --match-test "test_s856_f6_cold_vs_warm_first_op" -vvvv
```

Note: `--match-test "…$"` anchors match ZERO tests in this Foundry version; `--match-test` alone also matches the baseline contract's copies — always pin the contract with `--match-contract`.
