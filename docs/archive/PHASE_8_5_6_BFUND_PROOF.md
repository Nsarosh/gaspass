# Phase 8.5.6 — Sergeant 2: B-FUND and Value-Out Accounting Proof

**Scope:** `~/workspace/pharos-gaspass/`, HEAD `7275456` (8.5.5; `contracts/`
byte-identical to `e6c549d`).
**Question:** does every deposit, funding, and withdrawal path preserve the
accounting invariants — and can a direct EntryPoint deposit be used to spend
money the sponsor did not fund through the paymaster (B-FUND)?
**Method:** enumerated every value path from shipped code + canonical
EntryPoint v0.7.0 source; drove 36 adversarial Foundry tests
(`/tmp/s856-s2/tests/S856S2.t.sol` + `tests/TN10.t.sol`, 36 passed,
0 failed); re-verified the 8.5.4 design's `E_p` definitions against shipped
code.
**Verdict: U-7 (B-FUND full closure) NOT PROVEN — and the gap is wider than
the 8.5.4 design states. B-FUND v2 as a mitigation is NOT PROVEN. The
GATE-HOT withdrawal gate is NOT PROVEN. Per-path money conservation is
PROVEN. Per-policy isolation of funds is REFUTED. Full closure within the
current architecture is REFUTED (8.5.5, adopted — §6.1/§6.3 counterexamples).
One thing is PROVEN: the masking bound under the specified §7 treatment
(gross ≤ ~0.0603 ether at R1, net ≤ H).**
**Status:** DESIGN ONLY. No production contract, test, or SDK file modified.
This revision incorporates Phase 8.5.5 (commit `7275456`,
`PHASE_8_5_5_U7_CLOSURE.md`, 10/10 harness tests) as primary input
alongside the 8.5.4 re-audit; it does not re-derive what 8.5.5 already
proved or refuted.

## 0. Notation (all quantities per paymaster, NOT per policy)

Shipped code has no per-policy deposit. The design's `D_p` is, in shipped
code, the paymaster's single shared EntryPoint deposit `D` (S2-N2, TESTED:
two policies share one deposit). All quantities below are therefore stated
per paymaster unless noted.

| Symbol | Meaning | Where it lives |
|---|---|---|
| `D` | EntryPoint deposit of the paymaster | `StakeManager.deposits[pm]`; read via `entryPoint.balanceOf(pm)` / `paymaster.getDeposit()` |
| `St` | EntryPoint stake of the paymaster | `StakeManager.deposits[pm].stake` |
| `B` | Paymaster native balance (PHRS held directly) | `address(pm).balance`; in via `receive()`, out via `withdrawNative` |
| `S` | Settled spends recorded in the registry (`_policySpent`, `_totalSpent`) and defender (`_totalSpent`) | `GasPassRegistry.sol:755-761`; `SelfDefendingController.sol:482-492` |
| `R` | Committed reservations | `SponsorshipReservation._reservedByPolicy` |
| `F_tracked` | Owner-recorded funding (deposits made via `depositToEntryPoint`) | **DOES NOT EXIST** — proposed in §5 |
| `E_p` | "Escrow" / "expected deposit" | **INCOHERENT — see §1** |
| `SHORT_p` / `SHORT_obs` | Reverted-charge counters / derived difference | **DO NOT EXIST as specified** (S3-N2) |

## 1. `E_p` is still defined twice, incompatibly (S3-N1 — confirmed, NOT fixed)

The 8.5.4 design defines `E_p` in two incompatible ways, and 8.5.5 has not
fixed this (no 8.5.5 reports exist at the time of writing; this section
verifies the 8.5.4 text against shipped code):

- **Definition 1 (ACCOUNTING_MODEL.md §2.2):** `E_p = D0_p + N_p − X_p`
  (total funded minus recorded settled charges = the *expected deposit*).
  Under this definition, at funding `E_p = D` (or `2·D` if `D0_p` is the
  post-funding snapshot and `N_p` double-counts it), so the float
  `F_p = D_p − E_p` is `0` or negative — violating D-1 at funding, and
  making GATE-HOT precondition (0) `F_p − R_p ≥ H_p` unsatisfiable.
  Under the escrow reading, `SHORT_obs = E_p − A_p − prefund` is `≤ 0`
  always, so the DrainHalt can never fire (B-DRAIN v2 vacuous).
