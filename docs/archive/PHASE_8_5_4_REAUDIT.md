# Phase 8.5.4 — Independent Adversarial Re-Audit (FINAL)

**Role:** Independent adversarial re-audit. NOT part of the 8.5.4 design team.
**Target:** Phase 8.5.4 Option B P0 Design Revision, commit `425d262` (10 docs, 3,035 lines),
against the shipped contracts at HEAD `d7129ac` and the 8.5.3-B re-audit, commit `d7129ac`.
**Method:** Coordinator + 3 sergeants, each on a separate part (attack order per VERDICT.md §6:
O-E1, U-7, B2-9 first, then conditional items and measurements). Read-only audit, except
disposable test harnesses rebuilt in `/tmp` only. No Solidity implementation changes, no
deployment, no broadcast, no private keys, no wallet, no PHRS, no Mainnet. Budget $0.
Foundry 1.10.1, solc 0.8.24, Cancun. Canonical EntryPoint v0.7.0 verified from source
(`sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol`,
`StakeManager.sol`).
**Sergeant drafts:** `/tmp/s854-reaudit/S1.md` (537 lines, incl. O-E1 probe
`/tmp/s854-reaudit/harness/tests/gas/S1Oe1Probe.t.sol`, 2/2 PASS),
`/tmp/s854-reaudit/S2.md` (195 lines), `/tmp/s854-reaudit/S3.md` (807 lines).
**Repo state at end:** `git status` clean — no repo file modified by this audit.

## 0. Final verdict

# DESIGN FAIL — IMPLEMENTATION PROHIBITED

All three sergeants independently recommend DESIGN FAIL, agreeing with the design team's
provisional verdict but on **broader grounds**. The three named triggers (O-E1, U-7, B2-9)
stand, and this audit adds: S3-N1 (the accounting model's central definition `E_p` is
incoherent, so B-DRAIN v2 and GATE-HOT cannot both be evaluated as written), S3-N2 (the
specified `SHORT_p` recorder is unimplementable — it cannot survive the revert that
creates it), S1-N2 (deliverables contradict their own source drafts on B-DRAIN state
semantics), S1-N1 (B-STALE clock contradiction), S2-N5/N6/N7 (B-CONFIGURE schema false
against shipped code), and the systematic overclaim of PROVEN/CONDITIONAL labels
(S3-N7/N8). None of these is a measurement awaiting implementation; each is a defect
*within the design itself*.

Note: a parallel Phase 8.5.5 (P0 proof-gap closure) was ordered during this audit. It does
not change this audit's scope or findings. S1's O-E1 probe
(`/tmp/s854-reaudit/harness/tests/gas/S1Oe1Probe.t.sol`) is directly reusable there as
evidence of the trigger class and its exact reachability boundary.

## 1. Per-item verdicts

| # | Item | Design team's verdict | This re-audit's verdict |
|---|---|---|---|
| 1 | O-E1 (real-`handleOps` `postOp`-revert trigger) | NOT PROVEN | **NOT PROVEN** (trigger class demonstrated; A1-reachability not demonstrated) |
| 2 | U-7 (B-FUND full closure) | NOT PROVEN | **NOT PROVEN** (agree; gap wider than stated) |
| 3 | B2-9 (channel enumeration completeness) | NOT PROVEN | **FAIL — REFUTED as a completeness claim** (CH-12–CH-25 found) |
| 4 | P0-1 B-DRAIN v2 | CONDITIONAL PASS | **NOT PROVEN** (S1-N2, S1-N3 are P0; D-3 overstated) |
| 5 | P0-2 B-STALE v2 | CONDITIONAL PASS | **NOT PROVEN** (S1-N1, S1-N4, S1-N5) |
| 6 | P0-3 B-CONFIGURE v2 | CONDITIONAL PASS | **FAIL** (schema false against shipped code) |
| 7 | P0-4 P-FREEZE-B (setter inventory) | PROVEN (count) | **NOT PROVEN** (103 mutating reproduces; 105 headline FAIL; freeze key unimplementable as specified) |
| 8 | P0-5 GATE-HOT withdrawal gate | CONDITIONAL PASS (algebra PROVEN) | **NOT PROVEN** (algebra sound given `E_p`; `E_p` incoherent; 3 of 6 gated functions do not exist) |
| 9 | P0-6 B-FUND v2 (bounded mitigation) | CONDITIONAL PASS | **NOT PROVEN** (sponsoring checks do not exist; reconcile underspecified) |
| 10 | P0-7 Theorem B-2′ restatement | CONDITIONAL PASS | **FAIL** (rests on refuted enumeration; A5 monolith; no timelock; availability dropped) |
| 11 | Gas — 19B reproduction (11/11) | PROVEN | **PASS** (independently reproduced exactly by S1) |
| 12 | Gas — FRAME ≤ 5,000 | REFUTED (G-5) | **FAIL** (6,545–6,644, recomputed from fresh traces) |
| 13 | Gas — penalty gap G | RESOLVED | **PASS** (closure exactly 0 on all 7 variants, independently recomputed) |
| 14 | Gas — 700k floor clears ≥10% | PROVEN | **PASS** on every basis (32.7–36.2% frame; 10.74–14.22% delta) |
| 15 | Gas — validation floor 300k | CONDITIONAL PASS | **CONDITIONAL PASS** (B-LEDGER 10.34%, ~1,031 gas margin; 16B decides) |
| 16 | Gas — tests 14B–22B | SPECIFIED (not built) | **NOT BUILT** (agree — criteria only) |
| 17 | Proof obligations — PROVEN class (30 claimed) | 30 PROVEN | **FAIL as labelled** (recount: 38 PROVEN-leading rows over 89 rows; ≥5 overclaims) |
| 18 | Proof obligations — CONDITIONAL class (34 claimed) | 34 CONDITIONAL PASS | **FAIL as a class** (recount: 36; C-3/C-6 unsatisfiable as specified; B2-7 undecided branch; U-3/U-4 off-chain-dependent) |
| 19 | Proof obligations — NOT PROVEN (7 claimed) | 7 NOT PROVEN | **Confirmed honest, but incomplete** (9 rows / 8 items; D-6, S-10 omitted from verdict framing) |
| 20 | Proof obligations — REFUTED (4 claimed) | 4 REFUTED | **Confirmed** (S-9, G-5, G-6, G-12 partial); plus B2-9 should be added as a fifth |
| 21 | Proof obligations — SPECIFIED (3 claimed) | 3 SPECIFIED | **Confirmed honest, but incomplete** (createStream branch, count-cap sweep, M-A rewire branch missing) |

## 2. O-E1 — the `postOp`-revert trigger (Sergeant 1)

**Verdict: NOT PROVEN** as an A1-integration proof. Trigger *class* demonstrated; A1-reachability
NOT demonstrated, impossible in the default deployment.

### 2.1 Ground truth (canonical EntryPoint v0.7.0, verified from source)

- `_postExecution` (`EntryPoint.sol:685-748`): `try IPaymaster(paymaster).postOp{gas:
  paymasterPostOpGasLimit}(...)` (L704-707); on revert it does `revert PostOpReverted(reason)`
  (L711). **No postOp retry exists.** In `postOpReverted` mode the `postOp` call is skipped
  entirely (L704 guard `mode != postOpReverted`). `postOp` is invoked **at most once per op,
  never in `postOpReverted` mode**. The shipped paymaster's idempotency comment
  (`GasPassPaymaster.sol:1843-1845`, "a retry (postOpReverted) after a settled attempt must not
  double-count", `settled` mapping) guards against a call that **cannot happen** in v0.7.
- When `postOp` reverts, the outer `handleOps` catches it (L143-152), emits
  `PostOpRevertReason`, and calls `_postExecution(postOpReverted, ...)` which charges
  `min(actualGasCost, prefund)` — the deposit **is** charged, with **no** paymaster accounting
  (no `SpendSettled`, no `recordSpend`, no escrow debit run).
- Prefund is debited **before** paymaster validation (`_validatePaymasterPrepayment`, L520-556).
  The design's `SHORT_obs = E_p − A_p − prefund_current` formula is correct as stated
  (ATTACK_TRACES §0 ground truth verified).

### 2.2 The demonstrated trigger (S1 probe, real `handleOps`, 2/2 PASS)

Probe: `/tmp/s854-reaudit/harness/tests/gas/S1Oe1Probe.t.sol`
(`test_oe1_midflight_cancel_reverts_postop`). Setup: stream controller owned by a 4337
account; op1 (no paymaster) executes `cancelStream(streamId)`; op2 (paymaster-backed, same
account, nonce 1) was validated in loop 1 **before** the cancel and executes in loop 2
after it. `_debitStream` (`GasPassPaymaster.sol:2017-2061`) reverts `StreamDebitFailed`
(L2043-2044) when `isStreamCancelled` is true.

```
OE1 op1 success (cancel, expect 1): 1
OE1 op2 success (expect 0): 0
OE1 op2 actualGasCost (wei): 418674000000000        (0.000418674 ether)
OE1 paymaster deposit delta (wei): 418674000000000   (== actualGasCost, exactly)
OE1 SpendSettled count (expect 0): 0                 (charge recorded NOWHERE)
OE1 PostOpRevertReason count (expect 1): 1
```

Control test: cancel in a separate tx first → op succeeds, `SpendSettled` emitted — proving
the **window** (validation→execution inside one `handleOps`) is the trigger, not the cancel
itself. Same class (not separately probed): mid-flight stream **pause** (`spendFromStream`
reverts `StreamIsPaused`, `GasStreamController.sol:464+`) and mid-flight
`setSpender(paymaster,false)` (owner-only, `GasStreamController.sol:203`).

### 2.3 Reachability — the decisive qualification

The trigger requires **all three** of: (1) the stream controller's owner is a UserOp sender
(a 4337 account) in the **same bundle**; (2) that op executes **before** the victim op
(bundler ordering); (3) the victim op validated **before** the cancel (loop 1 precedes
loop 2 — automatic). In the **default deployment this is unreachable**:
`DeployGasPass.s.sol:200` + `:278` make the stream owner the deployer/admin address (EOA or
timelock contract), which cannot submit a UserOp. The A1 adversary (authorised users) can
never be the owner. The canceller is therefore necessarily an A5 operator — and an operator
who wants to move money already has timelock withdrawal paths (to sponsors only,
custody-bound). S1 hunted 10 other candidate classes to dead ends, including proving
`INNER_REVERT_LOW_PREFUND` unreachable on this binary (`pmPostOpGasLimit ≥ 650k` vs max
`postOp` try 431k leaves `0.9 × unused_exec ≥ ~197k ≫ F (~6.6k)`). OOG, `_decodeContext`,
overflow all closed with reasons.

**Consequence:** VERDICT.md §4 closer (a) is satisfied only in the narrow sense (a trigger
exists), **not** in the threat-model sense (the mechanism engages against its adversary).
The honest path is closer (b) (restate the float rule; B-DRAIN v2 as defence-in-depth) —
or an A1-reachable trigger. By construction, no trigger can be proven not to exist for the
v2 `postOp` (which does not exist yet); what S1 proves is: on the shipped binary, every
un-caught revert path is owner-gated, configuration-gated, or gas-infeasible. The probe
validates B-DRAIN v2's **motivation** (defender accounting is blind to these charges — zero
`SpendSettled` means zero `recordSpend`) without closing its A1 gap.

## 3. P0-1 — B-DRAIN v2 (Sergeant 1)

**Verdict: NOT PROVEN** as delivered. Unit-level same-bundle argument verified *given the
draft's semantics*; two FAIL sub-verdicts inside (S1-N2, S1-N3).

### 3.1 Verified sound (given the draft's semantics)

- **Non-vacuity (D-2):** `E_p` (paymaster counters) vs `A_p` (live `entryPoint.balanceOf`) are
  genuinely independent measurements. The 8.5.3-B vacuity cannot recur in this form. PASS.
- **Prefund accounting:** verified against EntryPoint source — `SHORT_obs` at op `i`'s
  validation equals `X_rev + P_{i-1}`. The A1 trace's "tiny prefund" edge case is in fact
  **unreachable**: `prefund ≥ pmPostOpGasLimit ≥ 650k gas` while masking error `ε ≤ ~11k gas`,
  so op 2 **always** aborts when `SHORT* = H_halt`.
- **Same-bundle bound (D-13):** holds given the check as specified — a failing validation
  aborts the whole bundle (EntryPoint two-loop shape, L174-208). Cross-transaction and
  masking-alternation traces hold **modulo** S1-N3 and the D-10 coefficients (ESTIMATED,
  15B/16B must measure).
- **`N_max = 10·U_p` is grounded:** `MAX_LIVE_RESERVATIONS_PER_USER = 10` is enforced in
  shipped code (`SponsorshipReservation.sol:284`, `:885-886`), **given** P-DRAIN-1
  (`requiresReservation == true` for funded policies — a funding-gate precondition, NEW).
- **Direct-deposit masking is 1:1 self-funded** (A4) — verified as economics, not as a bound:
  it defeats the *stated* D-3 formula (S1-N3).

### 3.2 S1-N2 — Deliverable-vs-source divergence on state semantics (P0, FAIL as delivered)

