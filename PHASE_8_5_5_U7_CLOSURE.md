# Phase 8.5.5 — U-7 Evidence and Result (B-FUND Complete Closure)

**Finding ID:** U-7 (PROOF_OBLIGATIONS.md §6, U-1..U-8)
**Phase:** 8.5.5, Sergeant 2 (coordinator synthesis of `/tmp/855-drafts/S2_U7.md`, 1,443 lines).
**Repo:** `~/workspace/pharos-gaspass/`, HEAD `e6c549d` (re-audit commit; `contracts/` byte-identical to `425d262`).
**Mode:** Remediation + reproducible testing ONLY. No repo file modified. Disposable harness in `/tmp/u7-harness/` only. No deployment, no live transaction, no Mainnet, no private key/seed/PHRS, no paid service. Budget $0.
**EntryPoint source:** canonical eth-infinitism/account-abstraction v0.7.0, etched bytecode fixture (`tests/fixtures/entrypoint-v07-runtime.hex`, codehash `0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58`, sha256-verified identical in the harness). Foundry 1.10.1.

## Verdict

# U-7: NOT PROVEN

Full B-FUND closure is **not proven**. The 8.5.4 design's bounded mitigation (detect + reconcile, masking 1:1) stands as CONDITIONAL PASS *as mitigation* — it was never closure, and this phase does not upgrade it. The design's named route to closure, closer (a) (the "count-based (unmaskable) detector", blocked on BX-15 + test 16B), is **REFUTED as specified**: the detector has no specification, BX-15 is a reservation-cap decrement set, and 16B is a gas measurement (§5). Full closure within the current architecture is additionally **REFUTED**: per-policy accounting over a shared per-paymaster deposit cannot attribute a direct deposit, and any gate reading live `D` inherits the attribution error (§6.1, §6.3, live tests 5 and 8).