- **Definition 2 (ACCOUNTING_MODEL.md §1/§4):** `E_p` is the *escrow set
  aside*, the quantity the float `F_p = D_p − E_p` is measured against
  (GATE-HOT (0)/(1)/(2), I-W4 `E_p ≤ D_p`, I-W6 `R_p ≤ E_p ≤ D_p`).
- **Neither definition has any code.** Grep for `D0_p`, `N_p`, `X_p`,
  `SHORT_p`, `maskedAtMost_p`, `rebaselineDeposit()`, `resetCap()`,
  `D_ref`, `feeCeiling` in `contracts/` returns **zero hits** (S2 §1.2,
  re-verified). Every B-FUND v2 state variable and function is new code.

**Consequence:** until one consistent definition of `E_p` is stated with a
funding-time escrow credit, **neither B-DRAIN v2's halt nor GATE-HOT's gate
can be evaluated**. Any proof obligation that manipulates `E_p` (D-1, D-3,
W-1–W-12, I-W1–I-W8) is NOT PROVEN as a system property. This is a root
cause, not a gap: the design must pick one definition and state the
funding-time transition (T-01 lists no `E_p` change at funding).

## 2. Funding paths (value IN) — complete enumeration

| # | Path | Caller authority | Ledger update | Evidence |
|---|---|---|---|---|
| IN-1 | `entryPoint.depositTo(pm)` — direct, permissionless | **Anyone**, any amount | **NONE** (no paymaster/registry/defender callback exists; `Deposited` event only) | `StakeManager.sol:63-66` (verified); TESTED — `test_BFUND_directDepositToBypassesEveryLedger` (2 ether in, all ledgers still 0) |
| IN-2 | Plain ETH transfer to the EntryPoint | Anyone | Credits the **sender's own** deposit, not `pm`'s (unless sender is `pm`) | `StakeManager.sol:42-44` `receive()` → `depositTo(msg.sender)` (verified) |
| IN-3 | Plain ETH transfer to the paymaster (`receive()`) | Anyone | **NONE** — lands in `B`, emits no `Deposited` event, invisible to `SHORT_obs` (reads deposit only) | `GasPassPaymaster.sol:815` (empty `receive()`); TESTED — `test_BFUND_plainTransferLandsInNativeBalanceNotDeposit` |
| IN-4 | `paymaster.depositToEntryPoint(amount)` | `onlyOwner`; draws `amount` from `B` (contract balance, `{value: amount}` — the function is non-payable) | **NONE** (no ledger is written; the event `DepositFunded` is the only record) | `GasPassPaymaster.sol:966-972`; TESTED — `test_BFUND_nativeBalanceConvertsToDepositViaOwnerOnly` (incl. non-owner revert) |
| IN-5 | `paymaster.addStake{value}(delay)` | `onlyOwner`; `msg.value ≥ 0.1 ether`, delay `≥ 3600` | **NONE** in any GasPass ledger; moves `B` → `St` | `GasPassPaymaster.sol:996-1006`; `StakeManager.sol:73-79` (non-decreasing delay enforced); TESTED |
| IN-6 | Settlement refunds (`_incrementDeposit`) | EntryPoint only (post-settlement refund of unused prefund) | Refund goes to the paymaster's deposit; no GasPass ledger records it | `EntryPoint.sol` `_postExecution` (`:730-747` refund branch) |
| IN-7 | `handleOps` with `msg.value` | Bundler (payable `handleOps`) | Value sent with `handleOps` is NOT credited to any deposit (it stays in the EntryPoint balance) | `IEntryPointV07.sol:171`; canonical `EntryPoint.sol:174` |
| IN-8 | Selfdestruct → EntryPoint | Anyone (via a contract they control) | **NONE.** `balanceOf` unchanged for every account; the EntryPoint's raw native balance grows while every `deposits[]` entry is unchanged — unattributed native surplus | 8.5.5 U-7 test 3 (PROVEN, live): same-tx create+destruct +0.3 ether to the EntryPoint's raw balance; every `balanceOf` unchanged |
| IN-9 | Selfdestruct → paymaster | Anyone (via a contract they control) | **NONE.** `B` grows; `D` unchanged | 8.5.5 U-7 test 4 (PROVEN, live): +0.7 ether to `B`; `D` unchanged |
| IN-10 | Plain native transfer to the paymaster's `receive()` (forced inflow) | Anyone | **NONE** — same as IN-3, listed separately because 8.5.5 test 10 proves it as the forced-transfer primitive | 8.5.5 U-7 test 10 (PROVEN, live) |