The source draft (`/tmp/854-drafts/S1_DRAIN_STALE.md` §2.1, §2.3) specifies: `N_p` is the
**net** paymaster-mediated deposit flow **since the last reset** ("`IN − OUT`, signed
`int128`; reset to 0 at every `resetCap()`"), updated by `depositToEntryPoint (+=)` **and**
`withdrawFromEntryPoint (−=)`; and `resetCap()` re-baselines "`D0_p := entryPoint.balanceOf
(address(this))` (live); `N_p := 0; X_p := 0`" — "the halt is STATELESS … after a
re-baseline `SHORT_obs` recomputes to 0".

The 8.5.4 deliverables specify something different and incoherent:

- `ACCOUNTING_MODEL.md` §2.2: `N_p` is "**Cumulative** paymaster-mediated deposits", updated
  by "**Funding flow only**". No withdrawal decrement exists anywhere in the deliverables.
  `TRANSITION_TABLE.md` T-53 (withdrawFromEntryPoint) posts only "`D_p -= amount`; funds to
  `sponsor(p)`" — no `N_p`/`E_p` update.
- `ACCOUNTING_MODEL.md` §3.2 / `TRANSITION_TABLE.md` T-07/T-08: `resetCap()` posts only
  "`SHORT_p := 0`; `D_ref_p` set/updated" — **no re-baseline** of `D0_p`/`N_p`/`X_p`.
- `D0_p` (§2.2, "Deposit at funding") and `D_ref_p` (§3.1, "the deposit at funding") are two
  names for the same concept, **never equated**; `resetCap()` updates `D_ref_p` while `E_p`
  is defined via `D0_p` — so the reset's effect on `E_p` is undefined even if the two names
  were meant to be one.

Consequences **as delivered**: (a) Every legitimate GATE-HOT withdrawal reduces `D_p`
(`A_p`) without reducing `E_p`, so `SHORT_obs = E_p − A_p − prefund` **grows by the
withdrawn amount**. Withdrawing more than `H_halt` (0.03941 ether) cumulatively — routine
float management — **halts the policy**. The halt is a false halt caused by the design's own
accounting. (b) `resetCap()` as specified cannot clear it: the check reads the **live**
`SHORT_obs`, which does not depend on the stored `SHORT_p` counter at all. (c)
`syncDeposits()` is invoked once (`ATTACK_TRACES.md` A4) but **never specified** — no
signature, formula, or access control in any deliverable. (d) The stored `SHORT_p` is
**unwritable by any reachable code path**: `postOp` is never invoked in `postOpReverted`
mode (EntryPoint L704 guard), so no code ever records a reverted-`postOp` charge into
`SHORT_p`. (e) The `X_p`/`SHORT_p` **mode mapping is unspecified**: if `opReverted`-mode
charges go to `SHORT_p` instead of `X_p`, every routine execution revert inflates
`SHORT_obs` by its full charge (~725k gas ≈ 0.0007 ether); the policy halts after ~54
such ops at R1.

The fix exists in the source draft §2.3 — the coordinator's synthesis dropped it. The
deliverable must adopt the draft's semantics verbatim (net since-reset `N_p`, re-baselining
`resetCap()`, pinned mode mapping) before B-DRAIN v2 is implementable.

### 3.3 S1-N3 — D-3's bound omits the direct-deposit term (P0, D-3 PROVEN overstates)

`PROOF_OBLIGATIONS.md` D-3: "`SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p`", status PROVEN.
But the check enforces `SHORT_obs ≤ H_halt`, and `SHORT_obs = X_rev + P_i − ε_i − D_dep`,
where `D_dep` is total direct deposits since the last sync/reset. The check therefore
permits `X_rev ≤ H_halt + D_dep`, i.e. the **true** bound is `SHORT* ≤ H_halt +
maxSpendPerTx + μ·C_p + D_dep`. The design knows this — A4, U-5, and the source draft §2.8
all say so — but D-3 states the tight bound **without** the term and marks it PROVEN.
Restatement required: `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p + maskedAtMost_p`
(`maskedAtMost_p` is already tracked by B-FUND v2, `ACCOUNTING_MODEL.md` §2.2). Until
restated, D-3 is NOT PROVEN as written. (This does not make masking a bypass — it is 1:1
self-funded — but a *bound* that omits a term its own design acknowledges is not a proof.)

## 4. P0-2 — B-STALE v2 (Sergeant 1)

**Verdict: NOT PROVEN** as delivered. Separation idea sound under the draft's spec; the
deliverable states the wrong clock, leaves the mirror underspecified, and claims as PROVEN
a bound whose premise is unenforced during outages.

### 4.1 Verified sound (given the draft's spec)

- **Separation (S-1):** if `evaluateAndTrip()` writes nothing to liveness and the heartbeat
  is the only writer, S-A1 (drainer refresh) fails. The BX-11 fix is real *as specified*.
- **S-A2/S-A3:** a drainer calling `heartbeat()` directly fails (`MONITOR_ROLE`); replaying
  an old `observedBlockNumber` fails the recency check — **given** the draft's
  `heartbeat(uint48 observedBlockNumber)` with `require(block.number − observed ≤ 10)` and
  `onlyRole(MONITOR_ROLE)` (source draft §3.2).
- **`2W_p` refuted (S-3):** arithmetic verified — at κ=2 the "bound" permits 1.6×`C_p`
  while the cap binds at ~1.25·`W_p`. PASS.
- **48h concern answered (S-4):** max loss `C_p + H_p + μ·C_p` independent of `T_stale`
  follows from the hard cap + DRAIN-BOUND — **given** D-3 (see S1-N3 for the deposit term).

### 4.2 S1-N1 — Clock contradiction (P0, FAIL as delivered)

Deliverable, `ACCOUNTING_MODEL.md` §2.6: "`lastHeartbeatAt_pm` | **Block number** of the
last accepted heartbeat" and "Validation check (view). `block.number − lastHeartbeatAt_pm
> T_stale_p → revert StaleMonitor`". `T_stale_p = κ·W_p` with `W_p` in **seconds**
(600–86400). The architecture doc (§5.2) calls the max-window clock "3h" (= 10,800 seconds).
Source draft, §3.2: "`lastHeartbeatAt_def = uint48(block.timestamp)`",
"`paymaster.noteHeartbeat(uint48(block.timestamp))`", and the check "`if (block.timestamp −
lastHeartbeatAt_pm > T_stale_p) revert StaleMonitor(...)`". The repo itself documents that
"Atlantic's average block time is **not a documented constant**"
(`ATLANTIC_BUNDLER_FEASIBILITY.md:78`; same in `docs/BUNDLER.md:290`). There is therefore
**no assumption available** that would make the block-based check equivalent to the
seconds-based bound. If implemented as the deliverable says (blocks), the effective timeout
in wall-clock is `T_stale × block_time` and the STALE-BOUND is wrong by that factor. Either
way the deliverable is internally inconsistent on the load-bearing clock, and S-2/S-4
(which depend on `T_stale` being seconds) do not follow from the deliverable as written.

### 4.3 S1-N4 — `noteHeartbeat` mirror underspecified (P1)

The draft (§3.2) specifies: "`noteHeartbeat(uint48 ts)`, callable **ONLY by the defender",
and the mirror is **atomic** — "`paymaster.noteHeartbeat(...)` // mirror; reverts on
failure (atomic: both update or neither)". The deliverables say only "mirrored to paymaster
via `noteHeartbeat`" (`ARCHITECTURE_AND_THREAT_MODEL.md` §5.2) and "`noteHeartbeat`
(`MONITOR_ROLE` only, via defender)" (`ACCOUNTING_MODEL.md` §2.6) — neither the
only-defender caller check on the paymaster side nor the atomicity is stated. If implemented
as two separate transactions, the mirror transaction can be delayed or censored while the
defender heartbeat is fresh → false staleness halt despite a live monitor. If implemented
without an only-defender check on `noteHeartbeat`, **anyone** can refresh
`lastHeartbeatAt_pm` — S-A2's attack, executed against the mirror instead of `heartbeat()`.

### 4.4 S1-N5 — STALE-BOUND's premise (`r < T_p`) unenforced during outages (P1)

S-2 (`PROOF_OBLIGATIONS.md`): "STALE-BOUND: slow-drain loss `< 0.8·κ·C_p` — PROVEN (given
the rate bound and the timeout)". The rate bound `r < T_p` holds only if the defender
**trips** when `r` exceeds `T_p`, and the trip happens only if someone calls the
permissionless `evaluateAndTrip()`. During a monitor outage — exactly the scenario B-STALE
v2 is for — nobody is named, paid, or incentivised to call it: no keeper, no bundler duty,
no reward is specified anywhere in the deliverables. The design itself concedes the
evaluation cadence is unproven (S-9 REFUTED). A drainer during an outage can therefore
drain at **any** rate up to the hard cap; the 0.1·`C_p` bound holds only for the sub-threshold
case whose premise is unenforced when it matters. S-2 should be CONDITIONAL PASS
(conditional on an evaluation cadence that is currently an unstated operational assumption),
not PROVEN. Timeout provenance (κ=1/8) is a configured default, not threat-model-derived;
at minimum window `W_p`=600, `T_stale`=75s demands a heartbeat every **25s** with 10-block
recency — the false-halt rate at that cadence is never analysed.

## 5. Gas — independent reproduction (Sergeant 1)

**Verdict: CONDITIONAL PASS** (agree with the design's overall gas verdict). All runs in
`/tmp/s854-reaudit/harness/` (copy of the 8.5.3-B harness), Foundry 1.10.1, solc 0.8.24,
optimizer 200, Cancun, `block.basefee = 0`, fee 1 gwei. S3 assessed the gas PROVEN items
as reported measurements (EntryPoint semantics verified from source, not re-executed);
S1 re-executed them independently — the two agree.

### 5.1 Reproductions (all values exact vs `GAS_METHODOLOGY.md` §1)

| Check | Result |
|---|---|
| `forge test --match-contract "^G8Test19B$" -vv` | **11 passed, 0 failed.** Event values exact: control 100k A=725,345 / S=994,431 / preCost=344,431 / δ=−269,086; pm700k A=730,345 / δ=−314,086; batch A=733,167 / δ=−269,484; uncapped A=915,345 / δ=−79,086; primary revert A=775,052 / δ=−200,341; secondary A=773,167 / δ=−229,484; real split A=818,283 / δ=−189,432. `A == depositDelta` asserts PASS on all variants. Debit probe RAW deltas exact: debit3 first (event) 58,760; second 41,660; first (no event) 56,879; debit1 first (event) 37,120; first (no event) 35,283. |
| `test_real_split_reverted` | **PASS.** A=818,283; S=1,007,715; preCost=357,715; streamPortion=500,000; basePortion=507,715; depositDelta=A. PostOp try frame **[431,206]** in fresh `-vvvv` trace. |
| `GasProfilesPhase84Test -vv` | **13 passed.** Worst-case values exact: validation 263,370; postOp opReverted 590,104; tripwire 565,984; settle-revert 477,488; valid path 560,325. Fresh `-vvvv` frames: `validatePaymasterUserOp` **[256,877]**, `postOp` opReverted **[579,479]**. |
| `test_19b_d7b_cap` | **PASS**: 500k-callGas op → `FailedOpWithRevert` / inner `MaxSpendPerTxExceeded`; 100k op validates, A=725,345. |
| `test_19b_postop_revert_charge` | **PASS**: deposit delta 0. |

### 5.2 Independent recomputes (Python, from reproduced values + fresh traces)

- **FRAME** (`F = innerHandleOp − K − callUsed − postOpTry`): control 6,569; pm700k 6,569;
  batch 6,644; uncapped 6,569; primary revert 6,545; secondary 6,644; real split 6,612.
  **FRAME = 6,545–6,644 → FAIL vs ≤5,000.** The doc's footnote (§3) said control-100k's
  frames were *inferred* identical to pm700k/uncapped; S1 ran it directly: innerHandleOp
  **[376,047]**, execute **[27,418]**, postOp **[341,729]** — the inference is **confirmed
  by direct measurement**.
- **OVH** (`δ − 0.1×callSlack + 0.9×postOpSlack`): 695.6–1101.2 → **696–1,101. PASS** vs
  <28,200 and ≤6,000.
- **Penalty identity / gap G:** solving `A = preCost + F_preamble + T + penalty` gives
  `F_preamble` = 1,259 / 1,259 / 1,261 / 1,259 / 1,257 / 1,261 / 1,257 across the 7
  variants, closure **exactly 0** on all seven. **G RESOLVED — PASS.** (S1's computed
  `G = 10×F_epilogue + F_preamble` is 54,359 for the control vs the doc's "≈54,362" — a
  3-gas difference inside an approximate claim; immaterial.)
- **Floors:** 700k headroom 36.21% / 32.73% (frame, vs 446,556 / 470,906); 14.22% / 10.74%
  (delta basis, vs 600,454 / 624,804) — **PASS on every basis**. 650k: 31.30% / 27.55%
  (frame, PASS); 7.62% / 3.88% (delta, FAIL). Validation floor: B-LEDGER 10.34% (margin
  ~1,031 gas), B-SLIM 12.47% — **CONDITIONAL PASS** as the design states.
- **`W′`/`H_p` recompute:** `W′` = 1,220,000 + 90,600 = **1,310,600**; `H_p` = 31 × 1,310,600
  gas = **0.0406286 ether**; `H_halt` = 0.0406286 − 0.00122 = **0.0394086**; margin =
  0.0394086 − 29 × 0.00122 = **0.0040286** — all arithmetic verified.
- **Debit-probe correction method verified:** three-counter first−second difference is
  exactly 17,100 (= 20,000 − 2,900 SSTORE) in both delta and frame; single-balance first
  == second (no 0→X SSTORE — `fund()` pre-sets the balance), refuting the 22,000 figure.
  Corrected ranges (27,700–34,700 / 10,350–13,100) follow from the −21,100 direct-call
  surcharge correction as documented (19B §5.6/§7.2).

### 5.3 New gas findings

**S1-N6 — `EP_OVERHEAD ≤ 5,000` contradicted cold-first-op (~8,200); D-10's "all toward
masking (never creep)" false for this term. (P2.)** By opcode accounting: **first op per
bundle (cold access list)** ≈ cold SLOAD 2,100 + SSTORE 2,900 + cold CALL 2,600 + ~600
bookkeeping ≈ **8,200 gas**; **warm ops** ≈ 100 + 2,900 + 100 + ~600 ≈ **3,700 gas**.
The ≤5,000 bound therefore fails for the first op in every bundle. Direction:
`preOpGas_UB` **understates** `preOpGas` by ~900–3,200/op on first-ops → penalty
understated by ~90–320/op → `charge_true` understated → `SHORT_obs` **overstated** — i.e.
this error points toward **creep**, the opposite of D-10's claim. Quantitative impact is
negligible (~310 gas per first-op; bounded by the number of bundles; ≪ the 0.00403-ether
no-false-halt margin), so D-4 survives — but the bound claim and the direction claim are
wrong as stated. The design already flags `EP_OVERHEAD` as ESTIMATED and requires test
16B to measure it; this finding confirms that requirement and corrects the estimate's sign.

**S1-N7 — B-DRAIN +5,000 assumes a warm nonzero→nonzero SSTORE; first write 20,100 if
counters are separate (storage sharing unstated). (P2.)** A warm 0→nonzero SSTORE costs
20,000 + 100 = 20,100 (the probe's 17,100 first−second premium confirms the 0→X vs X→Y
gap empirically). If `X_p`/`SHORT_p` are **separate storage** from the escrow ledger's
spent counter, the first settled/reverted op after funding (and after every `resetCap()`)
costs ~20,100, not 5,000, and the true worst-case binding `postOp` is 431,206 + 34,700 +
20,100 ≈ **486,006** — above the 15B pass criterion (≤470,906). If `X_p` **is** the
escrow spent counter (same slot), the +5,000 is double-counting (conservative) and
470,906 stands. The design never states which. Either way the 700k floor passes (headroom
30.6% even at 486,006). Required: pin the storage sharing in the design and restate the
15B criterion as ≤486,006 for the separate-counter branch.

**Gas verdict: CONDITIONAL PASS.** The measurements are real and reproduce exactly; the
penalty-gap resolution is independently confirmed; the 700k floor and the recomputed
constants stand. What remains unmeasured is exactly what the design says remains
unmeasured (B-unit binding paths 15B/17B, validation worst 16B, `evaluateAndTrip` 21B —
all ESTIMATED, S-10/D-10/G-11/G-15), plus corrections S1-N6/S1-N7. Nothing in the gas
work authorises implementation (O-E2 stands).

## 6. P0-6 — U-7 / B-FUND v2 (Sergeant 2)

**Verdict: U-7 NOT PROVEN (agree — and the gap is wider than stated); B-FUND v2 as
bounded mitigation NOT PROVEN.**

### 6.1 Deposit paths — verified

- `entryPoint.depositTo(pm_p)` — permissionless, any caller, any amount:
  `sdk/node_modules/@account-abstraction/contracts/core/StakeManager.sol:63`
  (`function depositTo(address account) public virtual payable`, no access control; emits
  `Deposited(account, newDeposit)`). **Confirmed.**
- Plain ETH transfer to the EntryPoint: `receive()` at StakeManager.sol:42-44 forwards to
  `depositTo(msg.sender)` — funds the *sender's* deposit, not `pm_p`'s, unless the sender
  is `pm_p`. Not a path into `D_p`.
- Paymaster-mediated: `GasPassPaymaster.sol:966` `depositToEntryPoint(amount)` (`onlyOwner`).
- `addStake` (`GasPassPaymaster.sol:996`) moves value to **stake**, not deposit — correctly
  excluded from IN by Y-3.
- Direct native transfer to the paymaster: `receive()` at `GasPassPaymaster.sol:815` accepts
  it into native balance `B_p`, not `D_p`. Only convertible to `D_p` via owner-called
  `depositToEntryPoint`.
- **Ledger update on direct deposit: none exists.** `D0_p`, `N_p`, `X_p`, `SHORT_p`,
  `maskedAtMost_p`, `rebaselineDeposit()`, `resetCap()`, `noteHeartbeat`, `D_ref`,
  `feeCeiling` — **zero hits in `contracts/`**. Every B-FUND v2 state variable and function
  is new code. U-3/U-4/U-5 are marked CONDITIONAL PASS on a procedure whose central
  function does not exist and whose semantics are undefined (S2-N13).

### 6.2 S2-N9 — The sponsoring property (U-6) rests on checks that do not exist

ACCOUNTING_MODEL.md §5.3 / §4.6 claim validation reverts if "the defender is zero, the
owner is not the timelock, the policy is not allowlisted, or the escrow ledger is
inconsistent with the deposit." Against shipped code:

- **Defender-zero does NOT revert.** `GasPassPaymaster.sol:1283` (validation step 1) and
  `_checkSpending` (`:1668`ff) both guard defender reads with `if (address(defender) !=
  address(0))` — a zero defender **skips** the cap/halt checks entirely. The shipped
  comment at `:826-829` states zero is "intentionally allowed: it means 'no defender
  configured'." F-2 (TEST_MATRIX.md §5) expects validation to revert on a "zero defender"
  miswired unit — that expectation contradicts shipped behaviour; it is a requirement for
  new code, not a property of the system.
- **No timelock exists anywhere in `contracts/`** (grep `timelock`, case-insensitive: zero
  hits). There is no stored timelock address, so an "owner is the timelock" validation
  check has no on-chain referent at all.
- **No escrow ledger exists**, so "escrow inconsistent with deposit" cannot be evaluated.
  Under B-SLIM there is deliberately no escrow ledger (design's own D-S4).
- **The allowlist check is the only one of the four that exists**
  (`_checkPolicyAndAuthorization`, `GasPassPaymaster.sol:1471-1530`,
  `PolicyNotAllowlisted`). But allowlisting is `onlyOwner` (`:873`), and in the F-2
  scenario the owner is the attacking EOA — the attacker can `setPolicyAllowed` their own
  policy, `activatePolicy`, `authorizeUser` themselves, and spend a direct deposit.
- **Compatibility break, unflagged:** making defender-zero revert would break the
  intentionally-allowed defender-less configuration. The design never addresses this
  semantic change.

### 6.3 S2-N12 — Masking 1:1 ignores bundler-beneficiary recovery

ATTACK_TRACES.md §1 A4 asserts the masker "cannot recover their X: withdrawals go only to
sponsor(p)". That enumerates only *paymaster* value-out paths. It ignores the EntryPoint's
own value-out path: settlement charges compensate the **bundler** (`_compensate`,
beneficiary of `handleOps`). The design itself concedes this in B-18 ("charges pay the
bundler (_compensate) or burn gas — never the operator"). If the attacker is their own
bundler (permissionless `handleOps`, `contracts/IEntryPointV07.sol:171`), reverted-`postOp`
charges — including the ~54k-gas unused-gas penalty the design measures — flow to the
attacker-as-beneficiary. The 1:1 bound is therefore a statement about the *deposit
balance*, not about the attacker's net cost of masking; the "economically inert" verdict in
A4 is NOT PROVEN. S2 does **not** claim proven theft — the net (charge minus the bundler's
own tx gas cost) requires measurement — but the design never analyzes beneficiary recovery
at all, so U-5 cannot stand as PROVEN.

### 6.4 S2-N13 — Reconcile is underspecified

`rebaselineDeposit()` does not exist, and its state transitions are undefined across the
docs: Does it clear `SHORT_p`? Does it update `D_ref`? Recompute `C_p`? A direct deposit
`X` absorbed into `D0_p` increases `C_p = D0_p − H_p` by `X` — **cap inflation by the
attacker**: anyone can raise the defender hard cap 1:1 by direct-depositing. The design
never analyzes this (cap growth changes the B-DRAIN masking budget `μ·C_p` and the B-STALE
loss bound `0.8·κ·C_p`). Top-up state transitions are inconsistent: §2.2 says
paymaster-mediated deposits increment `N_p`, §3.1 says the funding gate enforces parameter
equality "at every top-up" against the `D_ref` snapshot, and D-C5's clause 11 says
`D0_after ≥ D_ref`. It is never defined whether a top-up updates `D0`, `N_p`, `D_ref`, or
`C_p` — and whether the cap grows on top-up.

### 6.5 S2-N15 — Sub-threshold masking undetected by design; reconcile blockable

ACCOUNTING_MODEL.md §5.2 step 2: the guardian pauses only **above** a dust threshold
(`H_p`/100); below it "the deposit is recorded but the unit is not paused." **Recorded
where?** No on-chain record exists — `maskedAtMost_p` is only written by
`rebaselineDeposit()`, which requires a pause plus `R_p == 0`. There is no sub-threshold
recording mechanism anywhere in the design. An attacker can therefore mask in repeated
sub-threshold deposits (`H_p/100 − 1` each), never triggering a pause, alert, or
rebaseline, with the masking persisting indefinitely. Reconcile requires `R_p == 0`, but
an attacker can keep `R_p > 0` alive indefinitely: `reserve()` is callable by any user
for themselves (`onlyReserverOrSelf(user)`, `SponsorshipReservation.sol:490`), reservations
live up to `MAX_RESERVATION_TTL = 3600` (`:273`), the per-(policy,user) live cap is 10
(`:284`, `_checkLiveCount` `:884-886`) but there is no cap on distinct users, and a new
reservation can be created the moment an old one expires or is released. The guardian can
`releaseExpired` (permissionless, `:618`), but cannot prevent immediate re-reservation.
While `R_p > 0` persists, `rebaselineDeposit()` can never run and the masking never clears.
Meanwhile the guardian pause that B-FUND step 2 orders is **paymaster-wide**
(`GasPassPaymaster.sol:947` `pause()` halts ALL policies sharing that paymaster) — a
cross-policy availability effect absent from the CH-1–CH-11 enumeration (B2-9 relevance).

## 7. P0-5 — GATE-HOT withdrawal gate (Sergeant 2, with S3-N1)

**Verdict: NOT PROVEN.** The gate algebra is sound *conditional on* `E_p` existing with the
stated semantics, a single policy per paymaster, and the companion gates shipping. None of
those conditions is met or proven, two of the six gated functions do not exist, and the
stake/native gates are specified inconsistently between the design's own documents.
W-1/W-2/W-3/W-6/W-8/W-12 should be CONDITIONAL PASS at best, not PROVEN.

### 7.1 What exists vs what the gate governs

Shipped value-out functions (`GasPassPaymaster.sol`): `withdrawFromEntryPoint(to, amount)`
`:974` (arbitrary `to`, no gate, `nonReentrant`, `onlyOwner`); `withdrawStake(to)` `:1013`
(**no `nonReentrant`**, whole-stake, arbitrary `to`, `onlyOwner`); `withdrawNative(to,
amount)` `:1020` (arbitrary `to`, raw `to.call{value: amount}`, `nonReentrant`,
`onlyOwner`); `depositToEntryPoint` `:966` (value-IN); `addStake` `:996` / `unlockStake`
`:1008` (stake lifecycle). **`withdrawEscrow`, `creditEscrowFromFloat`, `drainToSponsor` —
zero hits in `contracts/`.** The gate's V-4/V-5/V-6 paths and the escrow ledger `E_p`
itself do not exist. W-1/W-2/W-3/W-6/W-8/W-12 are marked PROVEN in PROOF_OBLIGATIONS.md
§5 — but they are algebra over undefined state and nonexistent functions. Algebra is not
a proof about the system.

### 7.2 S3-N1 — `E_p` is defined twice, incompatibly; under either definition a load-bearing mechanism fails

ACCOUNTING_MODEL §2.2 defines the escrow ledger as `E_p = D0_p + N_p − X_p` (total funded
minus recorded settled charges = the *expected deposit*), while §1/§4 use `E_p` as the
*escrow set aside* (the amount the float `F_p = D_p − E_p` is measured against, GATE-HOT
(0)/(1)/(2), I-W4 `E_p ≤ D_p`, I-W6 `R_p ≤ E_p ≤ D_p`). The two cannot both hold:

- Under the §2.2 formula, at funding `E_p = D_p` (if `D0_p` is the pre-funding baseline
  and `N_p` includes the funding amount) so `F_p = 0`; or `E_p = 2·D_p` (if `D0_p` is the
  post-funding snapshot and `N_p` double-counts it) so `F_p = −D_p < 0`, violating D-1 at
  funding. T-01 lists no `E_p` change at funding and no funding-time escrow credit
  anywhere in the 10 docs. Either way `F_p ≤ 0` at funding, so GATE-HOT precondition (0)
  `F_p − R_p ≥ H_p` (`H_p = 0.04063 ether > 0`) is **unsatisfiable** — T-53 (gated
  withdrawal) can never execute as specified.
- Under the escrow reading, `SHORT_obs = E_p − A_p − prefund_current` is `−F_p − prefund ≤
  0` always, so the DrainHalt can never fire — B-DRAIN v2 is vacuous under exactly the
  reading GATE-HOT needs (the same vacuity class as 8.5.3-B Y-3, in a new form).
- `creditEscrowFromFloat` cannot change `E_p` under the §2.2 formula while "moving neither
  IN nor OUT" (Y-3): it touches neither `N_p` nor `X_p`, the only inputs to the formula.
  Yet T-58/§4.3 require `E_p += amount`.
- D-1 in exact form, `F_p = D_p − E_p − SHORT_p ≥ 0` (§1, §8), double-counts reverted
  charges under the §2.2 reading: they are already inside `D_p − E_p`. I-W4/I-W6 fail
  under the §2.2 reading (any withdrawal or revert makes `E_p > D_p`).
**Closer:** state a funding-time escrow credit (or an equivalent) and give one consistent
definition of `E_p`; until then neither B-DRAIN v2's halt nor GATE-HOT's gate can be
evaluated.

### 7.3 S2-N1 — I-W6 is false; B-11 is false

- **I-W6 (`R_p ≤ E_p ≤ D_p`) is false under B-SLIM by the design's own admission** (D-S4:
  under B-SLIM there is no escrow ledger, `E_p ≡ 0`). Any live reservation (`R_p > 0`)
  with `E_p ≡ 0` violates `R_p ≤ E_p`. Under B-LEDGER it is unproven: `reserve()`
  (`SponsorshipReservation.sol:490-560`) contains **no deposit check and no `E_p` check**
  — it checks quota/budget/daily via `_availableForReservation` / `_checkBudgetAndDaily`
  and the live-count cap only; there is no `balanceOf`/`entryPoint` read anywhere in
  `SponsorshipReservation.sol`. ACCOUNTING_MODEL.md §6's claim that "`reserve()` reverts
  when `R_p + amount > E_p`" describes new code, not the shipped function.
- **B-11 is false.** ATTACK_TRACES.md §3 B-11 claims "`R_p ≤ E_p ≤ D_p`, so `D_p == 0 ⟹
  R_p == 0`. The edge case cannot occur." It can: fund a policy, create reservations, then
  drain `D_p` to 0 (or never fund it and reserve against quota — `reserve()` does not check
  `D_p` at all). The design contradicts itself: SETTER_INVENTORY.md §4's falsification
  test F-FREEZE-9 tests exactly the state B-11 says cannot occur ("drain `D_p` to 0, leave
  `R_p > 0`, then `def_p.setRegistry(attacker)` must still revert"). B-11's dismissal of
  the `D_p == 0, R_p > 0` sponsor-change edge case is therefore invalid; the freeze key's
  `R_p > 0` disjunct is load-bearing precisely because the state is reachable.
- **Gate (2) is unexecutable under B-SLIM:** `amount ≤ E_p − R_p` with `E_p ≡ 0` admits no
  positive amount, so `withdrawEscrow` could never execute under the variant the design
  carries as live (O-F2 unresolved). GATE-HOT cannot be PROVEN while the ledger shape it
  is defined over is undecided.

### 7.4 S2-N3 / S2-N4 — Stake and native gates contradict each other between docs

- **`withdrawStake`:** ACCOUNTING_MODEL.md §4.3 says gate "(0)+(1) on the stake-adjusted
  float; stake withdrawal must not reduce `F_p` below `H_p`." §6 V-2 and
  SETTER_INVENTORY.md P-15 say the opposite: stake withdrawal is permitted **only via
  the timelocked drain procedure**, and "the stake is NOT part of `D_p`, so the combined
  gate's conjuncts do not bound it — it needs its own rule." Both cannot be the
  specification. The §4.3 form is incoherent on its own terms: a stake withdrawal does not
  reduce `F_p` at all (stake is separate from deposit; EntryPoint `withdrawStake` moves
  `deposits[msg.sender].stake`, StakeManager.sol:112-126), so gate (1) cannot bind it; and
  the shipped function withdraws the **whole** stake (no `amount` parameter), so an
  amount-based gate has nothing to bound. The drain-only rule is the coherent one, but
  then W-1/W-2 "PROVEN" does not cover stake at all.
- **`withdrawNative`:** §4.3 says "(0)+(1) on the native-adjusted float" — "native-adjusted
  float" is never defined anywhere in the package. P-16 says "custody + balance
  (`amount ≤ B`)" only. These are different gates; the §4.3 form would additionally cap
  native withdrawals by `F_p − R_p − H_p`, which has no relation to the native balance
  `B_p` (native can exceed the float, e.g. a mistaken large direct transfer to
  `receive()`). The conjunction is never stated. W-6 (I-W1–I-W8 PROVEN) cannot hold when
  the gate itself is specified two different ways.

### 7.5 Further GATE-HOT gaps

- **I-W1 overbroad.** I-W1 claims `F_p − R_p ≥ H_p` is "preserved by every value-out move."
  EntryPoint settlement charges (`postOp` debits, including reverted-`postOp` charges) are
  value-out moves from `D_p` that GATE-HOT does not gate (B-18 excludes them as "not
  discretionary"). A settled op's charge can drive `F_p − R_p` below `H_p` after a gated
  withdrawal — the invariant as stated is false unless "value-out move" is silently
  restricted to discretionary withdrawals, which the invariant does not say.
- **Multi-policy per paymaster breaks per-policy `D_p`/`F_p` (S2-N2).** The design's
  topology is "one paymaster per policy (`pm_p`), one deposit per policy (`D_p`)"
  (ARCHITECTURE_AND_THREAT_MODEL.md §1.3). Shipped code permits many policies per
  paymaster: `createPolicy` (`GasPassRegistry.sol:342`) has no paymaster-uniqueness check;
  `setPolicyAllowed` (`GasPassPaymaster.sol:873`) allows any policy bound to this paymaster;
  the paymaster's own comment calls it "this paymaster's **shared** EntryPoint deposit."
  Two policies allowlisted on one paymaster share one `D`; each policy's GATE-HOT gate
  computed from shared `D` double-counts the same float. No proof obligation addresses
  this; the "one paymaster per policy" premise is a deployment assumption, not a code
  property, and the deploy script deploys a single paymaster/defender/registry set.
- **Reentrancy unspecified for the new functions (B-4 gap).** ATTACK_TRACES.md B-4 requires
  §2.5 (`withdrawStake`) to add `nonReentrant` and relies on it elsewhere.
  ACCOUNTING_MODEL.md §4.3's gate table has no reentrancy column, and the new functions
  `withdrawEscrow` / `creditEscrowFromFloat` / `drainToSponsor` have no specified guard.
  Shipped `withdrawStake` (`:1013`) lacks `nonReentrant` while its siblings have it — and
  the OZ guard is a single per-contract slot, so a reentrant call from a recipient contract
  during an unguarded `withdrawStake` into guarded siblings would not be blocked by the
  guard (it was never set), only by `onlyOwner` (which fails unless the recipient *is*
  the owner — possible when the owner is a contract).
- **Custody read circularity.** I-W5 derives the recipient live from
  `registry.getPolicy(p).sponsor` — through the registry pointer, which is itself
  freezable-but-repointable pre-freeze and read through the paymaster's stored `registry`
  pointer. The freeze is the second line of defence (inventory §4 admits the read chain
  lies if a pointer is already attacker-controlled); GATE-HOT's bypass proof does not
  state this dependency for the custody read itself.

## 8. P0-3 — B-CONFIGURE v2 (Sergeant 2)

**Verdict: FAIL** (design says CONDITIONAL PASS). The §2.1 "exact field-level schema"
(ACCOUNTING_MODEL.md §2.1) is false in multiple rows against the shipped
`SponsorshipPolicy` struct (`contracts/SponsorshipPolicy.sol:57-93`) and defender. These
are not implementation conditions; they are false statements about existing code.

| Design field | Design claim | Shipped reality |
|---|---|---|
| `policy.maxSpendPerTx` (`WORST_p`) | "> 0 (funding requires it)" | **0 = UNLIMITED.** Struct header (`SponsorshipPolicy.sol:66-68`): "for SPENDING and COUNT caps, 0 = UNLIMITED." `validate()` (`:130-146`) rejects only `maxGasPerTx == 0`; it never rejects `maxSpendPerTx == 0`. Validation check 8 (`GasPassPaymaster.sol:1618-1619`) is `if (policy.maxSpendPerTx != 0 && worstCaseCost > policy.maxSpendPerTx) revert` — **the check is skipped when the cap is zero**. C-1 ("PROVEN from validation check 8") proves the opposite of what is claimed for the zero case: a zero cap means *unbounded* per-tx spend, and `WORST_p` is then undefined (infinite), not `maxSpendPerTx`. C-2 ("funding requires `maxSpendPerTx > 0`") has no enforcement anywhere in shipped code; it is a requirement for a funding gate that does not exist. |
| `policy.maxUsers` (`U_p`) | "≥ 1, Policy struct" | **No such field exists** (grep `maxUsers` in `contracts/`: zero hits). There is no user-count field in the struct at all. The closest fields are count caps (`txCountCap`, `dailyTxLimit`, `maxTxPerWindow`) — none counts users. `authorizeUser` (`GasPassRegistry.sol:453`) has no count check. Every formula depending on `U_p` (`H_p = (10U_p+1)·W′_p`, `δ_race`, the count-cap gate) is anchored to a nonexistent parameter. |
| `policy.window` (`W_p`) | "600 ≤ W ≤ 86400, W % 60 == 0, Y-10 setter bounds" | The struct field is **`windowSeconds`** (`SponsorshipPolicy.sol:74`), and **0 = none** is permitted: `validate()` only requires `windowSeconds > 0` if `maxTxPerWindow > 0` (`:141`). No 600/86400 bounds, no % 60 rule exist anywhere in shipped code. The design conflates two different windows: policy `windowSeconds` and defender `spendRateWindow` — separate fields with separate setters, and the `T_p = ⌊4C_p/(5W_p)⌋` formula never says which one `W_p` is. |
| `policy.feeCeiling` | "> 0, default 1 gwei, NEW per-policy field" | **No field exists** (grep `feeCeiling`: zero hits in `contracts/`). The design admits this (D-C4, "storage location NOT PROVEN") — but the §2.1 table still presents it as a schema row with bounds, and `W′_p`/`H_p`/`C_p`/`T_p` all depend on it. The formulas are exact; their inputs do not exist. |
| `policy.cap` (`C_p`) / `policy.threshold` (`T_p`) | "`C_p = D0_p − H_p`, `T_p = ⌊4C_p/(5W_p)⌋`" | **The shipped defender params are GLOBAL, not per-policy.** `setGlobalSpendCap` / `setSpendRateThreshold` / `setSpendRateWindow` (`SelfDefendingController.sol:646-677`) set system-wide values; the defender stores no `policyId` and no per-policy cap. Worse, the deploy script deploys a **single** defender instance (`scripts/DeployGasPass.s.sol:273`: `deployed.defender = address(new SelfDefendingController(deployed.registry))`). Per-policy `C_p`/`T_p` require one defender instance per policy plus a policy key the defender lacks — a deployment-topology change, not a setter change. The design's "one defender per policy" (`def_p`) is assumed, never established. |
| Cap/threshold/window setters | "plus shape checks: non-zero" (inventory D-3–D-6) | **Shipped setters accept 0 with disabling semantics:** `setGlobalSpendCap(0)` = unlimited (`:646-652`, and `checkGlobalCaps` `:470-474` returns `true` when `globalSpendCap == 0`); `setSpendRateThreshold(0)` = off (`:654-660`, `evaluateAndTrip` `:565-567` no-ops when threshold or window is 0); `setMaxAttemptsPerWindow(0)` = disabled (`:671-677`, "0 = disabled (attempts still counted, never capped)"). The "shape checks" are new-code conditions, and N-SET-1–5's "setter reverts" expectation contradicts the shipped disabling semantics — which the design never acknowledges as a semantic change. |

**S2-N7 — The §5 `updatePolicy` table is not exhaustive.** SETTER_INVENTORY.md §5 claims an
"exhaustive" per-field gate table. It omits: **`expiry`** (extending/removing expiry while
funded extends the policy's lifetime over live funds), **`perUserCap`**, **`sponsorBudget`**
(0 = unlimited — a funding-time unlimited budget is never gated), **`dailySpendLimit`**,
**`dailyTxLimit`**, **`txCountCap`**, **`maxTxPerWindow`**, and the component gas caps
**`maxCallGasLimit` / `maxVerificationGasLimit` / `maxPreVerificationGas`** (lumped under
"maxGasPerTx / gas limits" without per-component directions). All of these are
loosening-relevant and all are covered by the shipped `isLoosening`
(`SponsorshipPolicy.sol:166-215`, incl. `effectiveCap` 0 = `type(uint256).max` at `:122-124`)
— but the freeze spec an implementer follows omits them. A literal implementation of §5
would leave expiry extension and budget/cap raises ungated while funded (modulo the
shipped PAUSED-only rule, which the design's `D_p == 0` freeze is supposed to replace).
"Exhaustive" is false.

**S2-N17 — `maxSpendPerTx` direction error in §5.** The table says lowering
`maxSpendPerTx` is tightening. Lowering it *to 0* raises the effective cap to
`type(uint256).max` (`effectiveCap`, `SponsorshipPolicy.sol:122-124`) — i.e. lowering to 0
is loosening, and `isLoosening` correctly treats it as such. The §5 direction table is
wrong for the 0 case.

**Test vectors insufficient (C-12).** The 9 positive + 27 negative vectors (TEST_MATRIX.md
§4.1) are SPECIFIED, not built (the design admits this). Beyond that, they are
insufficient as a specification: "zero window / window < 600 / window % 60 ≠ 0" never says
*which* window (policy `windowSeconds` or defender `spendRateWindow`); "zero cap / zero
threshold" never says whether the defender's 0-means-unlimited/off semantics is being
changed or preserved. Missing vectors: `sponsorBudget = 0` (unlimited budget at funding),
`perUserCap = 0`, `expiry` extension while funded, multi-policy-on-one-paymaster funding,
top-up funding-gate behaviour, `maxSpendPerTx` lowered to 0 while funded. N-OVF-1–2 test a
language property (Solidity 0.8 checked arithmetic), not a design property — and the bound
"U_p and W′_p are bounded so the product cannot overflow" is asserted without any bound
on either input (U_p has no field, W′_p has no cap). N-FEE-1–3: "feeCeiling below the live
base fee" — the design never defines the relation between `feeCeiling_p` and the chain
base fee, nor what "clamps as specified" means.

## 9. P0-4 — Setter inventory (Sergeant 2, with Sergeant 3 spot-check)

**Verdict: NOT PROVEN as a freeze specification; MIXED on counts.** The 103 strictly
mutating count reproduces exactly; the "105 externally callable" headline does NOT; the
freeze key is not implementable as specified; M7 and count caps are NOT PROVEN (as the
design admits).

### 9.1 Counts: reproduced in part (S2-N8)

S2 re-enumerated from the contracts (same method: implemented `external`/`public`
functions with bodies, plus inherited OZ functions), HEAD `d7129ac`:

| Category | Claimed | Reproduced |
|---|---|---|
| Implemented state-mutating | 79 | **79 ✓** — paymaster 18, defender 15, reservation 11, stream 8, registry 13, trust 5, NFT 9 (verified function-by-function; line numbers in SETTER_INVENTORY.md §2.1 all match, e.g. paymaster `setRegistry` `:818`, defender `setRegistry` `:630`, reservation `setRegistry` `:434`, stream `setRegistry` `:187`, registry `updatePolicy` `:417`, NFT `setTokenPolicy` `:106`) |
| Inherited state-mutating (OZ v5.7.0) | 24 | **24 ✓** — Ownable2Step 3×3=9 (`transferOwnership` `:43`, `acceptOwnership` `:60`, `renounceOwnership` inherited from `Ownable.sol:76`, NOT overridden — verified), AccessControl 3×4=12 (`grantRole` `:120`, `revokeRole` `:135`, `renounceRole` `:154`), ERC1155 3×1=3 (`setApprovalForAll` `:89`, `safeTransferFrom` `:99`, `safeBatchTransferFrom` `:105`). No child contract overrides `transferOwnership`/`acceptOwnership`/`renounceOwnership` (grep: zero hits in `contracts/`). |
| Strictly state-mutating total | 103 | **103 ✓** (79 + 24) |
| "Externally callable" total | 105 | **✗ FAIL — true total ≈ 197.** Implemented externally-callable functions including `view`/`pure` number **151** (79 mutating + 72 view/pure), not 81. Inherited OZ externally-callable functions add **46** (including `owner()`, `pendingOwner()`, `hasRole()`, `getRoleAdmin()`, `supportsInterface()`, `uri()`, `balanceOf()`, `balanceOfBatch()`, `isApprovedForAll()`). 151 + 46 = **197**. The "105" counts only 2 of the 5+ non-mutating entry points on the paymaster alone (`validatePaymasterUserOp`, `sponsor`) while ignoring `evaluateSponsorship` (`:1109`, view), `mechanismId` (`:1057`, pure), `isLive` (`:1065`, view), `getDeposit` (`:1030`, view), `getDepositInfo` (`:1047`, view) — and all view functions on the other six contracts. The §1.2 grep commands yield 103, not 105; the +2 is a manual adjustment not produced by the stated reproducible method. The mutating count is right; the "externally callable" headline is false, and FZ-2 "PROVEN (count, by grep)" overclaims. |
| Numbered freeze rows | 48 | **48 ✓ arithmetic** (P 16 + D 9 + R 7 + S 7 + G 5 + N 4); 50 dispositions incl. `authorizeUser` + `createStream` (§8) — arithmetic as stated. |
| `setRequiresReservation` phantom | 0 hits | **Confirmed zero hits** in `contracts/` and `scripts/`; the flag lives in the policy struct via `updatePolicy` (`SponsorshipPolicy.sol:88-93`). FZ-1's disproof of "15" stands. |

S3 spot-checked FZ-2 as PASS on the arithmetic (paymaster 18 enumerated; 79 + 24 = 103, + 2
entry points = 105 ✓ as arithmetic) — but S3 did not repeat the full enumeration, and
S2's full enumeration refutes the headline. The coordinator adopts S2's finding: the
mutating count is right; the "105" headline is false.

### 9.2 `defender.setRegistry` — confirmed present (closes the 8.5.3-B omission)

`SelfDefendingController.sol:630`, `setRegistry(address newRegistry)`,
`DEFAULT_ADMIN_ROLE`-gated, reverts on zero. Both blast radii re-verified: (1)
`checkGlobalCaps` reads `registry.getTotalSpent()` (`:470-474`); (2)
`_requirePolicyPaymasterOrAdmin` reads `registry.getPolicyPaymaster(policyId)`
(`:714-722`). **The inventory's inclusion of D-1 is correct and important.** Same omission
class confirmed for `stream.setRegistry` (`GasStreamController.sol:187`, with the spender
side effect at `:191-197`: re-setting auto-authorises the new registry as a spender and
revokes the old one).

### 9.3 Freeze key `D_p > 0 OR R_p > 0` — not implementable as specified (S2-N14)

The key is the right idea (the `E_p > 0` key is indeed vacuous under B-SLIM — D-S4 stands),
but the §4 read chains cannot be written as specified:

- **Defender:** stores no `policyId` (grep: zero hits in `SelfDefendingController.sol`) and
  `setRegistry` takes only an address — the freeze check cannot name `p`. Immutable-`policyId`
  new state is admitted as required, but the defender also has no EntryPoint pointer (it
  must read the EntryPoint "from the paymaster or a stored pointer" — neither exists).
- **Stream:** has no reservation pointer (admitted, BX-13/B-16) and no `policyId`; M7's
  enforcement site is named but the data it must read does not exist in the contract.
- **NFT:** stores no registry pointer (admitted); N-1/N-2/N-3 "must fail closed until the
  pointer ships" — i.e. the freeze as specified cannot be implemented until new state ships,
  and the fail-closed default would freeze all NFT configuration permanently, including on
  unfunded units.
- **Registry (shared):** the G-2/G-3/G-4/G-5 freezes key on `fundedPolicyCount > 0`,
  "maintained by increment/decrement on funding/drain events." **Funding happens via
  `entryPoint.depositTo` directly** (permissionless, no registry callback, no paymaster
  callback) — the registry cannot observe funding events on-chain at all. Direct deposits
  can never increment the count. The count is therefore unmaintainable as specified for
  exactly the units B-FUND cares about. The freeze key for shared contracts is
  unimplementable, not merely unimplemented.
- **Circularity:** every freeze read chain goes through a stored pointer that is itself
  freezable (paymaster `reservation` pointer, defender `registry` pointer, stream
  `registry` pointer). The design admits the residual (a pre-funding miswire defeats the
  read chain) but does not resolve it: the freeze check for `setRegistry` reads `D_p`
  *through the registry being replaced* in the defender/stream cases.
- **`reservation == address(0)` fail-closed rule:** the design says a unit with
  `requiresReservation == true` and no reservation contract treats the freeze read as
  frozen. But `setReservation(0)` is an intentionally-allowed shipped configuration ("0 =
  reservation layer disabled", `GasPassPaymaster.sol:847-856`) and validation behaves
  pre-layer in that case. Under the specified rule, a legitimately reservation-less unit
  could never unfreeze (its freeze read always fails closed) — a permanent-freeze
  availability trap. The rule conflates "miswired" with "deliberately unwired."
- **FZ-3 as CONDITIONAL PASS is generous.** The key is a specification for new state that
  does not exist, with at least one component (`fundedPolicyCount`) unmaintainable as
  specified.

### 9.4 Row-level errors found

- **P-5 (S2-N10):** "reverts always for `p != POLICY_ID`" is false. Shipped
  `setPolicyAllowed` (`GasPassPaymaster.sol:873-891`) reverts `WrongPaymasterBound` only
  when `allowed == true` and the policy is bound elsewhere; `allowed == false` for a
  foreign id **succeeds** (a no-op denial). More importantly, the row freezes
  de-allowlisting (`allowed == false`) of the unit's *own* policy while funded — blocking
  the emergency cutoff of a compromised policy's spending without a prior drain. That is
  inconsistent with the EXEMPT emergency controls (`pausePolicy`, `revokePolicy`, §7) and
  with the design's own safety posture: the safe direction (deny) is frozen. The row needs
  a direction split (freeze `false → true`, permit `true → false`), as P-6 does for the
  legacy flag.
- **§5 table omissions:** see S2-N7 (§8.3 above). The table is labelled exhaustive; it is not.
- **D-9 / G-5 `renounceRole` direction split:** implementable as specified (the role is a
  parameter), but note the shipped `renounceRole` also requires `callerConfirmation ==
  msg.sender` (AccessControl.sol:154) — the freeze check must evaluate the *role
  parameter*, and an implementer freezing the whole function blocks the safe direction
  while one exempting it permits the admin brick. The design states this correctly; it
  remains a likely implementation miss alongside `renounceOwnership`.
- **`renounceOwnership` freeze-by-override:** confirmed necessary — `Ownable2Step` does not
  override `renounceOwnership`, so the freeze check must be added by overriding it in each
  of the three Ownable2Step children (paymaster, reservation, stream). No child does so
  today. The design states this; it is the single most likely implementation miss and the
  inventory is right to highlight it.
- **M7 (§8.1) and count caps (§8.2): NOT PROVEN, as the design admits.**
  `liveCountByStream` / `totalLiveReservations` / the stream→reservation pointer do not
  exist; the decrement set is shared with the BX-15 `capCommitted_p` set, which is itself
  unproven; the expiry-sweep interaction for count caps is unspecified (no
  `sweepExpiredAuthorizations` specified). The `createStream` branch (§8.3) is undecided by
  design — the inventory is honest here, but an inventory with an undecided disposition
  for a quota-creating function is not a complete freeze specification.
- **D-S5 resolved in the design's favour:** S2 verified the EntryPoint *does* require a
  non-decreasing unstake delay (`addStake`, StakeManager.sol:73-79:
  `require(unstakeDelaySec >= info.unstakeDelaySec, "cannot decrease unstake time")`).
  S3 independently verified the same (`StakeManager.sol:73-95`, `:75-77`). The `addStake`
  exemption premise the design marked NOT RE-VERIFIED is TRUE. This removes D-S5 as an open
  item; it does not affect any verdict.
- **Counted but nonexistent in freeze scope:** V-4 `withdrawEscrow`, V-5
  `creditEscrowFromFloat`, V-6 `drainToSponsor` (see §7.1) — listed as value-out paths in
  §6, but they are new functions to be written, not inventoried shipped functions.
- **`receive()` (paymaster `:815`) is excluded by method** — acceptable as a stated
  convention, but it *is* an externally-callable state-mutating entry point (accepts
  native, increases `B_p`) and the sole value-in path for mistaken direct transfers that
  `withdrawNative` then moves. Its exclusion should be recorded in the headline count's
  caveats, not just §1.1.
- **No *shipped* state-mutating function was found that the 79-count misses.** The 103
  mutating enumeration is complete for the seven contracts as far as S2's independent grep
  reproduces it.

## 10. P0-7 — B2-9 channel enumeration (Sergeant 3)

**Verdict: FAIL — REFUTED as a completeness claim.** The enumeration CH-1–CH-11 misses at
least 14 channels (CH-12–CH-25), of which CH-12, CH-14, CH-15, CH-16, CH-17, CH-20 are
money- or admission-relevant, not merely administrative. The design's own rule ("any
channel found that is not in the table is a finding against the design") triggers. The
correct status is not NOT PROVEN — it is DISPROVEN as complete. (Credit: the design states
B2-9 as NOT PROVEN honestly; the re-audit upgrades it to refuted because the missing
channels are now exhibited.)

### 10.1 Method

S3 re-enumerated value-movement and admission-input channels independently from (a) every
external/state-changing function in the 7 unit contracts plus EntryPoint/StakeManager, (b)
every cross-contract call in `postOp`/validation/reserve/settle, (c) every shared-state
read/write, and (d) the 8.5.3-B inventory's 70 transitions as a check target only. The
design's CH-1–CH-11 (`PHASE_8_5_4_ARCHITECTURE_AND_THREAT_MODEL.md` §4) was used only as
the target.

### 10.2 Channels the design gets right

- CH-1 (registry global total) — correctly identified as the cross-policy coupling;
  correctly CONDITIONAL on the M-A rewire. **But see S3-N8:** the rewire site
  (`SelfDefendingController.sol:470-474`, `checkGlobalCaps` reading
  `registry.getTotalSpent()`) is never named as a code change, and the setter inventory
  (§3.2 residual) admits the call site's fate is undecided (retire the global read vs
  restate B-SETTLED). A CONDITIONAL PASS whose condition is an undecided disjunction is
  not satisfiable as specified.
- CH-5 (EntryPoint `msg.sender` keying) — CLOSED, correctly. Verified:
  `StakeManager.sol:112-145` (`withdrawStake`/`withdrawTo` key on caller); only `pm_p`
  can move `D_p`/`St_p`.
- CH-3/CH-7 (NFT re-binding, stream `setRegistry`) — correctly CONDITIONAL on the freeze.
  Verified the freeze is specified-only (no `FROZEN` check exists anywhere in
  `contracts/`, grep returns zero hits).
- CH-2/CH-4/CH-8/CH-10/CH-11 acknowledged with bounds — CH-11's "exactly 0" bound is
  correct as a mechanism (verified `GasStreamController.sol:416-430`: `accruedQuota` reads
  stored `accruedCheckpoint` only, no TIMESTAMP). CH-8 and CH-10 bounds are unquantified
  (see §13.2, B2-10).

### 10.3 Missing channels (CH-12–CH-25)

| # | Channel (missing from CH-1–CH-11) | Evidence | Design coverage? |
|---|---|---|---|
| CH-12 | Paymaster native store `B_p`: `receive()` in, `withdrawNative` out; `depositToEntryPoint` / `addStake` convert `B_p` → `D_p` / `St_p` | `GasPassPaymaster.sol:815` (`receive() external payable {}` — empty, forwards nothing); `:966` `depositToEntryPoint`; `:996` `addStake`; `:1020` `withdrawNative` (`.call{value:}` to arbitrary `to`, ungated in code). `B_p` appears in no invariant (`D-1`, `SHORT_obs`, GATE-HOT float) except via the undefined "native-adjusted float" (S3-N5). | None. T-03 misdescribes the in-channel (S3-N3). |
| CH-13 | Stake lifecycle as a value channel: `addStake` (value-in, `msg.value ≥ 0.1 ether`), `unlockStake` (arms), `withdrawStake` (value-out, arbitrary `to` in code) | `GasPassPaymaster.sol:996-1018`; `StakeManager.sol:73-127`. The design's T-56 gate "(0)+(1) on stake-adjusted float" is undefined — stake is not in `F_p = D_p − E_p` (S3-N5). | T-56 only, with a meaningless gate. |
| CH-14 | `recordSpend` / `recordAttempt` / `recordFailure` failure (best-effort try/catch in `postOp`) → defender/registry cap inputs silently undercount | `GasPassPaymaster.sol:1879-1949` (every recording call is try/catch with only an event on failure). No `unrecordedSpend_p` counter exists in code (8.5.3-B T-26). The 8.5.4 table has no row for a recording failure. | None — not in CH list, not in T-table. |
| CH-15 | Reservation settle failure inside `postOp` (`ReservationSettleFailed`, spend recorded, `R_p` NOT decremented) — a `Ψ_p`-decreasing outcome | `GasPassPaymaster.sol:1916-1936`; `SponsorshipReservation.sol:659-695` (settle releases full `reservedAmount` when it succeeds). 8.5.3-B T-12. | None — T-18 assumes settle succeeds. |
| CH-16 | Low-prefund charge path (`INNER_REVERT_LOW_PREFUND`): full prefund charged, no `postOp`, no settlement bookkeeping, `S_p` blind, reservation stranded | `EntryPoint.sol:127-133` (charge = prefund), `:730-747`; 8.5.3-B T-18. | T-20 only, and wrong (S3-N5). |
| CH-17 | Shared reserver/relayer: one relayer authorised as reserver on all units can `markFailed`/`release`/`reserve` across every policy (cross-policy availability) | `SponsorshipReservation.sol:459` `setReserver`; `:490` `reserve`, `:578` `release`, `:634` `markFailed`. Setter inventory §3.3 residual admits it ("Theorem B-2 must carry the shared-reserver qualification") — the threat model §3 does not. | None in CH-1–CH-11; A5 lumps reserver keys with timelock keys (S3-N9). |
| CH-18 | NFT channels beyond re-binding/transfer: `mintEntitlement` (MINTER_ROLE, no on-chain `U_p` cap in code), `burnEntitlement`, `gift`, `setTokenExpiry` (extend), `setTokenTransferable` (false→true), ERC-1155 `safeTransferFrom`/`setApprovalForAll` (incl. `onERC1155Received` callback surface on recipient contracts) | `GasPassNFT.sol:106-139`, `:185-240`; OZ `ERC1155.sol`. Count cap is new state, §8.2 NOT PROVEN. | CH-4 covers transfer only; T-70 covers `setTokenPolicy` only. |
| CH-19 | Rollover epochs as three distinct channels: global-day `rollover()`, global-hour `rolloverHour()`, per-policy `rolloverWindow(policyId)` — different blast radii, different ledgers reset | `GasPassRegistry.sol:543-583`. `rolloverWindow` is per-policy, NOT simultaneous across policies. | CH-2/T-69 lump all three as one simultaneous "rollover()" (S3-N5). |
| CH-20 | Registry spend-ledger writes: `recordSpend` / `recordStreamDailySpend` write the SHARED global total `_totalSpent` that shipped `checkGlobalCaps` reads | `GasPassRegistry.sol:755-761` (`_totalSpent += amount`); `SelfDefendingController.sol:470-474`. This is the write side of CH-1; the transition that performs it has no T-row. | CH-1 names the read; the write transition is absent from the T-table. |
| CH-21 | EntryPoint `_compensate` (bundler payment, `collected` → beneficiary) and nonce consumption (replay protection; makes reverted-`postOp` charges permanent) | `EntryPoint.sol:63`, `:174-208` (`_compensate(beneficiary, collected)`); `NonceManager`. Benign, but completeness requires listing benign channels or stating scope. 8.5.3-B T-68/T-69. | None. |
| CH-22 | Timelock operations themselves (`queue`/`execute`/`cancel`, proposer/executor/canceller roles, `minDelay`) — the actor invoked in ~15 T-rows does not exist in the repo | Grep for `Timelock` in `contracts/` returns zero hits; no `TimelockController`, no address, no `minDelay`, no role assignments (8.5.3-B T-67, still true). | None — "timelock" is used as a primitive. |
| CH-23 | Deployer-retained admin: `DEFAULT_ADMIN_ROLE` granted to `msg.sender` at construction (defender, registry), `MINTER_ROLE` to NFT admin — a live super-admin outside the A1–A6 actor list until transferred | `SelfDefendingController.sol:239` (`_grantRole(DEFAULT_ADMIN_ROLE, msg.sender)`); `GasPassRegistry.sol:318`; `GasPassNFT.sol:97-98`. No T-row requires the transfer to timelock. | None. |
| CH-24 | Dormant TrustRegistry: 5 functions + roles, currently unwired (verified: zero references in paymaster/registry), with a conditional exemption ("VOID if wired") but no mechanism preventing the wiring from being introduced without reclassification | `contracts/TrustRegistry.sol` (462 lines); setter inventory §7 exemption. | Listed only as an exemption, not as a channel. |
| CH-25 | Direct `spendFromStream` by an authorised spender other than the paymaster — e.g. the registry auto-authorised as spender as a side effect of stream `setRegistry` | `GasStreamController.sol:187-202` (re-setting registry sets `authorizedSpenders[newRegistry] = true`, revokes old); `:464-492` `spendFromStream` (`onlySpender`). | None — T-47 covers only the paymaster-internal debit; T-50 omits the side effect. |

## 11. P0-7 — Theorem B-2′ restatement + adversary classes A1–A6 (Sergeant 3)

**Verdict: FAIL.** Clause (a) rests on the refuted enumeration; clause (c) silently drops
availability; clause (d) overstates solvency vs A6; A5 is a monolith that does not model
the actual control plane (S3-N9).

### 11.1 What the restatement gets right (credit where due)

- Withdrawing the original unqualified B-2 is correct and honest.
- Clause (b) (NO claim vs A4 shared-code faults) is a genuine exclusion, stated plainly
  rather than smuggled.
- Clause (d)'s liveness exclusion (correlated halt) is honest and demonstrated in design
  (T-B2-4 first half).
- The C-F1/C-F2 weakening (operator can only move funds to the policy's own sponsor;
  cannot spend `q`'s deposit on `p`'s ops) is the right shape of claim — but see §11.2:
  C-F2 is conditional on unshipped companion gates (W-9), so as a theorem statement it is
  conditional, not established.

### 11.2 Failures of the restatement

**(a) Clause (a) is unproven by construction.** "Isolation holds vs A1/A2/A3 except via
enumerated §4 channels" — the enumeration is refuted as complete (§10), so the exception
clause does not close. Clause (a) also claims **availability** isolation ("cannot change
`q`'s money state … or `q`'s availability"), but the channels that most directly break
availability are the missing ones: shared reserver (CH-17) can `markFailed` live
reservations on every policy; shared guardian can pause; `rollover()` restores daily
budgets globally (CH-19). Availability isolation vs A1/A2/A3 is therefore not established
even for the listed actors.

**(b) A5 is a monolith, not a model of the control plane (S3-N9).** ARCH §3 defines A5 as
"Timelock/admin/registry-admin/reserver keys" with the powers "can pause, withdraw (to
sponsors), change caps, re-point". No single key-holder has all those powers, and distinct
key-holders have distinct blast radii the theorem never separates:

| Key-holder (actual) | Powers | In A5? |
|---|---|---|
| Timelock proposer | queue only (needs executor + delay) | Lumped; no proposer/executor/canceller split exists anywhere in the design. |
| Timelock executor | execute already-queued ops only | Lumped (same). |
| Timelock canceller / guardian | cancel queued ops; pause (guardian can `pause()` but NOT `unpause()` — verified `GasPassPaymaster.sol:947-960`) — availability only, no theft | Lumped; guardian's asymmetric power never stated. |
| Registry admin (`DEFAULT_ADMIN_ROLE`) | `updatePolicy` any policy, `createPolicy`, `setEntitlementToken`, role grants | Named inside A5's power list, but A5's funds-flow claims (C-F1/C-F2) say nothing about its availability powers. |
| Shared reserver | `reserve`/`markFailed`/`release` on every unit where authorised | Named in A5's actor list, but a reserver cannot pause/withdraw/change caps — A5's power list over-attributes to it and under-specifies its real powers. |
| Monitor (`MONITOR_ROLE`) | heartbeat (liveness switch) | Absent from A1–A6 entirely; appears only as assumption T6. |
| NFT minter (`MINTER_ROLE`) | mint new entitled holders on any token-gated policy | Absent from A1–A6 entirely. |
| Deployer (constructor admin) | full admin on defender + registry until transferred | Absent from A1–A6 entirely (CH-23). |

A compromised-but-not-fully-malicious operator — e.g. only the reserver key, only the
guardian key, only the monitor key, only the proposer — falls between the cracks: clause
(c) says "NO control isolation vs A5" as if A5 were one actor whose total compromise is
the unit of analysis. It is not. **A partially compromised operator has no class.**

**(c) There is no TimelockController.** Every mechanism that leans on "the timelock"
(resetCap, drain, rebaseline, ownership freeze target, funding gate) leans on a contract
that does not exist in the repo (grep `Timelock` in `contracts/` = zero hits; 8.5.3-B
T-67, still true). No `minDelay`, no proposer / executor / canceller assignments, no
address is named anywhere in the 10 docs. Clause (c)'s trust assumption 1 ("timelock
delay makes compromise observable") assumes parameters that are unspecified. A theorem
cannot rest a clause on an uninstantiated actor.

**(d) Clause (d) overstates solvency vs A6.** "Solvency isolated vs A6" assumes money cannot
move without a transaction. But the bundler (A6, trust assumption 5: "trusted to
execute") controls inclusion timing, and inclusion timing plus an owner cancel/pause is
exactly the R-1 window that produces a reverted-`postOp` charge (up to `W′` per op,
deposit-charged, ledger-blank). The design's own T-48 admits the mid-flight cancel →
`StreamDebitFailed` → deposit-charged sequence. Solvency vs A6 is therefore bounded by
B-DRAIN v2 at best — which is conditional (O-E1) — not "isolated". Clause (d) should read
CONDITIONAL, not established.

**(e) The A3/A4 boundary is non-operational.** A3 = "a bug in one policy's instance state";
A4 = "a bug in shared code". The defender is shared code with a per-policy instance (one
defender per policy under B — setter inventory §3.2 residual). A fault in defender code is
A4; a fault in one defender's stored state is A3; a fault in `checkGlobalCaps` reading
shared registry state is both. The taxonomy gives no decision procedure for classifying a
new fault, so clause (a) vs (b) cannot be applied mechanically. The
`checkGlobalCaps`/global-total coupling (CH-1/CH-20) sits exactly on this boundary.

**(f) A2 (sponsor) is under-specified as an adversary.** The sponsor is "trusted for
funding" (trust assumption 3), yet the sponsor is also the B-FUND masker (self-funded 1:1)
and the sole recipient of all gated withdrawals. A sponsor who is also the reserver, or
who colludes with the reserver, combines funding power with cross-policy reservation
power. The class does not address combined roles, which the deployment (one relayer/SDK,
one sponsor set) makes likely.

## 12. Transition table T-01–T-70 (Sergeant 3)

**Verdict: FAIL** — not complete (≈40 of the 8.5.3-B 70 transitions have no counterpart;
whole functions missing); multiple rows wrong or incomplete (S3-N3/N5). The R2/R3/R9 fixes
are real but partial.

### 12.1 Coverage: the table is not complete

- Of the 8.5.3-B 70 transitions, the 8.5.4 table **fully covers ≈15, partially covers
  ≈15, and has no counterpart for ≈40** (Appendix A). Entire functions with no row:
  `markValidated`, `releaseAll`, `addStake`, `unlockStake`, `tripCircuitBreaker`,
  `pauseAll`/`unpauseAll`, paymaster `pause`/`unpause`, `createPolicy`,
  `activatePolicy`/`pausePolicy`/`revokePolicy`, `authorizeUser`/`revokeAuthorization`,
  `createStream`, `pauseStream`/`unpauseStream`, `cancelStream`, NFT `mint`/`burn`/`gift`/
  transfers, `grantRole`/`revokeRole`/`renounceRole`, timelock operations, `_compensate`,
  nonce consumption, `recordSpend`/`recordAttempt`/`recordFailure` (defender and registry),
  `setReserver`, `setGuardian`, `setStream`/`clearStream`, `setPolicyAllowed`,
  `setLegacyPaymasterDataAllowed`, `setSpender`, `setPaymasterCaller`, defender parameter
  setters, `settle`-fails-inside-`postOp`, target-reverted (`opReverted`) mode as a
  distinct row.
- The count of 70 is padded by outcome-variants counted as distinct transitions: T-05/T-06
  (same op, allow/revert), T-07/T-08/T-09 (resetCap variants), T-43/T-44, T-53/T-54,
  T-59/T-60, T-37/T-38; and by predicates, not transitions (T-30/T-31/T-32 are validation
  outcomes). Landing on exactly 70 — the same number as the 8.5.3-B inventory it claims to
  replace by independent first-principles enumeration — suggests anchoring on the prior
  count, not independent enumeration. (Not proof of anchoring; but the coverage gap is
  proof the enumeration is incomplete regardless of how the number was reached.)
- The table's own §9 concedes completeness is NOT PROVEN (B2-9) and that 14 rows are
  conditional — but several rows marked plain PASS depend on nonexistent code (T-53/T-55/
  T-56/T-57/T-58/T-59: `withdrawEscrow`, `creditEscrowFromFloat`, `drainToSponsor` do not
  exist in `contracts/`; the `to`-parameter removal is W-7 CONDITIONAL, unmarked on those
  rows). A plain PASS on a nonexistent function is a category error: it can only be
  PASS-as-specification. The Verdict column conflates the two throughout.

### 12.2 Rows that are now correct (credit where due — the 8.5.3 fixes that landed)

- **T-23 (validation prefund debit)** — CORRECT. Now states the prefund is debited in the
  validation loop before execution. Verified against `EntryPoint.sol:520-556`
  (`_validatePaymasterPrepayment`: `paymasterInfo.deposit = deposit - requiredPreFund`
  before `validatePaymasterUserOp`). This fixes 8.5.3-B CE-5 / R9.
- **T-18 (settle releases full `reservedAmount`)** — CORRECT on `R_p` (fixes the `R_p -= w`
  third of R2). Verified `SponsorshipReservation.sol:659-695` (`_reservedByPolicy -=
  r.reservedAmount`, full amount).
- **T-24 (bundle abort on validation failure)** — CORRECT as to EntryPoint semantics
  (`EntryPoint.sol:174-208`, validation loop precedes execution loop; a revert aborts the
  whole bundle). Minor wording: "prefunds refunded" is imprecise — on a validation-loop
  revert the whole `handleOps` tx reverts, so prefunds were never taken.
- **T-61/T-62 (direct `withdrawTo`/`withdrawStake`)** — CORRECT (`msg.sender` keying,
  `StakeManager.sol:112-145`).
- **T-27/A1 same-bundle bound, T-66 sponsoring property, T-67–T-70 acknowledgments** —
  correct as specified, modulo the `SHORT_obs` definition problem (S3-N2) and the missing
  rows noted above.

### 12.3 Rows that are wrong or incomplete (S3-N3, S3-N5)

- **T-03 — FAIL (wrong before/post-state).** Claims a plain transfer to `pm_p` gives
  "`D_p += amount` (via `depositTo(msg.sender)` forwarding)". False.
  `GasPassPaymaster.sol:815` is `receive() external payable {}` — empty; it forwards
  nothing, and the comment above it says funds "must be forwarded … via
  `depositToEntryPoint`". The design conflates the paymaster's `receive()` with the
  *EntryPoint's* `receive()` (`StakeManager.sol:42-44`, which forwards to
  `depositTo(msg.sender)` — crediting the *sender's own* deposit, not `pm_p`'s). A plain
  transfer to `pm_p` lands in the native balance `B_p`, changes no ledger, emits no
  `Deposited` event (so the B-FUND monitor watching `Deposited` events cannot detect it),
  and is invisible to `SHORT_obs` (which reads the deposit only). (S3-N3; channel CH-12.)
- **T-19/T-26 — FAIL as specified (unimplementable recording + omitted `R_p`).** Post says
  "`SHORT_p += charge_true`" for a reverted `postOp`. A `SHORT_p` write inside the
  reverting `postOp` frame rolls back with the frame: EntryPoint catches the revert
  (`EntryPoint.sol:685-752`, `revert PostOpReverted`), the outer frame re-runs
  `_postExecution` in `postOpReverted` mode, which **skips** `postOp` (`:704-706`). There
  is no second `postOp` invocation in which to record anything. The specified recording
  mechanism cannot work even if a trigger exists — this is stronger than O-E1 (no trigger
  demonstrated): the *recorder* is unimplementable as written. Only the derived
  `SHORT_obs` (balance difference) survives a reverted `postOp`, and it is polluted
  (S3-N2). T-19 also omits `R_p` entirely — the exact Y-5/R3 error is now an omission
  rather than a false statement: a reader cannot verify from T-19 that `R_p` is unchanged
  in the reverting tx (true per 8.5.3-B T-16, rollback).
- **T-20 — FAIL (wrong after-state).** "Prefund stays in overstatement pool `P_i` for the
  bundle" misdescribes the low-prefund path: on `INNER_REVERT_LOW_PREFUND` the prefund is
  **consumed** (charged in full, `EntryPoint.sol:127-133`), not held in a pool; no `postOp`
  runs, so no settlement bookkeeping occurs, `S_p` never moves, and the reservation stays
  live (`R_p` unchanged — T-20 does not state this) until swept. And the consumed prefund
  inflates `SHORT_obs` by the full prefund (S3-N2), i.e. a legitimate charge reads as drain.
- **T-21 — FAIL (wrong after-state).** "Further `reserve()` reverts until expiry (≤ `W_p`)"
  is false: expiry does **not** clear the lock without action. There is no lazy expiry in
  code; the only expiry transition is the explicit permissionless `releaseExpired`
  (8.5.3-B T-09/Y-12b). After expiry passes but before anyone pays gas to sweep, `R_p`
  still blocks. T-21 should read "until swept after expiry". The lock-exhaustion bound's
  time limit is therefore "expiry + sweep latency (unbounded, needs a sweeper)", not `W_p`.
- **T-55 — FAIL (incomplete equation, money conservation).** Post says "`E_p -= amount`;
  funds to `sponsor(p)`" with no `D_p` change. If `D_p` does not fall, the funds come from
  nowhere (ledger-only decrease manufacturing spendable float: `F_p` rises by `amount`
  with no money in). If `D_p` does fall, the row must state it — and then `SHORT_obs` is
  unchanged, which is the property the row needs but does not establish. Either way the
  row as written is wrong or incomplete. (`withdrawEscrow` does not exist in `contracts/`;
  this is a specification of a nonexistent function with a broken equation.)
- **T-56/T-57 — FAIL (gate undefined).** Gate "(0)+(1) on stake-adjusted float" / "(0)+(1)
  on native-adjusted float" is meaningless: stake `St_p` and native balance `B_p` are not
  in `F_p = D_p − E_p`, so no "stake-adjusted" or "native-adjusted" float is defined
  anywhere in the 10 docs. A stake withdrawal of `amount > F_p − R_p − H_p` would revert
  under (1) although it does not touch the float at all (over-restrictive and
  conceptually wrong); conversely the gate gives no bound derived from the stake/native
  quantities themselves. The correct gate for these paths (custody + balance/stake checks)
  is not the GATE-HOT float gate, and the table does not state it.
- **T-07/T-08 — FAIL (reset does not clear what it claims).** Post says "`SHORT_p := 0`".
  Under the derived `SHORT_obs` (the only quantity that survives a reverted `postOp`,
  S3-N2), zeroing a stored counter clears nothing unless `D0_p`/`X_p`/`N_p` are
  re-baselined — and the reset's effect on those counters is unspecified (8.5.3-B Y-4
  survives: "the design's reset specification does not define `SHORT_p`'s post-reset
  value"). T-07's "`D_ref_p` set" does not fix this: `D_ref` is the funding snapshot, and
  no row states how a reset recomputes `E_p = D0_p + N_p − X_p`.
- **T-69 — FAIL (lumps three functions, misstates one).** `rollover()`, `rolloverHour()`,
  `rolloverWindow(policyId)` are three functions (`GasPassRegistry.sol:543-583`) with
  different blast radii; `rolloverWindow` is **per-policy**, not simultaneous across
  policies. The row's claim that daily remaining is "restored on `p` AND `q`
  simultaneously" holds for the global day/hour rollovers only. `rolloverHour` also
  advances the epoch the reservation ledger's own-reservation exclusion uses — unmentioned.
- **T-49 — FAIL (internally inconsistent).** Pre requires an owner-only `setStreamController`
  re-point in the validation→`postOp` window. But P-FREEZE-B row P-3 freezes
  `setStreamController` while funded, "for every caller including the timelock". Under the
  design's own freeze the transition cannot occur — so it should be CLOSED-by-freeze
  (PASS), not NOT PROVEN. The design cannot have it both ways: either the freeze closes
  T-49 (then the NOT PROVEN verdict and the R-1 caveat are stale) or the freeze does not
  cover this path (then P-3 is wrong). One of the two claims is false.
- **T-18/T-25 — PARTIAL (stream split omitted; 8.5.3-B CE-4 survives).** Neither row states
  that for stream-backed ops the escrow debit is `basePortion` only and the float absorbs
  the entire `streamPortion` (verified `GasPassPaymaster.sol:1859-1879`: `streamPortion`
  debited via `_debitStream`, registry records only `basePortion`). T-18's "`E_p` debited
  by `charge_true`" is false for every stream-backed op.
- **T-13 — PARTIAL.** The stated preconditions (`R_p + amount ≤ E_p`; `amount ≤
  maxSpendPerTx_p`) are both absent from code (`SponsorshipReservation.sol:490-563` gates
  on quota/stream, not on `D_p`/`E_p`/`F_p`) and the verdict is CONDITIONAL on
  B-CAP-RESERVE (a)–(d) — but condition (a) (complete decrement set) is currently false
  as specified (releaseAll's decrement unstated; recordSpend-failure increment missing —
  see §13.2, C-8). Also the `maxSpendPerTx` check in code is `!= 0`-gated (`:511`), so the
  bound vanishes when the cap is 0 (S3-N6).
- **T-05 — PARTIAL.** Pre omits the PAUSED requirement that shipped `updatePolicy`
  enforces for loosening (`GasPassRegistry.sol:417-452`,
  `PolicyMustBePausedForLoosening`), and the field-gate table permits lowering
  `maxSpendPerTx` to 0 while funded (S3-N6).
- **T-15/T-16/T-17 — PARTIAL.** Y-5 single-release is W-10 CONDITIONAL (new code +
  off-chain reserver action), but the rows carry plain PASS with no conditional marker.
  The second half of Y-5 (exactly-once full release later) depends on a reserver calling
  `markFailed`/`release`/`releaseExpired` — nothing on-chain forces it (8.5.3-B T-17).

### 12.4 What the table fixes vs 8.5.3-B (for the record)

R9 (prefund debit) — FIXED (T-23). R2's `R_p` decrement — FIXED (T-18 states full
`reservedAmount`). R3+R5 double-count — PARTIALLY FIXED: T-19 no longer claims `R_p -= w`,
but omits `R_p` instead of stating `ΔR_p = 0`. Y-2 gate contradiction — FIXED as a design
decision (one floor `H_p`; VERDICT §2). Y-3 vacuity — FIXED in form (`SHORT_obs` is not
identically zero) but the substance moved: the measured quantity is net unaccounted
outflow, not reverted charge (S3-N1/N2). Y-7 (`updatePolicy`) — FIXED as a specification
(field-gate table), subject to S3-N6. Y-9 (missing setters) — FIXED in the setter
inventory, not in this table. CE-13 (global-total write) — still CONDITIONAL on the
unnamed M-A rewire. CE-7 (settle failure), CE-9 (B-U counter), CE-6 (low-prefund `R_p`/S_p
effects), CE-8 (reset/`SHORT_p`) — NOT FIXED (missing or wrong rows above).

## 13. Proof obligations audit (Sergeant 3)

### 13.1 Recount (S3-N7)

The document's §9 summary claims 30 PROVEN / 34 CONDITIONAL PASS / 7 NOT PROVEN / 4
REFUTED / 3 SPECIFIED = **78**. The tables actually contain **89 rows** (D 14 + S 10 + C 12
+ FZ 8 + W 12 + U 8 + B2 10 + G 15). Counting each row by its leading status token:
**PROVEN 38, CONDITIONAL PASS 36, NOT PROVEN 9 rows, REFUTED 3 rows, SPECIFIED 3** (= 89).
The summary is wrong on every count and on the total — by 11 against the true row count,
and by 5/4 even against the 79 non-B2 rows (35 PROVEN / 30 CONDITIONAL there). The brief's
own "81 obligations" total is a third inconsistent figure: the summary's parts sum to 78,
not 81, and neither 78 nor 81 matches the 89 rows in the tables. No counting rule for
dual-status rows (D-10, G-8, G-12) is stated anywhere. The 9 NOT PROVEN rows are 8
distinct items (D-12/G-10 are the same O-E1), not 7; the 4th REFUTED item (G-12
single-balance 22,000) is a row whose leading status is PROVEN. A summary that cannot
reproduce its own tables undermines the "30 PROVEN" headline the verdict narrative leans
on. VERDICT §1's "three unproven items" framing also omits D-6 and S-10, both NOT PROVEN
and P0-relevant.

### 13.2 PROVEN class — spot-checks (load-bearing items first)

| # | Claim | Spot-check | Verdict |
|---|---|---|---|
| D-2 | `SHORT_obs` is a real measurement, not an identity | Narrowly true: `E_p` (paymaster counters) and `A_p` (live `balanceOf`) are different mechanisms, so the difference is not identically zero. **But** the difference measures net unaccounted outflow (reverted + withdrawals + credits + leaks − direct deposits), not reverted charge; D-3's proof then uses it as if it were `X_rev`. The non-vacuity is real; the *use* is not established here. | PASS (narrow) — use-gap charged to D-3, not D-2. |
| D-3 | DRAIN-BOUND `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p` | **Overclaim.** Proof step (1) (ACCOUNTING_MODEL §2.4) asserts validation enforces "`X_rev + P_i − ε_i ≤ H_halt`". The actual check enforces `SHORT_obs ≤ H_halt`, and `SHORT_obs = X_rev + withdrawals + credits + low-prefund charges + settle leaks − direct deposits` (derived in §6, S3-N2). The proof never accounts for withdrawals (T-53), credits (T-58), or low-prefund charges (T-20) — all transitions in the same table. Step (3) ("executions add at most one further prefund") is also misstated: executions add up to Σ prefund_i; the conclusion survives only because the last validation already counted them, which the proof does not show. The bound is proven only in a model with no withdrawals/credits/low-prefund charges — i.e. not in the system the table describes. | **NOT PROVEN as stated** (downgrade from PROVEN). |
| D-11 | `postOp` parameter undercounts by ~381k gas/op | Mechanism verified from EntryPoint source (`EntryPoint.sol:685-752`: `actualGasCost` is pre-`postOp`; the 10% penalty is added after, `:718-729`). The 344,431 vs 725,345 control numbers are reported, not re-executed by this auditor. | PASS as reported (mechanism confirmed). |
| D-13 | Same-bundle bound (A1) | Bundle-abort logic correct per `EntryPoint.sol:174-208` (validation loop precedes execution; a revert aborts the bundle). Inherits the `SHORT_obs` definition problem for *what* the check measures, but the abort mechanics are right. | PASS as specified (mechanics); bound inherits D-3's caveat. |
| S-2 | STALE-BOUND loss `< 0.8·κ·C_p` | Arithmetic is correct *given* the premises (rate `r < T_p`, timeout `κ·W_p`). But `r < T_p` is not an on-chain property: the trip fires only if someone calls the permissionless `evaluateAndTrip()` (`SelfDefendingController.sol:565-578`), and nobody is obliged to; and the hard cap it leans on requires the M-A rewire + B-CAP-RESERVE (a)–(d). | PROVEN as arithmetic; **NOT PROVEN as a system property**. Status label overclaims. |
| S-3 | `2W_p` refuted | Arithmetic correct (cap binds at `t ≈ 1.25·W_p < 2·W_p`). | PASS. |
| S-4 | Max loss during any outage `= C_p + H_p + μ·C_p`, independent of `T_stale` | Rests on D-3 (downgraded above) and on the hard cap (conditional). The independence-from-`T_stale` argument is correct given those. | PROVEN given premises; **premises not established** — label overclaims. |
| C-1 | `WORST_p = maxSpendPerTx` from validation check 8 | Verified `GasPassPaymaster.sol:1618-1619` — **but** the check is `if (policy.maxSpendPerTx != 0 && worstCaseCost > …) revert`. With `maxSpendPerTx == 0` there is no per-op bound at all. C-1 as a standalone PROVEN omits the `≠ 0` qualifier, which is exactly the S3-N6 hole. | PASS with qualifier (≠ 0 required); overclaim as stated. |
| C-4 | `H_p`/`C_p`/`T_p` derivations | Arithmetic verified: R1 `(10·3+1) × 1,310,600 = 40,628,600 gas = 0.0406286 ether` ✓. | PASS (arithmetic, given inputs). |
| FZ-1 | "15" disproved | Consistent with the §9 D-S3 recount (13 literal / 17 catch-all; no reading yields 15). | PASS. |
| FZ-2 | 105 / 103 count by grep | Spot-verified: paymaster implemented mutating = 18, matching §2.1. Arithmetic 79 + 24 = 103, + 2 entry points = 105 ✓. Full 79/24 re-derivation not repeated (grep method is reproducible as stated). | PASS as arithmetic — **but see §9.1: S2's full enumeration refutes the "105" headline; the coordinator adopts S2's finding.** |
| FZ-7 | Freeze checks do not exist today (every §7 test FAILS) | Verified by absence: grep `FROZEN` in `contracts/` = zero hits; `setRegistry` (`GasPassPaymaster.sol:818`) and `withdrawFromEntryPoint` (`:974`) carry no freeze check. | PASS (as a negative). |
| W-1/2/3 | Gate algebra (0)/(1)/(2) | Algebra correct given the formulas and live reads. Inherits S3-N1: under the §2.2 `E_p` formula the quantities the algebra manipulates do not mean what GATE-HOT assumes. | PASS as algebra; **system claim inherits S3-N1**. |
| W-5 | Old gate false (counterexample D=0.1, E=0.05, R=0, H=0.0405) | Arithmetic verified: old `min(0.05, 0.0595) = 0.05`; new (1) `0.05 − 0.0405 = 0.0095` ✓. | PASS. |
| W-6 | I-W1–I-W8 preserved by every value-out move | Status says "PROVEN (algebra, **given the gates ship**)". "Given the gates ship" is the definition of CONDITIONAL PASS. A conditional labelled PROVEN is an overclaim, not a proof. | **DOWNGRADE to CONDITIONAL PASS**. |
| W-8 | Bypass proof B-1–B-18 | Status says "PROVEN (**given the companion gates** — see W-9)". Same defect as W-6; W-9 itself is CONDITIONAL and states B-8/B-9/B-10/B-14 survive if any companion gate does not ship. | **DOWNGRADE to CONDITIONAL PASS**. |
| W-11 | Drain preconditions strictly stronger | Argument holds as a comparison of the specified preconditions. Caveat: `drainToSponsor()` does not exist; "atomic `E_p := 0`" is a ledger write, and its interaction with derived `SHORT_obs` is unspecified (S3-N2). | PASS as argument (with caveat). |
| W-12 | Composition of gated moves | Algebra holds given both gates; inherits S3-N1. | PASS as algebra (with caveat). |
| U-1 | Rejection impossible | Verified: `StakeManager.sol:63` `depositTo` permissionless; `:42-44` `receive()` forwards. | PASS. |
| U-2 | Quarantine impossible | Verified: `depositTo` is a single-uint increment + event, no callback, no sender tag (`StakeManager.sol:63-66`). | PASS. |
| U-5 | Masking bounded 1:1 | Argument holds as a cost bound (masker pays X to mask X); the sponsor-as-masker recovery via gated withdrawal is acknowledged in the traces. | PASS. |
| B2-2 | Clause (b) NO claim vs A4 | Honest exclusion, correctly labelled as such. | PASS (as an exclusion). |
| B2-5 | No shared stake pool | Verified: no contract holds stake for multiple policies; stake is per-paymaster via EntryPoint `deposits[msg.sender]` (`StakeManager.sol:73-127`); paymaster stake functions are per-unit (`GasPassPaymaster.sol:996-1018`). | PASS. |
| B2-6 | Clause (b) for stake (shipped): isolation FAILS | Verified as a negative: `withdrawStake` (`GasPassPaymaster.sol:1013-1018`) takes an arbitrary `to`, ungated. | PASS (as a negative). |
| G-1/2/3/4/7/9/13/14 | 19B reproduction, GasProfiles, OVH, floors, D-7b/C-4, `W′`/`H_p` recompute, penalty identity | **Not independently re-executed by S3** (read-only audit; re-running writes build artifacts). S3 verified the EntryPoint semantics they rest on from source (prefund debit `:536-537`; penalty `:718-729`; charge cap `:730-747`; no `postOp` retry `:704-706`) and the arithmetic where checkable (C-4 ✓). **S1 independently re-executed them (§5): 19B 11/11 PASS, values exact.** | ACCEPTED AS REPORTED (semantics confirmed); independently re-executed by S1 — see §5. |
| G-8 | 650k floor clears ≥10% (frame basis) | Dual status: "PROVEN (frame basis); NOT RECOMMENDED (shipping binary unmeasured)". The frame-basis arithmetic is the design team's; the NOT RECOMMENDED qualifier is the honest part. | PASS on frame basis only; shipping-binary claim remains open (O-E2). |

### 13.3 CONDITIONAL PASS class — what each is conditional on, and whether it is satisfiable

| # | Condition (as stated) | Satisfiable? |
|---|---|---|
| D-1, D-5 | Exact-charge reconstruction ships as specified (§2.3) | In principle yes — **except** the reverted-`postOp` recording half is unimplementable as written (S3-N2: rollback). The settled half is satisfiable; the reverted half is not, as specified. |
| D-4, D-14 | P-DRAIN-1/2/4 + D-10 coefficients | D-10 coefficients (`CALL_OVERHEAD ≈ 1,000 ± 500`, `EP_OVERHEAD ≤ 5,000`) are ESTIMATED; tests 15B/16B can measure them — satisfiable. P-DRAIN-2 (D-6) requires count-cap counters whose expiry sweep is unspecified (§8.2) — satisfiable only after the sweep is specified. |
| D-7, D-8, D-9 | Funding gate + P-FREEZE-B field gate | Satisfiable as new code — **except** the field gate permits lowering `maxSpendPerTx` to 0 (S3-N6), which defeats D-7's own content. The condition as specified is self-defeating on that point. |
| S-1 | `evaluateAndTrip()` writes nothing to liveness (code does not exist yet) | Yes — satisfiable by writing it that way. (Verified shipped `evaluateAndTrip` writes only the trip, `SelfDefendingController.sol:565-578`.) |
| S-5, S-6 | MONITOR_ROLE + recency check; self-healing state machine | Satisfiable in principle; S-5's mirror (`noteHeartbeat`) has unspecified caller/atomicity (S3-N10), so the condition is incompletely specified. |
| C-2, C-5, C-7, C-9, C-10, C-11 | Funding gate / setter bounds / reset semantics / ownership freeze | Satisfiable as new code/script behaviour. C-11's Y-10 bounds ("cap/threshold/window non-zero") do not cover `maxSpendPerTx` lowering to 0 (S3-N6). |
| C-3 | `W′_p` formula, ADDON_GAS = 90,600 provisional | **Not satisfiable as specified**: the formula uses `feeCeiling_p`, which has no storage anywhere (D-C4, admitted in ACCOUNTING_MODEL §2.1: "storage location NOT PROVEN"). Test 19B on the B binary can measure ADDON_GAS, but the funding gate cannot read a field that does not exist. This is a NOT PROVEN in disguise. |
| C-6 | Funding gate enforces parameter equality vs `D_ref` snapshot | **Not satisfiable as specified** for the same reason (reads `feeCeiling_p` from an unchosen storage location; `D_ref` itself is new state with no specified writer for top-ups). |
| C-8 | B-CAP-RESERVE (a)–(d) | **Condition (a) is currently false as specified**: the decrement set omits `releaseAll` (a distinct entry point, `SponsorshipReservation.sol:600-616`) and the missing *increment* on `recordSpend` failure (CH-14). Conditions (b)–(d) are unproven, not disproven. The `δ_race` fallback is specified and conservative — the honest status for the simple form is NOT PROVEN, with a safe fallback. |
| FZ-3/4/5/6 | Freeze key, field gate, `setRegistry` freeze, value-out enumeration | Satisfiable as new code, with two hard points: (i) the `renounceOwnership` freeze must override an inherited OZ function in each of 3 children (setter inventory §2.2: "single most likely implementation miss"); (ii) the stream's freeze read chain needs a reservation pointer that does not exist (BX-13/B-16) — the fail-closed default is specified, so satisfiable. |
| W-7 | Custody: `to` parameter removed, recipient derived live | Satisfiable (signature change). |
| W-9 | Companion gates ship | Satisfiable as new code; correctly stated as a dependency (B-8/B-9/B-10/B-14 survive otherwise). |
| W-10 | Y-5 single-release | Half satisfiable: the first half (reverted `postOp` releases nothing in its tx) is already PROVEN by EntryPoint rollback semantics; the second half (exactly-once full release later) depends on an off-chain reserver acting — **not satisfiable on-chain alone**. |
| U-3, U-4 | Monitor built/run; guardian pause; timelock rebaseline | **Off-chain conditions.** Per the acceptance rule for this audit (a design is NOT accepted if any property relies only on off-chain monitoring, owner promises, or documentation), these cannot carry a PASS-class status for the on-chain invariant. The procedure is specified; the on-chain property ("unaccounted funds cannot invalidate solvency") remains NOT PROVEN regardless of whether the monitor runs. Status should be NOT PROVEN (as an on-chain property), not CONDITIONAL PASS. |
| U-6 | B-FUND as sponsoring property (validation-time fail-closed checks) | Satisfiable as new code (F-8 falsification test specified). Note the checks themselves depend on the freeze + wiring gates. |
| B2-1, B2-3, B2-4 | Clauses (a)/(c)/(d) tests | Conditional on the enumeration (refuted, §10) and companion gates; B2-4's T-B2-4 second half still tests OLD B-STALE semantics (ATTACK_TRACES §6 notes the test "must be updated to the v2 semantics") — the condition includes an un-updated test. |
| B2-7 | CH-1 closes on M-A rewire | **Not satisfiable as specified**: the rewire site is unnamed and the branch is undecided (retire the global read vs restate B-SETTLED — setter inventory §3.2 residual). A condition that is a disjunction with no chosen branch is a NOT PROVEN in disguise. |
| B2-8 | CH-3/CH-7 close on the freeze | Satisfiable as new code (freeze ships). |
| B2-10 | Acknowledged channels with bounds | Mixed: CH-11 bound verified (stored-state-only reads); CH-8 bound ("one bundle's execution time") is unquantified — no bound on bundle execution time is given anywhere; CH-10 bound assumes `maxSpendPerTx ≠ 0` (S3-N6). **Not established as a class.** |
| G-11 | Validation floor 300k clears ≥10% | Satisfiable: test 16B must measure; fallback 310k + cascade specified. Condition is a real measurement task, satisfiable. |

### 13.4 NOT PROVEN / REFUTED / SPECIFIED — confirmed honest, and what is missing

- **Confirmed honest:** D-6 (P-DRAIN-2, code does not exist), D-12/G-10 (O-E1, no trigger
  demonstrated — and see S3-N2 for the stronger recorder point), S-7/S-8 (T6/T7, stated
  assumptions), S-10 (evaluateAndTrip gas estimated), U-7 (B-FUND full closure, P1), U-8
  (reverted ops vs attacker quota, open question), B2-9 (enumeration completeness), S-9
  (REFUTED — heartbeat proves key liveness only), G-5 (FRAME ≤ 5,000 refuted), G-6
  (612,104/624,104 refuted as measurements), G-12 single-balance 22,000 (refuted). Each is
  stated without softening, and the design does not rely on them silently.
- **Missing from the NOT PROVEN set (should be added):** D-3 (proof omits
  withdrawals/credits/low-prefund — §13.2); W-6/W-8 (explicitly conditional, labelled
  PROVEN); S-2/S-4 as system properties (premises conditional); U-3/U-4 as on-chain
  properties (off-chain-dependent); C-3/C-6 (feeCeiling storage nonexistent); B2-7
  (undecided M-A branch); C-8 condition (a) (decrement set incomplete as specified).
- **B2-9 should move from NOT PROVEN to REFUTED** (completeness claim false — §10 exhibits
  the missing channels).
- **SPECIFIED set is incomplete:** C-12, FZ-8, G-15 are honestly SPECIFIED, but the
  createStream branch (§8.3, coordinator must pick), the count-cap expiry sweep (§8.2,
  "NOT specified here"), and the M-A rewire branch (§3.2 residual) are also
  specification-only decisions that the rest of the package treats as settled (S3-N12).
- **D-S5 closed by this audit:** the `addStake` exemption rested on an unverified premise
  (EntryPoint non-decreasing unstake delay). S2 and S3 independently verified it:
  `StakeManager.sol:73-95`, `require(unstakeDelaySec >= info.unstakeDelaySec)` (:75-77).
  The premise holds; the exemption stands on that ground (it still ignores only
  availability, not theft, which the design states).

## 14. Consolidated new contradictions register (36 items)

| # | Finding | Severity | Design status affected |
|---|---|---|---|
| S1-N1 | B-STALE clock: deliverable says block numbers, source draft says timestamps; Pharos block time undocumented. STALE-BOUND wrong by block-time factor if built as delivered. | P0 | B-STALE v2, S-2, S-4 |
| S1-N2 | B-DRAIN state semantics: deliverable's cumulative funding-only `N_p` + `SHORT_p`-only `resetCap()` vs draft's net since-reset `N_p` + re-baselining `resetCap()`. Withdrawals inflate `SHORT_obs`; `resetCap()` cannot clear the halt; stored `SHORT_p` unwritable; `X_p`/`SHORT_p` mode mapping unspecified; `syncDeposits()` invoked but never specified. | P0 | B-DRAIN v2, D-3/D-4, C-9, T-07/T-08, T-53 |
| S1-N3 | D-3 bound omits the direct-deposit term the design itself acknowledges. True bound needs `+ maskedAtMost_p`. D-3 PROVEN overstates. | P0 | D-3, U-5 |
| S1-N4 | `noteHeartbeat` mirror: only-defender caller check + atomicity in draft §3.2 only; absent from deliverables. Fabrication via the mirror, or false halt via mirror lag, possible as specified. | P1 | B-STALE v2, S-1, S-5 |
| S1-N5 | STALE-BOUND premise (`r < T_p`) unenforced during outages: no keeper/incentive for `evaluateAndTrip()`; S-2 PROVEN overstates (should be CONDITIONAL). κ=1/8 is a configured default, not threat-model-derived; W=600 → 25s heartbeat cadence unanalysed. | P1 | S-2, S-9 |
| S1-N6 | `EP_OVERHEAD ≤ 5,000` contradicted cold-first-op (~8,200); D-10 "all toward masking (never creep)" false for this term (points toward creep). Impact negligible for D-4. | P2 | D-10, D-4 (margin survives) |
| S1-N7 | B-DRAIN +5,000 assumes warm nonzero→nonzero SSTORE; first write 20,100 if counters are separate (storage sharing unstated). Worst-case binding 486,006 vs 15B criterion 470,906. Floor passes either way (≥30.6%). | P2 | G-15 / test 15B |
| S2-N1 | B-11 is false. `R_p > 0` with `D_p == 0` is reachable (`reserve()` never checks the deposit); contradicts F-FREEZE-9, which tests exactly that state. | P0 | B-11, freeze key |
| S2-N2 | One-paymaster-per-policy is assumed, not enforced. Multiple policies can bind to one paymaster and share one deposit (`GasPassRegistry.sol:342` no uniqueness check; `GasPassPaymaster.sol:873` comment: "shared EntryPoint deposit"). Per-policy `D_p`/`F_p` and GATE-HOT ill-defined for shared deposits. | P0 | GATE-HOT, topology |
| S2-N3 | `withdrawStake` gate specified two ways. §4.3 "(0)+(1) on the stake-adjusted float" vs §6 V-2 / P-15 "timelock-only drain; the gate's conjuncts do not bound it." §4.3 form incoherent (stake is not part of `F_p`; shipped withdrawal is whole-stake, no amount parameter). | P0 | GATE-HOT, W-1/W-2 |
| S2-N4 | `withdrawNative` gate specified two ways. §4.3 "(0)+(1) on the native-adjusted float" (undefined quantity) vs P-16 "custody + balance only." | P0 | GATE-HOT, W-6 |
| S2-N5 | B-CONFIGURE schema rows false. `maxUsers` does not exist; `window` is `windowSeconds` with 0 = none and no Y-10 bounds; `maxSpendPerTx == 0` means unlimited and check 8 skips it (`GasPassPaymaster.sol:1618-1619`); `validate()` rejects only `maxGasPerTx == 0`. C-1 "PROVEN" wrong for the zero case. | P0 | B-CONFIGURE, C-1, C-2 |
| S2-N6 | Cap/threshold are global, single defender instance. `scripts/DeployGasPass.s.sol:273` deploys one defender; setters accept 0 = unlimited/off/disabled. Per-policy `C_p`/`T_p` have no storage home. | P0 | B-CONFIGURE, defender topology |
| S2-N7 | §5 `updatePolicy` table not exhaustive. Omits `expiry`, `perUserCap`, `sponsorBudget`, `dailySpendLimit`, `dailyTxLimit`, `txCountCap`, `maxTxPerWindow`, component gas caps — all loosening-relevant per shipped `isLoosening`. | P0 | P-FREEZE-B §5 |
| S2-N8 | "105 externally callable" is false. True total ≈ 197 (151 implemented + 46 inherited); §1.2 greps yield 103; the +2 is manual. Only the 103 mutating count reproduces. | P1 | FZ-2 |
| S2-N9 | B-FUND sponsoring-property checks false. Defender-zero does not revert (validation skips defender checks when zero); no timelock exists in `contracts/`; no escrow ledger exists. F-2's expected outcome depends on a nonexistent owner-timelock check, and the F-2 attacker (EOA owner) can allowlist their own policy and spend a direct deposit. | P0 | U-6, F-2 |
| S2-N10 | P-5 disposition error + emergency-cutoff freeze. `setPolicyAllowed(false)` for a foreign id does not revert; freezing de-allowlist of the own policy while funded blocks emergency cutoff, inconsistent with exempt `pausePolicy`/`revokePolicy`. | P1 | P-5 |
| S2-N11 | I-W6 false; gate (2) unexecutable under B-SLIM. `E_p ≡ 0` under B-SLIM (design's own D-S4); `reserve()` has no `E_p`/deposit admission check. GATE-HOT cannot be PROVEN while the ledger shape (O-F2) is undecided. | P0 | GATE-HOT, O-F2 |
| S2-N12 | Masking 1:1 ignores bundler-beneficiary recovery. Settlement charges compensate the bundler (design's own B-18); an attacker-bundler recovers part of reverted-`postOp` charges, so "economically inert" / "cannot recover" (A4) is NOT PROVEN. | P1 | U-5, A4 |
| S2-N13 | Reconcile/top-up state transitions undefined. `rebaselineDeposit()` semantics (does it clear `SHORT_p`? update `D_ref`? recompute `C_p`?) and top-up updates (`D0` vs `N_p` vs `D_ref` vs `C_p`) unspecified; direct deposit + rebaseline inflates `C_p` by the deposited amount (cap inflation by the attacker, unanalyzed). | P0 | U-4, B-FUND |
| S2-N14 | Freeze key unimplementable as specified. Defender/stream lack `policyId`; NFT lacks a registry pointer; stream lacks a reservation pointer; `fundedPolicyCount` cannot be maintained on-chain because funding via `entryPoint.depositTo` is invisible to the registry; freeze read chains run through freezable pointers (circular); the `reservation == 0` fail-closed rule permanently freezes legitimately reservation-less units. | P0 | FZ-3, freeze key |
| S2-N15 | Sub-threshold masking undetected by design; reconcile blockable. No recording mechanism below the `H_p`/100 dust threshold; attacker can mask in repeated sub-threshold deposits forever. Rebaseline requires `R_p == 0`, preventable indefinitely via chained self-reservations. Guardian pause is paymaster-wide — cross-policy availability channel missing from CH-1–CH-11. | P0 | U-3, B-FUND |
| S2-N16 | Cross-reference error (minor). ATTACK_TRACES.md §5 cites "F-8 (TEST_MATRIX.md §5)" as the miswired-unit falsification test; TEST_MATRIX.md §5's F-8 is the sponsor-change test — the miswired-unit test is **F-2**. | P2 | B-FUND test mapping |
| S2-N17 | `maxSpendPerTx` direction error in §5. Lowering to 0 raises the effective cap to `type(uint256).max` (`effectiveCap`, `SponsorshipPolicy.sol:122-124`) — lowering to 0 is loosening, not tightening. | P1 | P-FREEZE-B §5 |
| S3-N1 | `E_p` defined twice, incompatibly. Under §2.2 formula, `F_p ≤ 0` at funding so GATE-HOT precondition (0) unsatisfiable; under escrow reading, `SHORT_obs ≤ 0` always so DrainHalt can never fire; `creditEscrowFromFloat` cannot change `E_p` under the formula; D-1 double-counts reverted charges. | P0 | Accounting model, B-DRAIN v2, GATE-HOT |
| S3-N2 | `SHORT_p` cannot be recorded inside a reverting `postOp`, and `SHORT_obs` is polluted by legitimate moves. (a) Any write inside the reverting frame rolls back; no second `postOp` invocation exists. (b) Derived `SHORT_obs` = reverted charges + withdrawals + credits + low-prefund charges + settle leaks − direct deposits. Legitimate gated withdrawal inflates `SHORT_obs` toward `H_halt` (false halt); D-3's proof accounts for none of these. | P0 | B-DRAIN v2, D-3, T-19/T-26 |
| S3-N3 | T-03 is false about plain transfers to the paymaster. `GasPassPaymaster.sol:815` `receive()` is empty and forwards nothing; the cited forwarding is the EntryPoint's `receive()` (`StakeManager.sol:42-44`), crediting the *sender's own* deposit. Plain transfer lands in `B_p`, emits no `Deposited` event, invisible to B-FUND monitor and `SHORT_obs`. | P1 | T-03, CH-12 |
| S3-N4 | Channel enumeration refuted as complete. CH-12–CH-25 (§10). | P0 | B2-9 |
| S3-N5 | Transition-table row errors. T-03, T-19/T-26, T-20, T-21, T-55, T-56/T-57, T-07/T-08, T-69, T-49, T-18/T-25, T-13, T-05, T-15/16/17 (§12.3). | P0 | Transition table |
| S3-N6 | `updatePolicy` may lower `maxSpendPerTx` to 0 while funded. Both on-chain guards are `!= 0`-gated and vanish at 0; lowering to 0 deletes the per-op bound the whole sizing rests on; reservations can still be created (quota-bounded only) and lock `R_p`, blocking GATE-HOT and the drain. Y-10 does not cover `maxSpendPerTx`. | P0 | Field gate, D-7, C-2 |
| S3-N7 | Proof-obligation summary counts do not reproduce the tables. 89 rows; recount PROVEN 38 / CONDITIONAL 36 / NOT PROVEN 9 rows (8 items) / REFUTED 3 rows + G-12 partial / SPECIFIED 3; summary claims 30/34/7/4/3 = 78. No counting rule for dual-status rows. VERDICT §1's "three unproven items" framing omits D-6 and S-10. | P1 | Proof obligations, VERDICT §1 |
| S3-N8 | Overclaimed statuses. W-6/W-8 (PROVEN while "given the gates ship"), S-2/S-4 (PROVEN as system properties while premises are conditional), C-1 (PROVEN without the `≠ 0` qualifier), U-3/U-4 (CONDITIONAL PASS for off-chain-dependent procedures — fails the no-off-chain-reliance rule), B2-7 (CONDITIONAL on an undecided M-A branch), C-3/C-6 (depend on `feeCeiling_p`, which has no storage — D-C4). | P1 | Proof obligations |
| S3-N9 | Adversary classes do not model the actual control plane. A5 conflates ≥8 distinct key-holders; the timelock does not exist; monitor/minter/deployer/reserver/guardian have no class (or the wrong one); clause (c) drops availability; clause (d) overstates solvency vs A6. | P0 | Theorem B-2′ |
| S3-N10 | Heartbeat mirror atomicity unspecified. T-39: defender heartbeat "mirrored to `pm_p` via `noteHeartbeat`" with no caller, no gas payer, no atomicity stated. If the mirror is a separate transaction, a window exists in which the defender is fresh but the paymaster's mirror is stale, and validation (which reads the paymaster mirror) false-halts. S-10 (`evaluateAndTrip` gas, ~3M at `W_p` = 86400 estimated) compounds this: at large windows the monitor may be priced out of evaluating. | P1 | B-STALE v2, S-5 |
| S3-N11 | "EntryPoint retries `postOp` once" is wrong for v0.7.0. The `_debitStream` comment (`GasPassPaymaster.sol:2027-2041`) and the R-1 narrative assume a retry. In canonical v0.7.0 there is none: on `postOp` revert, `_executeUserOp` catches and calls `_postExecution(postOpReverted, …)` once, and `_postExecution` skips `postOp` in that mode (`EntryPoint.sol:704-706`). Net effect (charge stands, ledgers blank) is the same, but any reasoning depending on a second `postOp` attempt is invalid. (Minor; touches O-E1's trigger description, not the verdict.) | P2 | O-E1 description, R-1 narrative |
| S3-N12 | Three coordinator decisions treated as settled while open. `createStream` branch (§8.3), count-cap expiry sweep (§8.2, "NOT specified here"), M-A rewire branch (§3.2 residual). Each is load-bearing and absent from the SPECIFIED list and from the transition table. | P1 | Proof obligations, transition table |

## 15. What survived / verified true

- **Option B topology itself** (per-policy deposits structurally isolating; B-TOP proof
  sound) — S3, and the 8.5.3-B re-audit's surviving finding, unchanged.
- **OVH measurement** (696–1,101, PASS vs <28,200 and ≤6,000) — S1 independently recomputed.
- **700k floor on every basis** (32.7–36.2% frame; 10.74–14.22% delta) — S1 independently
  reproduced; 650k passes frame / fails delta.
- **WORST/H_MIN_FLOAT arithmetic** (`W′`=1,310,600; `H_p`=0.0406286; `H_halt`=0.0394086;
  margin 0.0040286) — S1 verified; subject to the FRAME recompute already applied.
- **D-1 persistence** (mandatory reservation) — the one PASS in the 8.5.2 final review,
  unchallenged here.
- **Solvency itself** (no attack breaks `F ≥ 0`) — no sergeant found a solvency-breaking
  attack; S3's B-2′ critique is about the theorem's statement, not about `F ≥ 0`.
- **B-CONFIGURE's two-phase structure** enforced by ownership — S3.
- **S3 subtraction refutation** (binding postOp correction) and the **step-3 WORST→W′
  correction** — S3.
- **19B measurement discipline** (FRAME recompute, penalty identity, binding postOp
  correction) and the **reproducible setter inventory** (103/105 verified in spot-check;
  103 mutating count fully reproduced by S2).
- **D-S5 closed by this audit:** the `addStake` exemption premise (EntryPoint non-decreasing
  unstake delay) verified TRUE by S2 and S3 independently
  (`StakeManager.sol:73-95`, `:75-77`).
- **VERDICT §6 handoff** names the right attack targets — this audit followed it and the
  targets were the right ones.
- **Real fixes that landed in the 8.5.4 transition table:** T-23 (validation prefund debit,
  R9), T-18 (settle releases full `reservedAmount`, R2's `R_p` third), Y-2 gate
  contradiction fixed as a design decision (one floor `H_p`), Y-7 (`updatePolicy`) fixed
  as a specification subject to S3-N6, Y-9 (missing setters) fixed in the setter
  inventory, T-24 (bundle abort), T-61/T-62 (direct `withdrawTo`/`withdrawStake` keying).
- **Gas:** 19B 11/11 reproduced exactly; penalty gap G RESOLVED (closure exactly 0 on all
  7 variants); D-7b/C-4 reproduced; GasProfiles baseline exact.

## 16. Path forward — closers (all required; the stop condition triggers on any one)

1. **S3-N1:** one consistent `E_p` definition + a stated funding-time escrow credit (or
   equivalent), with D-1, GATE-HOT, and `SHORT_obs` re-derived from it; T-53's
   precondition (0) shown satisfiable at funding.
2. **S3-N2 / S1-N2:** a `SHORT_p` recording mechanism that survives a reverted `postOp`
   (it cannot live inside `postOp`), plus a `SHORT_obs` definition that excludes gated
   withdrawals/credits (or a false-halt margin that covers them, with the arithmetic
   shown); adopt the source draft's §2.3 state semantics verbatim into the deliverables
   (net since-reset `N_p`, re-baselining `resetCap()`, pinned `X_p`/`SHORT_p` mode mapping).
3. **O-E1:** a demonstrated real-`handleOps` `postOp`-revert trigger with a trace and a
   deposit delta — the strongest candidate is the mid-flight stream cancel/pause (S1's
   probe demonstrates the class; it is owner-gated in the default deployment, so either
   produce an A1-reachable trigger or take closer (b): restate the float rule and carry
   B-DRAIN v2 as defence-in-depth). Describe it without assuming a `postOp` retry (S3-N11).
4. **U-7:** the count-based detector proven and measured, or an explicit owner acceptance
   of bounded mitigation as the final posture (recorded, not inferred) — and U-3/U-4
   relabelled as NOT PROVEN as on-chain properties; close S2-N9 (name the
   timelock/owner-check mechanism or restate U-6 honestly), S2-N12 (bundler-beneficiary
   recovery analysis), S2-N13 (specify `rebaselineDeposit()` state transitions), S2-N15
   (sub-threshold detection hole + reconcile blocking).
5. **B2-9 / S3-N4:** a revised CH table closing or acknowledging CH-12–CH-25, and a
   transition table with counterparts for the ≈40 missing 8.5.3-B transitions (S3
   Appendix A), including the settle-failure, low-prefund, recording-failure, and
   ownership/role rows; correct the rows per §12.3 (state `ΔR_p = 0` in T-19, `ΔD_p` in
   T-55, the sweep-dependence in T-21, a defined gate for stake/native in T-56/T-57).
6. **S3-N6 / S2-N17:** a non-zero floor on lowering `maxSpendPerTx` in the field-gate
   table (or treat lower-to-0 as loosening, reverting while funded); fix the §5
   direction table.
7. **B-CONFIGURE:** rewrite §2.1 against the actual struct (no `maxUsers`, `windowSeconds`
   with 0 = none, `maxSpendPerTx == 0` = unlimited, global defender params, single
   defender instance) and either prove one-defender-per-policy deployment or redesign
   `C_p`/`T_p` storage; complete the §5 table (S2-N7); resolve the stake/native gate
   contradictions (S2-N3, S2-N4); resolve O-F2 (pick one ledger shape) and prove or drop
   the one-paymaster-per-policy premise (S2-N2).
8. **P-FREEZE-B:** correct the headline to 103 mutating (+ enumerated non-mutating), fix
   P-5 (S2-N10, direction split), and prove `fundedPolicyCount` maintainable or replace
   the shared-contract freeze key (S2-N14); decide the createStream branch, the
   count-cap expiry sweep, and the M-A rewire branch explicitly (S3-N12).
9. **S3-N7/N8:** a recount of the proof obligations under a stated rule; relabelling of
   W-6/W-8, S-2/S-4, C-1, C-3/C-6, B2-7 per §13; add D-3, U-3/U-4, C-3/C-6, B2-7,
   C-8(a) to the NOT PROVEN set; move B2-9 to REFUTED.
10. **S3-N9/N10:** A5 split by key-holder; the timelock instantiated (or removed as a
    primitive); heartbeat-mirror call graph specified; 21B measured.
11. **Gas:** pin `X_p` storage sharing + restate 15B (≤486,006 in the separate-counter
    branch) (S1-N7); measure `EP_OVERHEAD`/`CALL_OVERHEAD` on the B unit (16B)
    (S1-N6); fix the B-STALE clock to timestamps and pin the mirror (S1-N1, S1-N4);
    downgrade S-2 to CONDITIONAL or staff the evaluation cadence with a named keeper
    (S1-N5); restate D-3 with the `+ maskedAtMost_p` term (S1-N3); then execute the
    full 14B–22B measurement program on the shipping binary (O-E2).
12. **Then re-audit** the revised design before any implementation decision. No code
    changes were made by this audit and none are authorised by it.

## 17. Final verdict

# DESIGN FAIL — IMPLEMENTATION PROHIBITED

The design team's provisional verdict was correct, and this independent re-audit confirms
it on broader grounds: the accounting model's central definition is incoherent (S3-N1),
the drain recorder is unimplementable as specified (S3-N2), the channel enumeration is
refuted as complete (S3-N4), the configuration schema contradicts shipped code (S2-N5/N6),
and the proof-obligation labels systematically overclaim (S3-N7/N8). The O-E1 trigger
class is real and now demonstrated in real `handleOps` — but it is not reachable by the
stated A1 adversary in the default deployment, so the B-DRAIN v2 integration proof remains
unclosed. Implementation is prohibited until the closers in §16 are satisfied and a fresh
independent re-audit passes the revised design.

## Appendix — evidence index and method notes

- **Sergeant drafts (disposable, `/tmp/s854-reaudit/`):** `S1.md` (537 lines; probe
  `/tmp/s854-reaudit/harness/tests/gas/S1Oe1Probe.t.sol`, 2/2 PASS; traces
  `/tmp/s854-reaudit/traces/`), `S2.md` (195 lines), `S3.md` (807 lines, incl.
  Appendix A coverage mapping and Appendix B sources). `/tmp` is ephemeral; these drafts
  will not survive a VM restart. The committed deliverable in the repo is the durable
  record. S1's O-E1 probe is directly reusable by the parallel Phase 8.5.5 (P0 proof-gap
  closure) as evidence of the trigger class and its exact reachability boundary.
- **Design docs audited (commit `425d262`):** `PHASE_8_5_4_ARCHITECTURE_AND_THREAT_MODEL.md`,
  `PHASE_8_5_4_ACCOUNTING_MODEL.md`, `PHASE_8_5_4_TRANSITION_TABLE.md`,
  `PHASE_8_5_4_SETTER_INVENTORY.md`, `PHASE_8_5_4_ATTACK_TRACES.md`,
  `PHASE_8_5_4_PROOF_OBLIGATIONS.md`, `PHASE_8_5_4_GAS_METHODOLOGY.md`,
  `PHASE_8_5_4_TEST_MATRIX.md`, `PHASE_8_5_4_RESIDUAL_RISKS.md`,
  `PHASE_8_5_4_VERDICT.md`.
- **Prior audits:** 8.5.3-B re-audit (commit `d7129ac`, verdict FAIL — B-C14 DISPROVEN,
  70 transitions, 17 PASS / 13 FAIL / 40 NOT PROVEN; FRAME 6,545–6,644; binding postOp
  431,206; B-DRAIN/B-STALE/B-CONFIGURE/P-FREEZE-B/withdrawal gate FAIL; B-FUND bypassable
  via direct depositTo; cross-policy isolation FAIL for stake), 8.5.3 design (commit
  `6580af5`, provisional CONDITIONAL PASS).
- **Contracts read (HEAD `d7129ac`):** `contracts/GasPassPaymaster.sol` (2,514 lines),
  `contracts/GasPassRegistry.sol` (889), `contracts/SponsorshipReservation.sol` (935),
  `contracts/SelfDefendingController.sol` (729), `contracts/GasStreamController.sol`
  (532), `contracts/GasPassNFT.sol` (283), `contracts/TrustRegistry.sol` (462),
  `contracts/SponsorshipPolicy.sol` (244).
- **Canonical EntryPoint v0.7.0:** `sdk/node_modules/@account-abstraction/contracts/core/
  EntryPoint.sol` (`handleOps` :174-208, `_validatePaymasterPrepayment` :520-556,
  `_postExecution` :685-752, `_executeUserOp` :~100-160) and `core/StakeManager.sol`
  (`receive()` :42-44, `depositTo` :63-66, `addStake` :73-95, `withdrawStake` :112-127,
  `withdrawTo` :134-145).
- **Source drafts consulted (design team's working files, `/tmp/854-drafts/`):**
  `S1_DRAIN_STALE.md` §2.1–2.3, §2.8, §3.2–3.3, §3.6 and `S1_GAS.md` §4, §7 — cited
  where the deliverables diverge from them (S1-N1, S1-N2, S1-N4). These are ephemeral
  `/tmp` files; the contradictions are recorded here so they survive.
- **Method notes:** S1 independently re-executed the 19B harness (11/11 PASS, values exact)
  and the O-E1 probe (2/2 PASS) in a disposable `/tmp` harness copy; S2 used read-only
  greps and contract reads; S3 did not re-execute the Foundry harness (re-running writes
  build artifacts into the repo, which this read-only audit forbids) and assessed gas
  PROVEN items as reported measurements whose underlying EntryPoint semantics were
  verified from source — that limitation is stated per item in §13.2, not hidden.
  One permission request (S1, an exec approval) was granted once during this audit.
- **Repo state:** `git status` clean at the end of this audit except for this deliverable
  (to be committed by the coordinator).

*End of report. No repo file modified except this deliverable; no transaction, key, or
PHRS used; $0.*