What this phase *does* establish, with reproducible evidence, is the route by which closure becomes achievable: the two-sided validation check (§7.1, masking bound proven in §7.3: gross masked drain `≤ c·H_halt/(c−δ) + c ≈ 0.0603 ether` at R1, net drain `≤ H`), the ledger-based `min` withdrawal gate (§7.2), enforced 1:1 topology or paymaster-granularity accounting (§8.2/§8.3), and a rebaseline re-specified as a funding event (§7.4). That package is **SPECIFIED, not PROVEN**: it is design only, its falsification tests (F-U7-1..F-U7-7) are not built, its gas cost is not measured (16B's proper role), and it depends on B-DRAIN v2 counter maintenance (O-E1-adjacent) and on the 8.5.4 companion gates shipping.

## 0. Verdict summary

| # | Claim | Status |
|---|---|---|
| U-7 | B-FUND full closure under the **current** architecture | **NOT PROVEN** (closure not demonstrated) |
| U-7a | "Count-based (unmaskable) detector closes B-FUND" (8.5.4 P1, blocked on BX-15 + 16B) | **REFUTED as specified** — no such specification exists; BX-15 and 16B are about other things (§5) |
| U-7b | Full closure is achievable **within** the current architecture (per-policy accounting over a shared per-paymaster deposit, gates reading live `D`) | **REFUTED** — attribution is undefined for a shared bucket |
| U-7c | 8.5.4 masking bound "masked ≤ deposited (1:1, self-funded)" as a closure substitute | **CONDITIONAL PASS as a bound, REFUTED as closure** — the bound is real but it bounds the *attacker's cost*, not the *sponsor's loss*; it does not stop the ledger claiming unattributed funds (§6.3) |
| U-7d | "The masker cannot recover their X" | **REFUTED for shipped code** (test 7); **CONDITIONAL PASS only if** GATE-HOT custody ships (§6.4) |
| U-7e | Detect + reconcile (monitor → pause → `rebaselineDeposit()`) as closure | **CONDITIONAL PASS as mitigation, NOT PROVEN as closure** — off-chain detection is not enforcement; dust-splitting evades the per-event rule (test 6); `rebaselineDeposit()` does not exist (§6.2, §6.5) |
| U-7f | A two-sided validation check + ledger-based withdrawal gate + enforced 1:1 topology **could** close U-7 | **SPECIFIED** (§7–§8) — design only, unimplemented, unmeasured; closes the spending half with a proven bound and the withdrawal half modulo O-E1 |

## 1. Finding register

| ID | Finding | Status | Section |
|---|---|---|---|
| U-7-F1 | The P1 "count-based detector" has no specification; BX-15 is the B-CAP-RESERVE decrement set, 16B is a validation-gas measurement — neither can close B-FUND | REFUTED (as specified) | §5 |
| U-7-F2 | `Deposited` carries only `(account, totalDeposit)` — strictly less information than `balanceOf`; on-chain code cannot read events at all, so no event-count detector can be "unmaskable" on-chain | REFUTED (as a closure mechanism) | §5.2 |
| U-7-F3 | Per-policy accounting is incoherent over a shared per-paymaster deposit: `F_p + F_q = 2D` for two policies on one paymaster (live test 8); the assumed 1:1 topology is nowhere enforced | REFUTED (current architecture) / SPECIFIED fix | §6.1 |
| U-7-F4 | A direct deposit inflates the GATE-HOT withdrawal allowance by exactly `X`; a withdrawal can then leave the *attributable* float negative — the ledger claims more available funds than the attributable balance (live test 5) | REFUTED (Q7 answer: yes, it can) | §6.3 |
| U-7-F5 | The per-event dust rule (`H/100`) is evadable by splitting: 25 × 0.0004 ether = 0.01 ether, each below threshold, no pause (live test 6) | REFUTED (per-event reading) | §6.2 |
| U-7-F6 | "Masker cannot recover X" is false in shipped code: `withdrawFromEntryPoint(to, amount)` takes an arbitrary `to` (live test 7) | REFUTED (shipped code) | §6.4 |
| U-7-F7 | `rebaselineDeposit()` as specified launders unattributed funds into the ledger without re-running the funding gate — a funding-gate bypass primitive | NOT PROVEN (spec gap; new) | §6.5 |
| U-7-F8 | No B-FUND v2 mechanism exists anywhere: zero hits for `rebaselineDeposit` / `syncDeposits` / `maskedAtMost` / `Deposited` in `contracts/`, `scripts/`, `sdk/src/`, `app/src/` | PROVEN (as a negative) | §6.6 |
| U-7-F9 | Forced native transfers (selfdestruct → EntryPoint / → paymaster) change balances no ledger reads; selfdestruct → EntryPoint creates unattributed native surplus (live tests 3–4) | PROVEN | §4 |
| U-7-F10 | Two-sided validation check `−δ ≤ SHORT_obs ≤ H_halt` + ledger-based withdrawal gate (`min` of ledger/live allowances) + enforced 1:1 + gated rebaseline: specified closure candidate with a proven masking bound (§7.3) | SPECIFIED | §7–§8 |

## 2. Enumeration — every way the EntryPoint deposit can increase or decrease

`D = deposits[pm]` in the canonical StakeManager is a single `uint256` per account. There is exactly **one** function that increments it, and it is permissionless:

### 2.1 Increases (`D += v`)

| # | Path | Caller | Value | Ledger effect in shipped code |
|---|---|---|---|---|
| I-1 | `depositTo(pm)` — `StakeManager.sol:63-66` | **anyone, any amount, any account** | `msg.value` | **None.** No paymaster-side record, no event read by any contract. |
| I-2 | Plain native transfer to the EntryPoint (`receive()`, `StakeManager.sol:42-44`) | anyone | `msg.value` | Credits the **sender's** deposit, not the paymaster's (`D_pm` unchanged) — verified live (test 2). |
| I-3 | Selfdestruct → EntryPoint | anyone (via a contract they control) | contract balance | **None.** `balanceOf` unchanged for every account; the EntryPoint's raw native balance grows by the destructed amount while every `deposits[]` entry is unchanged — unattributed native surplus (live test 3). |
| I-4 | `depositToEntryPoint(amount)` — `GasPassPaymaster.sol:966-970` (paymaster-mediated) | `onlyOwner` | `amount` of the paymaster's native balance | **None in the paymaster either** — the shipped paymaster keeps no `E_p`/`N_p` ledger at all; the funding script verifies `depositAfter == depositBefore + fundAmount` (`scripts/FundPaymaster.s.sol:137-178`), which **fails** if a direct deposit lands between the two reads and **passes silently** if a direct deposit landed *before* `depositBefore` was read. The script cannot distinguish mediated from direct funds — the attribution problem at the ops layer. |

### 2.2 Decreases (`D −= v`)

| # | Path | Caller | Value | Ledger effect |
|---|---|---|---|---|
| D-1 | Per-op prefund debit + `actualGasCost` charge (`_validatePaymasterPrepayment`, `_postExecution`) | EntryPoint itself, during `handleOps` | `min(actualGasCost, prefund)` per op | Recorded only if `postOp` succeeds (settled costs); **unrecorded** if `postOp` reverts (O-E1). |
| D-2 | `withdrawFromEntryPoint(to, amount)` — `GasPassPaymaster.sol:974-979` | `onlyOwner` | `amount` | **Arbitrary `to`** (live test 7). No reservation/float check in shipped code (GATE-HOT is design-only). |
| D-3 | `withdrawStake` / `unlockStake` — `GasPassPaymaster.sol:1008-1015` → EntryPoint `withdrawStake` | `onlyOwner` | stake | Stake is outside the `D_p`/`F_p` accounting; a stake move never affects `F_p`. |
| D-4 | `withdrawNative` — `GasPassPaymaster.sol:1020-1026` (low-level `call` `:1022`) | `onlyOwner` | paymaster native balance `B` | Moves native held by the paymaster, not EntryPoint deposit. |

### 2.3 Adjacent buckets (must not be confused with `D`)

- Paymaster native balance `B` (`receive()` `:815`, anyone) — distinct from `D`; `depositToEntryPoint` forwards from `B`; `withdrawNative` moves `B` to an owner-chosen `to`.
- EntryPoint stake (`stakes[pm]`) — per-paymaster, keyed by `msg.sender`; nobody can stake *for* the paymaster except the paymaster.
- EntryPoint raw native balance — can exceed `Σ deposits[]` after selfdestruct (test 3); no ledger reads it.

## 3. Complete transition table (deposit-affecting transitions)

Full table is in the S2 draft §3 (19 transitions). Summary of the load-bearing rows:

| Caller | Target.function | Value movement | Ledger mutation (shipped) | Access control | Invariant before → after |
|---|---|---|---|---|---|
| Anyone | `EntryPoint.depositTo(pm)` | `+X` to `D` | **none** | permissionless | `F_p` unchanged; `D` up by `X` — attribution breaks |
| Anyone | `EntryPoint.receive()` (plain transfer) | `+X` to sender's deposit | none | permissionless | `D_pm` unchanged |
| Anyone (via selfdestruct) | EntryPoint balance | `+X` to raw balance | **none** | uninterceptionable | `balanceOf` unchanged for all; surplus unattributed |
| Owner | `Paymaster.depositToEntryPoint(amount)` | `B → D`, `+amount` | none (no ledger) | `onlyOwner` | `D` up; `F_p` unrecorded in shipped code |
| Owner | `Paymaster.withdrawFromEntryPoint(to, amount)` | `D → to`, `−amount` | none | `onlyOwner`, arbitrary `to` | `D` down; float can go negative vs attribution |
| EntryPoint | per-op prefund/charge in `handleOps` | `D −= min(actualGasCost, prefund)` | settled costs recorded iff `postOp` succeeds | protocol | `F_p` down by settled cost; unrecorded on `postOp` revert |
| Owner | `Paymaster.withdrawStake / unlockStake` | stake out | none in `F_p` | `onlyOwner` | `F_p` unaffected |
| Owner | `Paymaster.withdrawNative(to)` | `B → to` | none | `onlyOwner` (+ `nonReentrant`) | `B` down; `D` unaffected |

## 4. Forced native transfers and uninterceptionable balance changes (PROVEN)

- **Selfdestruct → EntryPoint (live test 3):** same-tx create+destruct +0.3 ether to the EntryPoint's raw balance; every `balanceOf` unchanged. The surplus is unattributed native that no ledger reads and no gate can see.
- **Selfdestruct → paymaster (live test 4):** +0.7 ether to `B`; `D` unchanged. Raises only the paymaster's native balance.
- **Plain transfer to the EntryPoint (live test 2):** 0.5 ether credits the **sender**, `D_pm` unchanged.
- **Zero-value `depositTo` (live test 10):** leaves `D` unchanged — noise, not a path.
- Consequence: no mechanism that reads only `deposits[pm]` can detect a selfdestruct surplus; any reconciliation must compare the EntryPoint's **raw native balance** against `Σ deposits[] + Σ stakes[]`, and even that cannot attribute the surplus to a policy. The surplus must be quarantined (never spendable) or the architecture must not depend on `D` equalling attributable funds.

## 5. The 8.5.4 P1 closer: the "count-based (unmaskable) detector" — REFUTED as specified

### 5.1 BX-15 is not a B-FUND item (category error — PROVEN by grep)

BX-15 (8.5.3B ATTACK_RESULTS §5) is the B-CAP-RESERVE **reservation-cap decrement set** — which reservation-cap decrements are complete. It has nothing to do with deposit attribution, `Deposited` events, or funding. The 8.5.4 VERDICT §4 closer (a) ("count-based (unmaskable) detector, blocked on BX-15 + test 16B") wires a reservation-cap item into a funding-closure claim. Category error, proven by grep: BX-15's definition never mentions deposits, `Deposited`, or funding.

### 5.2 Test 16B is not a B-FUND item (category error — PROVEN by the test matrix)

Test 16B (8.5.4 TEST_MATRIX §7) is a **validation-gas measurement** (validation worst ≤ 270,000 gas, 300k floor clears ≥10%). It measures gas, not deposits. It cannot block or unblock a funding detector.

### 5.3 An event-count detector cannot be "unmaskable" on-chain (PROVEN from the event signature + EVM semantics)

- `Deposited(account, totalDeposit)` carries **no sender and no per-deposit amount** — strictly less information than `balanceOf`. An on-chain detector counting `Deposited` events cannot distinguish one 10-ether deposit from ten 1-ether deposits, nor a mediated deposit from a direct one.
- EVM code **cannot read events at all**. Any "detector" that consumes events is necessarily off-chain (monitor/indexer), and an off-chain detector is maskable by definition — it can pause, alert, or reconcile, but it cannot prevent an on-chain spend in the same transaction. A count-based detector therefore cannot be "unmaskable" on-chain. The 8.5.4 wording must be struck (see §10, condition 5).

## 6. New analysis: where the current design actually breaks

### 6.1 U-7-F3 — The shared deposit makes per-policy attribution undefined (REFUTED for the current architecture)

Two ACTIVE, allowlisted policies on one paymaster, one 10-ether deposit → `F_p + F_q = 20 ether` claimed vs 10 real (live test 8). The assumed 1:1 topology (one paymaster per policy) is nowhere enforced: `createPolicy` (`GasPassRegistry.sol:342-356`) has **no paymaster-uniqueness check**, and the deposit is per-paymaster (`GasPassRegistry.sol:143, :335`). Per-policy attribution is undefined for a shared bucket. Any gate reading live `D` inherits the attribution error.

### 6.2 U-7-F5 — The dust rule is evadable by splitting; detection is not enforcement (REFUTED, per-event reading)

25 × 0.0004 ether (each < `H/100`) = 0.01 ether, no pause ever fires (live test 6). A per-event threshold is evadable by splitting; cumulative accounting is required. Detection (monitor alerts) is not enforcement (on-chain prevention).

### 6.3 U-7-F4 — The ledger claims more available funds than the attributable balance (Q7: YES — REFUTED)

A direct deposit inflates the GATE-HOT withdrawal allowance by exactly `X` (9.95937 → 10.95937 ether for X=1, live test 5). A gated withdrawal can then leave the *attributable* float at −0.95937 ether — the ledger claims more available funds than the attributable balance. **Q7 answer is YES, it can.** The masking bound ("masked ≤ deposited, 1:1, self-funded") bounds the *attacker's cost*, not the *sponsor's loss*.

### 6.4 U-7-F6 — "The masker cannot recover their X" is false in shipped code (REFUTED)

`withdrawFromEntryPoint(to, amount)` takes an arbitrary `to` — the attacker recovers exactly X (live test 7). The claim depends on unshipped GATE-HOT custody. CONDITIONAL PASS only if GATE-HOT custody ships.

### 6.5 U-7-F7 — `rebaselineDeposit()` as specified is a funding-gate bypass (NOT PROVEN — new spec gap)

`rebaselineDeposit()` as specified absorbs surplus into `D0` without re-running the funding gate — a funding-gate bypass primitive. Same gap for forced-native (`B` → `D`) conversion. Zero grep hits for `rebaselineDeposit`/`syncDeposits`/`maskedAtMost`/`Deposited` in `contracts/`/`scripts/`/`sdk/src/`/`app/src/` — none of B-FUND v2 exists (U-7-F8, PROVEN as a negative).

### 6.6 What the 8.5.4 design gets right (preserved)

- The masking 1:1 bound as a *bound* (attacker's cost), not as closure.
- Detect + reconcile as *mitigation* (monitor → pause → rebaseline), not enforcement.
- The two-sided check idea (lower side `−δ`) — developed into §7.1 here.
- The 1:1 topology as the *stated* assumption — now made an enforced requirement (§8.2) rather than an assumption.

## 7. Safe treatment — the enforceable mechanism (SPECIFIED, not implemented)

Full closure is **impossible within the current architecture** (proved in §8.1), but achievable under a changed one. Four parts, all SPECIFIED (design only):

### 7.1 Part 1 — Two-sided validation check (closes the spending half)

At validation (view, read-only): revert unless `−δ ≤ SHORT_obs ≤ H_halt`, where `SHORT_obs = E_p − A_p − prefund_current`. The **lower** half is the new part: a direct deposit makes `SHORT_obs` negative (`SHORT_obs = −X` after a direct deposit, live test 9); the lower-side check fires on 1 ether, passes on sub-dust. The lower side is the half of a comparison the design already computes. Live test 9 also measures the interleave bound: `59,088,361,804,104,706 wei ≈ 0.0591 ether`.

### 7.2 Part 2 — Ledger-based withdrawal gate (closes the withdrawal half)

Withdrawals are gated by `min(allow_ledger, allow_live)` — allowances never rest on unattributed live `D`. The ledger allowance is computed from the paymaster-mediated ledger only (`N_p`, `X_p`, `R_p`); the live allowance from `balanceOf`. The `min` means a direct deposit can never inflate what a withdrawal may take: it answers Q7 in the affirmative for the treated design (and in the negative for the current design, test 5).

### 7.3 Part 3 — Mathematical proof of the masking bound under Parts 1+2

With the two-sided check and the ledger gate, the masking bound is proven (S2 draft §7.3): gross masked drain `≤ c·H_halt/(c−δ) + c ≈ 0.0603 ether` at R1; net drain `≤ H` (the halt bound). The bound is on the *sponsor's loss*, not merely the attacker's cost — which is what makes it a closure-relevant bound rather than the 1:1 slogan. Test 9 checks the arithmetic instance (interleave bound ≈ 0.0591 ether). The bound depends on the B-DRAIN v2 counter maintenance (O-E1-adjacent) and on δ being measured (16B's proper role).

### 7.4 Part 4 — Gated reconciliation (rebaseline as a funding event)

`rebaselineDeposit()` is re-specified as a **funding event**: it re-runs the funding gate (defender params, cap/threshold/window validation, 1:1 check) and emits `DepositRebaselined` with the reconciled amounts. It cannot absorb surplus silently; any unattributed surplus above δ triggers the lower-side halt instead of being laundered into `D0`.

### 7.5 Implementation obligations for the §7 mechanism (all SPECIFIED)

S-1: two-sided check in validation (with δ measured by 16B). S-2: ledger-based `min` withdrawal gate. S-3: enforced 1:1 topology (or B-PM restatement). S-4: gated rebaseline. S-5: `min` gate reads live state at withdrawal time. S-6: interleave test F-U7-6 passes. S-7: falsification tests F-U7-1..F-U7-7 pass. None is implemented; none is measured.

### 7.6 Attack traces — before and after the §7 mechanism

- **Before (shipped code):** attacker `depositTo(pm, 1 ether)` → `D` 10 → 11 ether, no record, no pause (test 1) → owner (or attacker-controlled owner path) `withdrawFromEntryPoint(attacker, 1 ether)` → attacker recovers X (test 7) → attributable float −0.95937 ether after a gated withdrawal (test 5). Two policies share the deposit → `F_p + F_q = 20 ether` claimed vs 10 real (test 8). Dust-split 25 × 0.0004 ether → 0.01 ether unattributed, no pause (test 6).
- **After (§7 mechanism, specified):** direct deposit of 1 ether → next validation reverts `UnaccountedSurplus` (F-U7-1); withdrawal allowance unchanged by the direct deposit (F-U7-2, post-fix half of test 5); `createPolicy` on an already-bound paymaster reverts (F-U7-3); dust-split + interleaved revert-drains → total gross masked drain ≤ ≈0.0603 ether at R1 (F-U7-6); second policy binding to the same paymaster impossible under enforced 1:1 (F-U7-7 post-fix half). These are the falsification tests, SPECIFIED not built — the "after" traces are the mechanism's claims, not measured results.

## 8. Architecture — what closes U-7, and what cannot

### 8.1 The impossibility result (current architecture)

Full closure is **impossible** under per-policy accounting over a shared per-paymaster deposit with gates reading live `D`: attribution of a direct deposit to a policy is undefined (there is no policy index on a `depositTo` call, and `Deposited` carries no sender/amount); any gate reading live `D` inherits the error; any reconciliation that absorbs the surplus launders it. Proved by the §6.1/§6.3 counterexamples (tests 5 and 8). Bounded mitigation is the ceiling for this architecture.

### 8.2 Enforceable architecture (recommended): Option B-1:1 + two-sided + ledger-gate

One paymaster + one deposit per policy, **enforced** (not assumed): `createPolicy` reverts if the paymaster is already bound (F-U7-3); per-policy ledger (`N_p`, `X_p`, `R_p`, `D0_p`) maintained by the paymaster's own mediated paths only; two-sided validation check (§7.1); ledger-based `min` withdrawal gate (§7.2); gated rebaseline (§7.4). Under B-1:1 the attribution problem disappears (one deposit, one ledger, one policy per unit) and the §7.3 bound becomes a closure bound.

### 8.3 Alternative architecture: Option B-PM (paymaster-granularity accounting)

Keep multiple policies per paymaster but move the accounting to **paymaster granularity**: the ledger tracks the paymaster's total, not per-policy floats; per-policy caps are enforced as *spending limits* against the shared total, not as *funding claims*. Closure is achievable if Theorem B-2′ is updated accordingly (per-policy money independence is dropped as a claim; what is guaranteed is per-policy spend caps + total solvency). Weaker guarantee than B-1:1, but no deployment-topology change. SPECIFIED as an alternative, not recommended.

### 8.4 Architectures that do NOT close U-7 (rejected with reasons)

- **Detect + reconcile alone** (8.5.4 as delivered): mitigation, not closure — off-chain detection cannot prevent an on-chain spend in the same transaction; dust-splitting evades the per-event rule; rebaseline launders.
- **Event-count detector:** impossible on-chain (events unreadable by EVM code; `Deposited` carries too little information); maskable by construction.
- **SDK/frontend restrictions:** not on-chain enforcement; any EOA can call `depositTo` directly.
- **Documentation / runbook promises:** not enforcement.

## 9. Re-proof of the related invariants

| Invariant | Current architecture | Treated architecture (§7 + §8.2) |
|---|---|---|
| `F_p ≥ 0` | PROVEN (both architectures) | PROVEN |
| `F_p − R_p ≥ H_p` | PROVEN numerically; **REFUTED** as attribution (§6.3) | SPECIFIED (treated, §7.2) |
| `F_attr − R ≥ H` (attributed float) | **REFUTED** (current — test 5) | SPECIFIED (treated, §7.2) |
| `D − R ≥ H` | Same as `F − R ≥ H` | SPECIFIED |
| `E ≤ D`; `R ≤ E ≤ D` | PROVEN (both architectures) | PROVEN |
| Per-policy money independent | **REFUTED** (current, sharing reachable) | SPECIFIED (treated, §8.2) |
| Q7: ledger never claims more than the attributable balance | **REFUTED** (current — test 5) | SPECIFIED (treated, §7.2) |
| `U-8` (reverted ops vs attacker quota) | NOT PROVEN (open question, carried — untouched by this draft) | NOT PROVEN |

## 10. Reproducible tests

### 10.1 Harness (disposable, `/tmp` only)

- Location: `/tmp/u7-harness/` (`test/U7.t.sol`, `foundry.toml`, `remappings.txt`, `fixtures/entrypoint-v07-runtime.hex` — a read-only copy of the repo fixture, sha256-verified identical: `4dcad467095cd9af58006b270475ac7591c6946bca08552f6789727097b51eae`).
- Method: etches the REAL canonical EntryPoint v0.7.0 bytecode at `0x0000000071727De22E5E9d8BAf0edAc6f37da032` (codehash asserted in `setUp()`), deploys the REAL shipped `GasPassPaymaster` (+ registry, defender, stream, NFT), funds `10 ether` through the mediated path, creates + activates + allowlists TWO policies on the same paymaster. No repo file was modified; `git status` clean, HEAD `425d262`.
- Reproduce: `export PATH="$HOME/.foundry/bin:$PATH"; cd /tmp/u7-harness && forge test --match-contract U7Test -vv` (Foundry 1.10.1).

### 10.2 Results — 10/10 pass

| Test | What it proves | Result |
|---|---|---|
| `test_U7_directDepositToIsPermissionlessAndUnrecorded` | Attacker `depositTo(pm)` +1 ether; `D` 10→11 ether; paymaster emits no `DepositFunded`, no state change; no auto-pause | PASS |
| `test_U7_plainTransferToEntryPointCreditsSender` | Plain 0.5 ether to EP credits the sender, `D_pm` unchanged | PASS |
| `test_U7_selfdestructToEntryPointCreatesUnattributedSurplus` | Same-tx create+destruct +0.3 ether to EP balance; every `balanceOf` unchanged | PASS |
| `test_U7_selfdestructToPaymasterIncreasesNativeNotDeposit` | +0.7 ether to `B`; `D` unchanged | PASS |
| `test_U7_directDepositInflatesWithdrawalAllowance` | GATE-HOT allowance grows by exactly `X` (9.95937 → 10.95937 ether) | PASS |
| `test_U7_dustSplittingEvadesPerEventThreshold` | 25 × 0.0004 ether (< `H/100` each) = 0.01 ether, no pause at any step | PASS |
| `test_U7_shippedWithdrawRecoversDirectDepositToArbitraryAddress` | Owner `withdrawFromEntryPoint(attacker, 1 ether)` returns `X` to the attacker | PASS |
| `test_U7_sharedDepositDoubleCountsPerPolicyFloat` | Two ACTIVE allowlisted policies, one 10-ether deposit: `F_p + F_q = 20 ether > D` | PASS |
| `test_U7_twoSidedCheckDetectsDirectDeposit` | `SHORT_obs = −X` after direct deposit; lower-side check fires on 1 ether, passes on sub-dust; interleave bound `59,088,361,804,104,706 wei ≈ 0.0591 ether` | PASS |
| `test_U7_zeroValueDirectDepositIsNoise` | 0-value `depositTo` leaves `D` unchanged | PASS |

Coordinator independently re-ran: **10 passed, 0 failed**. Two harness bugs found and fixed during development (both the sergeant's, not the system's): an `E_p` baseline error in test 9 (used 0 instead of the design's 10-ether `D0`) and a hand-computed interleave constant (corrected to the contract-computed `59,088,361,804,104,706 wei`). Both fixes are recorded rather than hidden: the first run was 9/10, the final run is 10/10.

### 10.3 What the harness does NOT prove (honest scope)

- It does not test B-FUND v2 / B-DRAIN v2 / GATE-HOT as code — none of it exists. Tests 5, 8, 9 evaluate the *design's own definitions* (with `E = 0` where shipped code has no ledger, and `E = D0 = 10 ether` where the design's baseline applies); they are demonstrations of the design's arithmetic and of shipped-code behaviour, labelled as such in the test comments.
- It does not execute a real `handleOps` drain (that is O-E1's territory); the masking analysis in §7.3 is a proof about `SHORT_obs` sequences, with test 9 checking only its arithmetic instance.
- The post-fix tests (S-1..S-7, §7.5) are specified, not built — they require the B implementation, which is not authorised in this phase.

### 10.4 Falsification tests still to build (for the implementation phase)

- F-U7-1: direct deposit `> δ` → next validation reverts `UnaccountedSurplus` (S-1).
- F-U7-2: direct deposit `X` → withdrawal allowance unchanged (post-fix version of harness test 5) (S-2).
- F-U7-3: `createPolicy` with an already-bound paymaster reverts (S-3, option A).
- F-U7-4: direct deposit to a miswired unit → validation reverts (F-8, preserved — U-6).
- F-U7-5: rebaseline with incoherent defender params reverts; rebaseline emits `DepositRebaselined` (S-4).
- F-U7-6: dust-split deposits + interleaved revert-drains → total gross masked drain `≤ ≈0.0603 ether` at R1 (§7.3(c)) (S-1, end-to-end).
- F-U7-7: two policies, one paymaster (pre-fix) → `F_p + F_q > D` demonstrated; post-fix (1:1 enforced) the second binding is impossible (harness test 8 is the pre-fix half).

## 11. Per-finding records (summary; full records in S2 draft §11)

| ID | Original failure | Root cause | Fix (status) | Residual risk |
|---|---|---|---|---|
| U-7-F1 | Closer (a) blocked on BX-15 + 16B | Category error: BX-15 is a reservation-cap set, 16B a gas measurement | Strike closer (a) wording (SPECIFIED) | None once struck |
| U-7-F2 | Event-count detector "unmaskable" | `Deposited` lacks sender/amount; EVM cannot read events | No on-chain event detector possible; use lower-side check (§7.1) | Off-chain detection remains monitor-only |
| U-7-F3 | Shared deposit double-count | No paymaster-uniqueness enforcement; deposit per-paymaster | Enforced 1:1 (SPECIFIED, §8.2) | Pre-fix deployments remain shared |
| U-7-F4 | Direct deposit inflates allowance (Q7: yes) | Gate reads live `D` | Ledger-based `min` gate (SPECIFIED, §7.2) | Until gate ships, allowance inflates 1:1 |
| U-7-F5 | Dust-splitting evades per-event rule | Per-event threshold, no cumulative accounting | Cumulative lower-side check (SPECIFIED, §7.1) | δ must be measured (16B) |
| U-7-F6 | Masker recovers X via arbitrary `to` | `withdrawFromEntryPoint(to, amount)` unrestricted | GATE-HOT custody (CONDITIONAL PASS only if ships) | Shipped code allows arbitrary `to` today |
| U-7-F7 | `rebaselineDeposit()` launders surplus | Absorbs surplus without funding-gate re-run | Rebaseline as funding event (SPECIFIED, §7.4) | Function does not exist; spec gap until written |
| U-7-F8 | No B-FUND v2 exists | Design-only mechanisms, zero code hits | Implementation required (not authorised here) | All B-FUND claims are paper until shipped |
| U-7-F9 | Forced transfers create unattributed surplus | Selfdestruct / plain transfer uninterceptionable | Quarantine surplus; never spendable (SPECIFIED) | Raw-balance vs deposits reconciliation is off-chain |
| U-7-F10 | Closure candidate specified | — | §7 package (SPECIFIED); bound proven (§7.3) | Unimplemented, unmeasured; depends on O-E1 counters |

## 12. Status table (all U-7-related items)

| Item | Claim | Status |
|---|---|---|
| U-1 | Rejection impossible | PROVEN |
| U-2 | Quarantine impossible | PROVEN |
| U-3 | Detect (monitor alerts on `Deposited`) | CONDITIONAL PASS (monitor must be built/run; notification only after §7) |
| U-4 | Reconcile (pause → rebaseline → unpause) | CONDITIONAL PASS as mitigation; **NOT PROVEN** as enforcement (dust-splitting, §6.2; laundering gap, §6.5) |
| U-5 | Masking bounded 1:1, self-funded | CONDITIONAL PASS as a bound (depends on unshipped custody, §6.4); **REFUTED** as closure |
| U-6 | B-FUND as sponsoring property (miswired unit cannot spend) | CONDITIONAL PASS (checks must ship) |
| U-7 | **Full closure** | **NOT PROVEN** (this draft) |
| U-7a | Count-based detector closes B-FUND (closer (a)) | **REFUTED as specified** |
| U-7b | Closure achievable within the current architecture | **REFUTED** |
| U-8 | Reverted ops vs attacker quota | NOT PROVEN (open question, carried — untouched by this draft) |
| I-W1 | `F − R ≥ H` preserved (live reading) | PROVEN numerically; **REFUTED** as attribution (§6.3) |
| I-W1-attr | `F_attr − R ≥ H` preserved | **REFUTED** (current) / **SPECIFIED** (treated, §7.2) |
| I-W2 | `D − R ≥ H` preserved | Same as I-W1 |
| I-W3/I-W4/I-W6 | `F ≥ 0`; `E ≤ D`; `R ≤ E ≤ D` | PROVEN (both architectures) |
| Cross-policy | Per-policy money independent | **REFUTED** (current, sharing reachable) / **SPECIFIED** (treated, §8) |
| Q7 | Ledger never claims more than the attributable balance | **REFUTED** (current — test 5) / **SPECIFIED** (treated, §7.2) |
| §7 mechanism (S-1..S-7) | Two-sided check + ledger gate + 1:1 + gated rebaseline | **SPECIFIED** (design only; masking bound PROVEN in §7.3) |
| F-U7-1..F-U7-7 | Falsification tests for the §7 mechanism | **SPECIFIED** (not built; harness tests 1, 5–9 are the pre-fix halves) |

## 13. Conditions for revisiting the verdict

U-7 can be marked PROVEN only when **all** of the following hold: (1) S-1..S-7 are implemented on the shipping binary; (2) F-U7-1..F-U7-7 pass (including the post-fix halves of harness tests 5 and 8, and the end-to-end interleave test F-U7-6); (3) test 16B measures the validation worst *including* the lower-side check and the floor still clears; (4) the 1:1 enforcement (or the B-PM restatement, with Theorem B-2′ updated accordingly) is in force; (5) the VERDICT.md §4 closer (a) wording is struck and replaced. Until then, the honest posture is the 8.5.4 one, stated more sharply: **bounded mitigation, not closure — and the bound that matters for the sponsor's money is the §7.3 bound, not the 1:1 slogan.**

**No implementation is authorised by this draft. No contract, SDK, script, test, or deployment file in the repo was modified. No deployment, live transaction, Mainnet interaction, private key, seed phrase, PHRS, or paid service was used. Budget $0. Harness disposable in `/tmp/u7-harness/`; draft at `/tmp/855-drafts/S2_U7.md`.**

## Final verdict

# U-7: NOT PROVEN