**Theorem (funding, PROVEN):** the only paths that increase `D` are IN-1,
IN-4, and IN-6. IN-1 is permissionless and unrecorded. Therefore **any
invariant of the form "D equals recorded funding" is false in shipped code,
and no on-chain mechanism can make it true** — the EntryPoint cannot be
made to reject IN-1 or to notify the paymaster (U-1/U-2, verified from
canonical source: `depositTo` is a single-uint increment + event, no
callback, no sender tag). **Addition from 8.5.5 (U-7-F9):** no mechanism
that reads only `deposits[pm]` can detect a selfdestruct surplus (IN-8);
any reconciliation must compare the EntryPoint's **raw native balance**
against `Σ deposits[] + Σ stakes[]`, and even that cannot attribute the
surplus to a policy. The surplus must be quarantined (never spendable) or
the architecture must not depend on `D` equalling attributable funds.

## 3. Value-out paths (complete enumeration)

| # | Path | Caller authority | Amount bound | Money conservation | Evidence |
|---|---|---|---|---|---|
| OUT-1 | `paymaster.withdrawFromEntryPoint(to, amount)` → `entryPoint.withdrawTo(to, amount)` | `onlyOwner` | None in code (any `amount ≤ D`); `to` arbitrary (only zero-check) | PROVEN: `D -= amount`, `to += amount` (EntryPoint `withdrawTo` keys on `msg.sender` = paymaster) | `GasPassPaymaster.sol:974-981`; `StakeManager.sol:134-145`; TESTED |
| OUT-2 | `paymaster.withdrawStake(to)` → `entryPoint.withdrawStake(to)` | `onlyOwner` | **Whole stake** (no `amount` parameter); `to` arbitrary | PROVEN: `St -= whole`, `to += whole` | `GasPassPaymaster.sol:1013-1018`; `StakeManager.sol:112-127`; TESTED |
| OUT-3 | `paymaster.withdrawNative(to, amount)` → `to.call{value: amount}("")` | `onlyOwner` | None in code (any `amount ≤ B`); `to` arbitrary; **only raw `.call{value:}` in the repo** | PROVEN: `B -= amount`, `to += amount` (reverts if the call fails) | `GasPassPaymaster.sol:1020-1028`; TESTED |
| OUT-4 | Settlement charges (incl. reverted-`postOp` charges) | EntryPoint (`_postExecution`) | `actualGasCost` + 10% unused-gas penalty, capped at prefund | PROVEN: `D -= charge`; the charge pays the bundler (`_compensate`, beneficiary) or burns as gas — never the operator (B-18). Reverted-`postOp` charge is permanent (nonce consumed, no retry of `postOp`) | `EntryPoint.sol:685-752` (verified: `postOp` skipped in `postOpReverted` mode, `:704-706`; charge capped at prefund, `:733-736`); TESTED at paymaster level (`postOp` idempotency + caller gate) |
| OUT-5 | Low-prefund charge (`INNER_REVERT_LOW_PREFUND`) | EntryPoint | **Full prefund consumed**; no `postOp`, no settlement bookkeeping | PROVEN: `D -= prefund`, no ledger moves, reservation stranded | `EntryPoint.sol:127-133`, `:730-747` (verified) |
| OUT-6 | `entryPoint.withdrawTo` / `withdrawStake` called DIRECTLY by anyone | Caller = the account itself | Only the caller's own deposit/stake (`msg.sender` keying) | PROVEN: no cross-account movement possible (CH-5, CLOSED) | `StakeManager.sol:112-145` (verified) |
| OUT-7 | `_compensate` (bundler payment) | EntryPoint (`handleOps`) | `collected` → `beneficiary` | PROVEN: `D`-funded charges flow to the bundler; **an attacker who is their own bundler recovers part of reverted-`postOp` charges** (S2-N12 — the 1:1 masking bound is a statement about the deposit balance, not about the attacker's net P&L) | `EntryPoint.sol:63`, `:174-208` (verified) |
| OUT-8 | `withdrawEscrow` / `creditEscrowFromFloat` / `drainToSponsor` | — | — | **DO NOT EXIST** in shipped code (zero hits in `contracts/`) | TESTED — `test_VALUEOUT_withdrawEscrowDoesNotExist` (call reverts: no such function) |

**Theorem (value-out conservation, PROVEN):** for every shipped value-out
path OUT-1–OUT-7, the amount leaving (`D`/`St`/`B`) equals exactly the
amount delivered to the recipient (or burned as gas / paid to the bundler).
No path creates or destroys value except gas burn. **No path is gated by
any float, cap, or ledger in shipped code** — OUT-1/OUT-2/OUT-3 are gated
only by `onlyOwner` + `nonReentrant` (OUT-2 lacks even `nonReentrant`).

## 4. Required inequalities — status per transition

Let `H` be the float target (design: `H_p = 0.0406286 ether`, computed from
nonexistent inputs — see §6), `R` reservations, `S` settled spends.

| Inequality | Meaning | Status |
|---|---|---|
| `D ≥ 0`, `St ≥ 0`, `B ≥ 0` | Balances never negative (Solidity checked arithmetic + EntryPoint accounting) | PROVEN (code + EntryPoint source) |
| `D = F_tracked + X_direct − S_settled − W_withdrawn` (funding identity) | Deposit equals recorded funding + direct deposits − settled charges − withdrawals | **NOT PROVEN — unstatable**: `F_tracked`, `X_direct`, `W_withdrawn` do not exist as state; IN-1/IN-3 are unrecorded by construction |
| `F_p = D − E_p ≥ H` (float preserved) | GATE-HOT precondition (0) | **NOT PROVEN**: `E_p` incoherent (§1); settlement charges (OUT-4/OUT-5) are value-out moves the gate does not gate, so the invariant as stated is false unless "value-out" is silently restricted to discretionary withdrawals |
| `R ≤ E_p ≤ D` (I-W6) | Reservations covered by escrow, escrow covered by deposit | **REFUTED**: under B-SLIM `E_p ≡ 0` (design's own D-S4), so any live reservation violates it; `reserve()` performs no deposit/`E_p` check (verified `SponsorshipReservation.sol:490-560`); TESTED — `R = 0.1 ether` with `D = 0` (`test_B11_reserveSucceedsWithZeroDeposit`) |
| `SHORT_obs ≤ H_halt` (DRAIN-BOUND halt) | Halt before unaccounted outflow exceeds the bound | **NOT PROVEN**: `SHORT_obs` is polluted by legitimate withdrawals (OUT-1: `D` falls, `E_p` unchanged), escrow credits, low-prefund charges (OUT-5), settle leaks (CH-15), minus direct deposits (IN-1) — S3-N2. A legitimate gated withdrawal inflates `SHORT_obs` toward `H_halt` and can false-halt the policy. No halt check exists in shipped code (grep `SHORT`/`Halt` in `GasPassPaymaster.sol` = only the defender-halt check) |
| `D == 0 ⟹ R == 0` (B-11) | No reservations against an empty deposit | **REFUTED** (see I-W6 row; TESTED) |
| `amount ≤ E_p − R_p` (GATE-HOT (2)) | Escrow withdrawal bounded by free escrow | **NOT PROVEN / unexecutable**: `withdrawEscrow` does not exist (OUT-8); under B-SLIM `E_p ≡ 0` admits no positive amount |
| Stake gate "(0)+(1) on stake-adjusted float" (T-56) | Stake withdrawal bounded by float | **REFUTED as specified**: stake is not in `F_p`; shipped withdrawal is whole-stake with no amount parameter, so an amount-based gate has nothing to bound (S2-N3) |
| Native gate "(0)+(1) on native-adjusted float" (T-57) | Native withdrawal bounded by float | **REFUTED as specified**: "native-adjusted float" is never defined; the §4.3 form contradicts P-16 ("custody + balance only") (S2-N4) |
| `D_p` per policy (one-paymaster-per-policy) | Each policy has its own deposit | **REFUTED**: no uniqueness check in `createPolicy` (`GasPassRegistry.sol:342`); the paymaster's own comment calls it "this paymaster's **shared** EntryPoint deposit"; the deploy script deploys ONE paymaster (`DeployGasPass.s.sol:290`); TESTED — two policies share one 10 ether deposit; **8.5.5 U-7 test 8 (PROVEN, live): two ACTIVE allowlisted policies, one 10-ether deposit → `F_p + F_q = 20 ether` claimed vs 10 real** |
| `F_attr − R ≥ H` (attributed float) | Attributed float covers reservations + float target | **REFUTED (current architecture — 8.5.5 U-7 test 5, PROVEN live): a direct deposit inflates the GATE-HOT withdrawal allowance by exactly `X` (9.95937 → 10.95937 ether for X = 1); a gated withdrawal can then leave the *attributable* float at −0.95937 ether. Q7 answer is YES, the ledger can claim more than the attributable balance.** / SPECIFIED under the §7 treatment (§6) |
| Q7: ledger never claims more than the attributable balance | — | **REFUTED (current — test 5)** / SPECIFIED (treated, §6) |

## 5. B-FUND: what is true, what is not, and the honest restatement

**PROVEN:**
- (U-1) Rejection impossible: `depositTo` is permissionless
  (`StakeManager.sol:63`).
- (U-2) Quarantine impossible: `depositTo` is a single-uint increment +
  event, no callback, no sender tag (`StakeManager.sol:63-66`).
- (B-1/B-2) EntryPoint withdrawals key on `msg.sender`: only the paymaster
  moves its own `D`/`St` (CH-5, CLOSED).
- (D-S5) The EntryPoint requires a non-decreasing unstake delay
  (`StakeManager.sol:73-79`), so `addStake` cannot shorten an existing
  delay.
- Money conservation per path (§3, OUT-1–OUT-7).

**NOT PROVEN (and the gap is wider than 8.5.4 states):**
- (U-3/U-4) Detection + reconcile: the detector's central function
  `rebaselineDeposit()` does not exist and its state transitions are
  undefined (does it clear `SHORT_p`? update `D_ref`? recompute `C_p`?
  — S2-N13). A direct deposit absorbed into `D0_p` **inflates the cap
  `C_p` by the deposited amount** (cap inflation by the attacker,
  unanalysed). Sub-threshold masking (repeated deposits below `H_p`/100)
  is undetected BY DESIGN — no recording mechanism exists below the
  threshold (S2-N15). **8.5.5 U-7 test 6 (PROVEN, live): 25 × 0.0004 ether
  (each < `H/100`) = 0.01 ether, no pause ever fires — the per-event dust
  rule is evadable by splitting; cumulative accounting is required.**
  Reconcile requires `R_p == 0`, blockable forever via chained
  self-reservations (`reserve` is callable by any user for themselves, TTL
  3600, no cap on distinct users). **8.5.5 U-7-F7 (new spec gap):
  `rebaselineDeposit()` as specified launders unattributed funds into the
  ledger without re-running the funding gate — a funding-gate bypass
  primitive.** Zero hits for `rebaselineDeposit` / `syncDeposits` /
  `maskedAtMost` / `Deposited` in `contracts/`, `scripts/`, `sdk/src/`,
  `app/src/` — none of B-FUND v2 exists anywhere (U-7-F8, PROVEN as a
  negative).
- (U-5) Masking bounded 1:1: true as a statement about the deposit balance,
  NOT as a statement about the attacker's net cost — the attacker-as-bundler
  recovers part of reverted-`postOp` charges via `_compensate` (S2-N12).
  "Economically inert" is NOT PROVEN. **8.5.5 U-7-F6 (PROVEN, live test 7):
  "the masker cannot recover their X" is FALSE in shipped code —
  `withdrawFromEntryPoint(to, amount)` takes an arbitrary `to` and the
  attacker recovers exactly X. CONDITIONAL PASS only if GATE-HOT custody
  ships.**
- (U-6) Sponsoring property: the validation checks it rests on do not exist
  — defender-zero does NOT revert (validation skips defender checks when
  zero, `GasPassPaymaster.sol:1283`); no timelock exists; no escrow ledger
  exists. The only one of the four checks that exists is the allowlist, and
  in the F-2 scenario the owner IS the attacker, so the attacker allowlists
  their own policy (S2-N9).
- (U-7) Full closure: NOT PROVEN (agreed with the design, for the wider
  reasons above). **8.5.5 additionally REFUTES full closure within the
  current architecture (U-7b): per-policy accounting over a shared
  per-paymaster deposit cannot attribute a direct deposit, and any gate
  reading live `D` inherits the attribution error (tests 5 and 8).**
- **(U-7a) The 8.5.4 P1 closer — the "count-based (unmaskable) detector",
  blocked on BX-15 + test 16B — is REFUTED as specified (8.5.5 §5):**
  BX-15 is the B-CAP-RESERVE reservation-cap decrement set (category
  error — it never mentions deposits, `Deposited`, or funding); test 16B is
  a validation-gas measurement (it measures gas, not deposits); and an
  event-count detector cannot be "unmaskable" on-chain — `Deposited`
  carries only `(account, totalDeposit)`, strictly less information than
  `balanceOf` (no sender, no per-deposit amount), and EVM code cannot read
  events at all. The 8.5.4 closer-(a) wording must be struck.

**Honest restatement of B-FUND (replaces B-FUND v2 as a claim):**
> A direct EntryPoint deposit is unaccounted money that increases the
> paymaster's spendable deposit with no on-chain record. In shipped code
> there is NO mechanism that prevents it from buying sponsored ops, NO
> mechanism that detects it below an arbitrary dust threshold, and NO
> mechanism that reconciles it while reservations are live. The 1:1 masking
> bound limits the attacker's deposit-balance cost, not their net cost.
> The property "only owner-recorded funding can buy sponsored ops" is
> achievable ONLY by the funding-ledger design in §6, and even that does not
> close the owner-attacker case, which requires timelocked ownership (which
> does not exist).

## 6. Root-cause remediation design (SPECIFIED, not proven)

The root cause is not "direct deposits exist" (they cannot be prevented —
U-1/U-2) but "the paymaster cannot distinguish its deposit's provenance
on-chain, so unaccounted money is spendable". The remediation adopted here
is 8.5.5's §7 enforceable treatment (SPECIFIED, not built), with this
phase's funding ledger as its ledger half. Four parts, all SPECIFIED:

### 6.1 Part 1 — Two-sided validation check (closes the spending half)

At validation (view, read-only): revert unless `−δ ≤ SHORT_obs ≤ H_halt`,
where `SHORT_obs = E_p − A_p − prefund_current`. The **lower** half is the
new part: a direct deposit makes `SHORT_obs` negative (`SHORT_obs = −X`
after a direct deposit, 8.5.5 U-7 test 9); the lower-side check fires on 1
ether, passes on sub-dust. The lower side is the half of a comparison the
design already computes. Live test 9 also measures the interleave bound:
`59,088,361,804,104,706 wei ≈ 0.0591 ether`.

### 6.2 Part 2 — Ledger-based `min` withdrawal gate (closes the withdrawal half)

Withdrawals are gated by `min(allow_ledger, allow_live)` — allowances never
rest on unattributed live `D`. The ledger allowance is computed from the
paymaster-mediated ledger only (`N_p`, `X_p`, `R_p`); the live allowance
from `balanceOf`. The `min` means a direct deposit can never inflate what a
withdrawal may take: it answers Q7 in the affirmative for the treated
design (and in the negative for the current design, test 5). **This
phase's funding ledger (below) is the ledger this gate reads.**

### 6.3 Part 3 — Masking bound (PROVEN under Parts 1+2)

With the two-sided check and the ledger gate, the masking bound is proven
(8.5.5 U-7 §7.3): gross masked drain `≤ c·H_halt/(c−δ) + c ≈ 0.0603
ether` at R1; net drain `≤ H` (the halt bound). The bound is on the
*sponsor's loss*, not merely the attacker's cost — which is what makes it a
closure-relevant bound rather than the 1:1 slogan. Test 9 checks the
arithmetic instance (interleave bound ≈ 0.0591 ether). The bound depends on
the B-DRAIN v2 counter maintenance (O-E1-adjacent) and on δ being measured
(16B's proper role).

### 6.4 Part 4 — Gated reconciliation (rebaseline as a funding event)

`rebaselineDeposit()` is re-specified as a **funding event**: it re-runs
the funding gate (defender params, cap/threshold/window validation, 1:1
check) and emits `DepositRebaselined` with the reconciled amounts. It
cannot absorb surplus silently; any unattributed surplus above δ triggers
the lower-side halt instead of being laundered into `D0` (closing U-7-F7).

### 6.5 The funding ledger (this phase's contribution — the ledger Parts 1–2 read)

1. New state: `funded` (wei) — increased ONLY by `depositToEntryPoint`
   (owner-only, the one funding path the paymaster observes) and decreased
   ONLY by recorded settlement (`postOp`) and by gated withdrawals
   (`withdrawFromEntryPoint`, which must decrement `funded` by the same
   amount — otherwise a withdrawal followed by a re-deposit double-counts).
2. Validation rule (new check, step 0): `spent + worstCaseCost ≤ funded`.
   Direct deposits (IN-1) increase `D` but NOT `funded`, so they cannot buy
   sponsored ops — they sit above the spendable cap and are withdrawable by
   the owner via OUT-1 (owner custody is unchanged).
3. `postOp` increments `spent` by `settledCost` (base + stream portion);
   the increment must happen even when `recordSpend` try/catch fails
   (CH-14), i.e. in the paymaster's own storage, not via an external call.
4. Reverted-`postOp` charges (OUT-4) must ALSO increment `spent` — but the
   recorder cannot run inside the reverting `postOp` frame (S3-N2). The
   ledger must therefore be updated from the DERIVED quantity: validation
   reads `D` live and computes `unaccounted = funded − spent − (D − D_ref)`
   … this is exactly the `SHORT_obs` construction, and it inherits the
   S3-N2 pollution problem (legitimate withdrawals inflate it). The design
   must either (a) record withdrawals in `funded`/`spent` at withdrawal time
   (step 1 does this — OUT-1 decrements `funded`, so the derived quantity
   stays clean), or (b) prove the false-halt margin covers the pollution.
   Option (a) is the coherent one and is specified here.
5. **Limitation (stated plainly):** the funding ledger closes the
   THIRD-PARTY masking case only. In the F-2 owner-attacker case the owner
   calls `depositToEntryPoint` themselves and funds the ledger — the ledger
   cannot distinguish a legitimate owner top-up from an attacker owner
   top-up. That case requires ownership by a timelock (CH-22, nonexistent)
   plus the freeze. Do not cite the funding ledger as closing U-7.
6. **Ledger-shape prerequisite:** the funding ledger requires resolving
   O-F2 (B-LEDGER vs B-SLIM) and picking ONE definition of `E_p` (§1). If
   B-SLIM is chosen, `funded`/`spent` ARE the escrow ledger under a new
   name, and GATE-HOT must be restated over them; if B-LEDGER is chosen,
   the funding ledger must be reconciled with `E_p` by construction, not by
   assertion.
7. **Forced native surplus (IN-8/IN-9) is out of the ledger's reach:**
   selfdestruct surplus is invisible to every balance read the ledger
   uses; it must be quarantined (never spendable) as a separate rule, not
   folded into `funded`.

### 6.6 Withdrawal-gate replacement (SPECIFIED)

Replace GATE-HOT's single incoherent gate with per-path gates:

- OUT-1 (`withdrawFromEntryPoint`): custody (`to == sponsor(p)` derived
  live from the registry, not a parameter) + `amount ≤ D − funded_reserve`
  where `funded_reserve = funded − spent − R` + timelock + freeze while
  `D > 0` or `R > 0`. The `to` parameter is REMOVED (W-7, satisfiable as a
  signature change).
- OUT-2 (`withdrawStake`): timelock-only drain procedure; NO float gate
  (stake is not in `F_p` — S2-N3 resolved in favour of the §6 V-2 /
  P-15 form); add `nonReentrant` (shipped function lacks it).
- OUT-3 (`withdrawNative`): custody + `amount ≤ B` only (P-16 form;
  S2-N4 resolved in favour of P-16; the "native-adjusted float" is
  abandoned as undefined).
- OUT-4/OUT-5 (settlement charges): NOT gated (they are not discretionary);
  bounded by B-DRAIN v2, which remains NOT PROVEN (O-E1 + S3-N2).

## 7. Findings register (this document)

| ID | Finding | Status |
|---|---|---|
| S856-F1 | U-7 full closure NOT PROVEN; gap wider than 8.5.4 states (sub-threshold hole, reconcile blockable, cap inflation, bundler recovery) | NOT PROVEN |
| S856-F2 | B-FUND v2 as a mitigation NOT PROVEN (checks do not exist; `rebaselineDeposit()` undefined) | NOT PROVEN |
| S856-F3 | `E_p` defined twice incompatibly; no consistent definition; GATE-HOT unevaluatable until fixed | REFUTED (as a coherent definition) |
| S856-F4 | I-W6 / B-11 REFUTED: `R > 0` with `D == 0` reachable (TESTED) | REFUTED |
| S856-F5 | GATE-HOT NOT PROVEN: 2 of 6 functions nonexistent; stake/native gates contradictory (S2-N3/N4); float gate does not bind settlement charges | NOT PROVEN |
| S856-F6 | Per-policy deposit REFUTED: one shared deposit per paymaster (TESTED) | REFUTED |
| S856-F7 | Money conservation per value-out path PROVEN (OUT-1–OUT-8); no path gated by any float/cap/ledger in shipped code | PROVEN |
| S856-F8 | Masking 1:1 is a deposit-balance bound, not a net-cost bound (bundler recovery, S2-N12) | NOT PROVEN (as "economically inert") |
| S856-F9 | Funding-ledger remediation specified (§6.5) + 8.5.5 §7 treatment adopted (§6.1–§6.4: two-sided check, ledger `min` gate, gated rebaseline) — closes third-party masking only, NOT the owner-attacker case | SPECIFIED (design proposal, NOT proof) |
| S856-F10 | Withdrawal-gate replacement specified per path (§6.6) | SPECIFIED (design proposal, NOT proof) |
| S856-F11 | Full closure within the current architecture REFUTED (8.5.5 U-7b, adopted; tests 5 + 8) — attribution undefined for a shared bucket | REFUTED |
| S856-F12 | Count-based detector closer (a) REFUTED as specified (8.5.5 §5, adopted: BX-15/16B category errors; `Deposited` carries no sender/amount; EVM cannot read events) | REFUTED |
| S856-F13 | Masking bound PROVEN under the §7 treatment (8.5.5 §7.3, adopted: gross ≤ ~0.0603 ether at R1, net ≤ H; interleave 0.0591 ether, test 9) | PROVEN (as a bound under the specified treatment) |
| S856-F14 | Dust-splitting evades the per-event rule (8.5.5 test 6, PROVEN live: 25 × 0.0004 ether, no pause); "masker cannot recover X" FALSE in shipped code (test 7, arbitrary `to`) | REFUTED (per-event rule) / REFUTED (recovery claim, shipped code) |
| S856-F15 | Forced native transfers create unattributed surplus invisible to every deposit read (8.5.5 tests 3–4, PROVEN live: selfdestruct → EntryPoint +0.3 ether, → paymaster +0.7 ether) | PROVEN |
| S856-F16 | `rebaselineDeposit()` as specified launders surplus (8.5.5 U-7-F7); re-specified as a funding event in §6.4 | NOT PROVEN (spec gap) / SPECIFIED (fix) |
