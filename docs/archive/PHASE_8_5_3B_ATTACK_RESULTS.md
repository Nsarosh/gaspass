# Phase 8.5.3-B — Adversarial Mechanism Audit + Cross-Policy Isolation

> Adopted sergeant report (Sergeant 3) of the Phase 8.5.3-B Independent Accounting Re-Audit. Coordinator synthesis: `PHASE_8_5_3B_ACCOUNTING_REAUDIT.md`. READ-ONLY audit; no code modified.

# Phase 8.5.3-B — Sergeant 3: Adversarial Mechanism Audit + Cross-Policy Isolation

**Role:** Sergeant 3 (Tasks 3 + 4). Independent adversarial review of the Phase 8.5.3
Option B design (commit `6580af5`).
**Scope:** READ-ONLY. No code changed, no deployment, no broadcast, no keys, no PHRS.
**Repo:** `~/workspace/pharos-gaspass/`, HEAD `6580af5`. Pharos Atlantic Testnet only
(chain 688689). EntryPoint v0.7.0 `0x0000000071727De22E5E9d8BAf0edAc6f37da032`;
canonical v0.7 source verified at
`sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` and
`StakeManager.sol`.
**Method:** Read all 8 design docs completely; read the 8.5.2 final adversarial review
(commit `d1a56ee`, all 12 sections + X-1–X-24) completely; cross-checked every
mechanism claim against the ACTUAL shipped code (`contracts/*.sol`,
`scripts/ConfigureGasPass.s.sol`). Arithmetic spot-checked by hand (noted where
verified). Missing evidence is treated as NOT PROVEN, never as a pass.

## 0. Ground truth first: what exists in code vs what is new specification

This distinction decides most verdicts below. The following B mechanisms have
**zero** presence in shipped code (repo-wide grep, HEAD `6580af5`):

| Mechanism | Grep result |
|---|---|
| Escrow ledger (`escrowBalance`, `creditEscrowFromFloat`, `totalEscrowOutstanding`) | No state, no functions. `postOp` (`GasPassPaymaster.sol:1824-1996`) debits no escrow; it calls `registry.recordSpend`, `reservation.settle`, `defender.recordSpend`. The 590,104 baseline containing no escrow debit is CONFIRMED in code. |
| `SHORT_p`, `IN_p`, `OUT_p` (B-DRAIN) | Zero hits. New state. |
| `unrecordedSpend_p` (B-U-COUNTER) | Zero hits. New state. |
| `capCommitted_p` (B-CAP-RESERVE) | Zero hits. New state. |
| `lastEvaluateAndTripAt`, `resetCap()` (B-STALE / cap reset) | Zero hits. New state/function. |
| `pointerAgreement_p()`, `B-POLICY-ID` (`policyId` immutable on paymaster) | Zero hits. New view / new immutable. |
| `setRequiresReservation` (P-FREEZE-B row 15) | Zero hits as a function. `requiresReservation` is a `SponsorshipPolicy` struct field (`contracts/SponsorshipPolicy.sol:90`), changed only via registry `updatePolicy` (`contracts/GasPassRegistry.sol:417`). |
| M7 (stream pause/cancel lock) | Zero hits for `liveByStream` or any live-reservation check. `pauseStream` (`contracts/GasStreamController.sol:257-268`) and `cancelStream` (`:359-376`) check only existence/cancelled/paused — no reservation state. The stream controller holds no reference to the reservation contract. |
| Combined withdrawal gate; `to == sponsor` custody; sponsor-change `D_p == 0` gate | `withdrawFromEntryPoint` (`GasPassPaymaster.sol:974-980`) is ungated and takes an arbitrary `to`. `updatePolicy` (`GasPassRegistry.sol:417-451`) has no `D_p` gate. |
| Timelock ownership | No timelock contract in repo. `ConfigureGasPass.s.sol:283` (`_preChecks`) still requires `paymaster.owner() == operator` (EOA shape). |

Consequences: every B mechanism is a **specification to be implemented**, not a
property of shipped code. A verdict of PASS below therefore means "sound as
specified" only where the specification is complete and its algebra closes; several
verdicts are FAIL/NOT PROVEN because the specification itself is incomplete or
self-contradictory. Nothing in this report authorises implementation.

## 0.1 Verdict summary

| # | Mechanism / claim | Verdict |
|---|---|---|
| 1.1 | B-DRAIN halt (SHORT_p identity + halt rule) | **NOT PROVEN** (formula as printed is vacuous; see BX-1) |
| 1.2 | B-DRAIN masking bound (~8% / ~13 ops) | **NOT PROVEN** as a worst-case bound (typical-case only; see BX-2) |
| 1.3 | B-DRAIN invariant I-DRAIN (`SHORT_p ≤ H_p + W′`) | **FAIL** as stated (intra-bundle multi-revert; see BX-3) |
| 1.4 | B-DRAIN false-halt / creep | **NOT PROVEN** (unmeasured, cumulative; ~4,050-op horizon) |
| 2 | B-STALE dead-man's switch | **FAIL** as specified (permissionless refresh defeats it) |
| 3 | B-CAP-RESERVE (δ_race = 0) | **NOT PROVEN** as specified (decrement set + admission check missing; fallback bound unenforced) |
| 4 | B-CONFIGURE (10-step + two-phase) | **FAIL** as specified (step 2 unimplementable; derivation unenforced on-chain; step 9 contradicts §6) |
| 5 | P-FREEZE-B (15-setter inventory) | **FAIL** as specified (count does not reproduce; 16th+ setters missed — same error class as 8.5.2) |
| 6 | Combined withdrawal gate (solvency conjunct) | **PASS** (Ψ_p ≥ 0 preserved) |
| 7 | Combined withdrawal gate (float-preservation claim) | **FAIL** (algebra false; gate preserves `D_p − R_p ≥ H_p`, not `F_p − R_p ≥ H_p`) |
| 8 | Withdrawal gate coverage ("every value-out path") | **FAIL** (`withdrawStake`, `withdrawNative` omitted) |
| 9 | B-CUSTODY + sponsor-change gate | **NOT PROVEN** as specified (new code, unimplemented; paymaster-field change ungated) |
| 10 | B-FUND funding gate | **NOT PROVEN** (bypassable via permissionless direct `depositTo`) |
| 11 | B-11 (`_isAllowedTarget` hard-exclusion) | **PASS** as specified (direction sound; shipped list confirms the gap) |
| 12 | M7 pause-variant drain closure | **NOT PROVEN** (no enforcement site specified anywhere) |
| 13 | Cross-policy (a) spend another's deposit | **PASS** (conditional on shared-code assumption) |
| 14 | Cross-policy (b) withdraw another's escrow | **FAIL** for stake; **PASS conditional** for deposit/escrow (iff B-CUSTODY ships) |
| 15 | Cross-policy (c) consume another's reservations | **PASS** on-chain, **qualified** (shared-reserver channel unstated) |
| 16 | Cross-policy (d) trigger another's recovery lock | **PASS** on-chain, **qualified** (shared guardian/monitor; correlated B-STALE halt) |
| 17 | Cross-policy (e) change another's parameters | **PASS** on-chain per-contract, **qualified** (shared registry admin + shared timelock owner) |

Arithmetic verified by hand: `H_p = 31 × 0.001309 = 0.040579` ✓;
`H_MIN = 10 × 0.001309 = 0.01309` ✓; 700k floor headroom floor-relative
`(700000−612104)/700000 = 12.56%`, `(700000−624104)/700000 = 10.84%` ✓;
650k `(650000−612104)/650000 = 5.83%`, `(650000−624104)/650000 = 3.98%` ✓;
masking `0.08 × 0.00122 = 0.0000976`, `0.001309 / 0.0000976 ≈ 13.4` ✓ (given the
8% figure); lock-exhaustion remainder `22 × 0.001309 = 0.028798 ≈ 0.0287` ✓.

---

# PART 1 — Adversarial mechanism audit

## 1. B-DRAIN — the unattributed-drain halt

Spec: `PHASE_8_5_3_DEFENDER_DESIGN.md` §4; invoked by Option B Design §5,
Accounting Proof §§2–4, Open Risks O-E1/O-E3.

### 1.1 Attack 1 — the identity as printed is vacuous (BX-1, NEW contradiction)

**Attack sequence.** Read the definition literally (Defender §4, lines 128–132):

```
SHORT_p = max(0, (D0_p + IN_p − OUT_p − S_p) − B_p)
```

where "`B_p` is the expected deposit balance implied by the recorded accounting
(`D0_p + IN_p − OUT_p − S_p`)". Substituting the definition of `B_p` into the
formula gives `SHORT_p = max(0, X − X) = 0` identically, for every state. The
halt rule "validation reverts when `SHORT_p > H_p`" can then never fire.

**Outcome.** The formula as printed is self-cancelling. The *intended* formula is
recoverable from the surrounding prose ("Any decrease in the deposit not explained
by `S_p` or `OUT_p` appears in `SHORT_p`", §4 "Formal reasoning"): it must be
`SHORT_p = max(0, expected − actual)` with `expected = D0_p + IN_p − OUT_p − S_p`
and `actual = entryPoint.balanceOf(pm_p)` read live — i.e. `B_p` must denote the
ACTUAL live balance, not the expected balance. One of the two definitions is wrong.
This is a specification error in the load-bearing identity of the mechanism, of the
same class as the 8.5.2 eq. 6 failure (a wrong equation in the accounting core).

**Verdict: NOT PROVEN** as specified. The mechanism cannot be implemented from the
printed formula; the implementer must guess which definition is wrong. If the
implementer takes the formula literally, B-DRAIN is dead code (halt never fires)
and the design's "PROVEN (as specified, unit level)" verdict in Defender §10 is
false.

**Falsification test.** Implement `SHORT_p` exactly as printed; drive 100 reverted
`postOp`s against a unit; assert `SHORT_p` stays 0 and validation never halts.
That test PASSES under the printed formula — which is precisely the falsification
of the design (the test the design's own §4 falsification test specifies, "assert
`SHORT_p` tracks the cumulative reverted charge", FAILS under the printed formula).

### 1.2 Attack 2 — evasion by direct EntryPoint deposit (IN_p bypass)

**Attack sequence.** `IN_p`/`OUT_p` are paymaster-maintained counters, incremented
only on the paymaster-mediated paths (`depositToEntryPoint`,
`withdrawFromEntryPoint`). But `EntryPoint.depositTo` is **permissionless**:
`StakeManager.sol:63-66` — `function depositTo(address account) public payable`,
no access control, any caller, any account. A deposit made directly against
`pm_p` raises the actual `D_p` without moving `IN_p`, so `expected − actual`
falls — `SHORT_p` is understated (masked) by exactly the direct-deposit amount.

**Outcome.** Evasion SUCCEEDS as a masking primitive — but it is self-funded
masking: the masker adds their own money to the policy's deposit, so net the policy
does not lose from the masking itself. Two consequences remain: (i) the same path
bypasses B-FUND entirely (see §10 below) — a sponsor can fund a miswired unit
without any check; (ii) any *legitimate* top-up that bypasses the paymaster
(e.g. a sponsor topping up via the EntryPoint directly, or a future funding script)
silently corrupts the `SHORT_p` baseline, and the corruption is permanent until
the next `resetCap()`. The design never mentions direct deposits; its "exact
accounting identity" claim (§4 "Formal reasoning") is false on this path.

**Verdict: NOT PROVEN** (identity incomplete). The fix is a monitor alert on
`Deposited(pm_p)` events not originating from `depositToEntryPoint`, plus a
re-baseline rule — neither is specified.

**Falsification test.** Fund a unit; deposit 0.01 ether directly via
`entryPoint.depositTo(pm_p)`; drive a reverted-`postOp` drain of 0.01 ether;
assert `SHORT_p == 0` (masked) — demonstrating the counter gap.

### 1.3 Attack 3 — intra-bundle multi-revert breaks I-DRAIN (BX-3, FAIL)

**Attack sequence.** The design's invariant I-DRAIN (Defender §4) states
"`SHORT_p ≤ H_p + W′` at all times (the halt fires at `H_p`, plus one in-flight
worst-case operation)". This assumes at most ONE worst-case revert can land after
the halt condition becomes true. That assumption is false under the EntryPoint's
two-loop `handleOps` (validate all, then execute all — confirmed in the 8.5.2
review §2.1, `EntryPoint.sol:174–196`): every validation in a bundle reads the
SAME pre-execution state. Construct: `SHORT_p = H_p` exactly (halt rule is strict
`>`, so validation still passes). A bundle containing N validated ops for policy
`p`, each of whose `postOp` reverts, charges `N × W′` to `D_p` in the execution
loop, with no re-validation in between. N is bounded only by live reservations
(10 per user, `SponsorshipReservation.sol:284`, `_checkLiveCount` `:884-887`) times
the number of authorised users — and `authorizeUser`
(`GasPassRegistry.sol:453`) has NO on-chain cap on the number of authorised users.
With 4 users × 10 reservations = 40 ops: `40 × 0.001309 = 0.0524` ether drained in
ONE bundle, against the claimed bound `H_p + W′ = 0.0419`. Moreover `handleOps`
is permissionless — anyone can submit such a bundle; the attacker need only be an
authorised user with quota (each reservation consumes their own quota, TTL ≤ 1 h,
`SponsorshipReservation.sol:273`), and the reverted charges are paid by the
POLICY (sponsored), not by the attacker. This is a zero-cost-to-attacker grief
bounded by `(10 × #users) × W′` per bundle, not by `H_p + W′`.

**Outcome.** Attack SUCCEEDS against the stated bound. The correct bound is
`SHORT_p ≤ H_p + N_bundle × W′`, where `N_bundle` is the bundle's validated-op
count for `p`. Via the cap admission (`capCommitted` counts all reserved `w_i`),
`N_bundle × W′ ≲ C_p`, so the honest bound is closer to `H_p + C_p` — much weaker
than `H_p + W′` whenever the cap is large (`C_p = D0 − H_p`). Note the design
*does* model the identical phenomenon for the hard cap (`δ_race ≤ (N−1) ×
maxSpendPerTx`, Defender §8) but assumes it away for B-DRAIN ("one more
worst-case revert"). The two treatments of the same two-loop race are
inconsistent.

**Verdict: FAIL** for I-DRAIN as stated. The halt still bounds the drain *across*
bundles; the first bundle after the threshold can exceed the claimed bound by
`(N−1) × W′`.

**Falsification test.** Fund a unit to `SHORT_p = H_p` (just at threshold);
submit one bundle with 40 validated ops (4 authorised users × 10 reservations)
whose `postOp`s revert; assert post-bundle `SHORT_p > H_p + W′`. (Integration
form is conditional on O-E1 — a reachable real-`handleOps` `postOp`-revert trigger,
which still does not exist; the unit-level form uses a test-double `postOp`.)

### 1.4 Attack 4 — masking bound is typical-case, not worst-case (BX-2)

**Attack sequence.** The design claims each settled op can mask "up to ~8% of WORST"
of `SHORT_p`, delaying the halt by "at most ~13 settled operations per masked
revert" (Defender §4). The 8% figure is asserted, never derived. Deriving it from
code: `settledCost = actualGasCost + postOpGasReserveCost`
(`GasPassPaymaster.sol:1856-1857`), where the reserve is the op's DECLARED
`pmPostOpGasLimit` (`:1346-1347`, `:1361`) — and validation enforces only a LOWER
bound on it (`≥ POST_OP_GAS_FLOOR`, `:1585-1587`). There is NO upper bound. The
over-record per settled op is `(declaredLimit − actualPostOpGas) × fee`, bounded
only via `worstCaseCost ≤ maxSpendPerTx` (validation check 8, which is itself
skipped when `maxSpendPerTx == 0` — 8.5.2 review §3 E9). At the fixture
(`maxSpendPerTx = WORST`), one settled op can over-record by up to ~`(1.1M − 612k)
× fee ≈ 40%` of WORST — five times the claimed 8%. The 8% figure is the
*floor-sized-reserve* case (`(700k − 612k)/1220k ≈ 7.2%`), i.e. the typical case,
not the worst case. Worst case, ~1–3 settled ops mask one revert, not ~13.

**Outcome.** The delay bound FAILS as a worst-case bound. The *total-loss* bound
survives: each masking op's over-recorded `settledCost` is counted in `S_p`, so
masking ops consume the hard cap `C_p` faster than the deposit falls — total loss
remains bounded by roughly `C_p + H_p + W′ + δ_race` (Defender §5). But in the
worst-case masking regime B-DRAIN adds almost nothing beyond the hard cap: the
drainer alternates revert/settle ~1:1, `SHORT_p` stays flat, and the halt fires
only after `C_p` is exhausted. The design does not state this.

**Verdict: NOT PROVEN** for the masking bound as stated. It must be re-derived as
a worst-case bound from `maxSpendPerTx`, or the design must bound the declared
`pmPostOpGasLimit` above (which would change the validation floors).

**Falsification test.** Settle ops with declared `pmPostOpGasLimit` near the
`maxSpendPerTx` limit and small actual postOp gas; measure `SHORT_p` slack created
per settled op; assert it exceeds 8% of WORST. (Requires the G-8-B suite; the
measurement does not exist.)

### 1.5 Attack 5 — false halt by cumulative creep (availability)

**Attack sequence.** The design asserts per-op `SHORT_p` creep from accounting noise
is "`≤ ~1e-5` ether per operation — negligible against `H_p ≈ 0.0405`" (Defender
§4). Creep is MONOTONIC and CUMULATIVE (`SHORT_p` never decreases except via
`resetCap()`), so "negligible per op" is the wrong comparison: at `1e-5`/op the
false-halt horizon is `0.0405 / 1e-5 ≈ 4,050` operations between resets. A busy
policy reaches that without any drain at all. The creep figure itself is asserted,
not measured — the likely source is the 10% unused-execution-gas penalty
(EntryPoint v0.7), whose inclusion in `actualGasCost` (hence in `S_p`) is never
established in the docs. Recovery from a false halt requires a timelock-only
`resetCap()` with the unit paused and `R_p == 0` (Defender §6) — a heavy,
multi-day recovery for a measurement artefact. No reset cadence is specified.

**Outcome.** False halt CANNOT be ruled out; the design provides no measurement and
no cadence. The failure direction is fail-closed (halt, not drain), so this is an
availability finding, not a solvency one — but B-DRAIN's purpose is to halt on
DRAIN, and a halt that fires on noise after ~4k ops is a false positive the design
does not bound.

**Verdict: NOT PROVEN.** Needs test 15B/19B to measure per-op creep (including the
penalty term) and a specified reset cadence (or a `SHORT_p` decay) before the
"negligible" claim can be accepted.

**Falsification test.** Settle 5,000 ops with zero reverts through real `handleOps`;
assert `SHORT_p` stays below `H_p` throughout. If it crosses, the creep bound is
falsified.

### 1.6 B-DRAIN — what survives

- The *direction* is sound: a reverted-`postOp` drain is invisible to `S_p`
  (verified: `recordSpend` at `GasPassPaymaster.sol:1941-1945` is inside `postOp`,
  which rolls back whole-frame on revert) and visible to a deposit-vs-recorded
  identity — once the identity is written correctly (BX-1).
- The total-loss bound (`C_p + H_p + W′ + δ_race`, Defender §5) survives via the
  hard cap, even under worst-case masking.
- The integration proof remains conditional on O-E1 (no demonstrated real-`handleOps`
  `postOp`-revert trigger — the G8 §B.2 gap, honestly conceded in the design).

## 2. B-STALE — the dead-man's switch

Spec: `PHASE_8_5_3_DEFENDER_DESIGN.md` §5; Option B Design §5; Open Risks O-E4,
O-B-10. Rule: validation reverts if `lastEvaluateAndTripAt` is older than `2W_p`.

### 2.1 Attack 1 — evasion: the drainer refreshes the timestamp (FAIL)

**Attack sequence.** `evaluateAndTrip()` in shipped code is PERMISSIONLESS:
`SelfDefendingController.sol:565-573` — "Permissionless auto-trip… Anyone may call
it". The B-STALE design never specifies restricting its caller, nor where
`lastEvaluateAndTripAt` is stored or who writes it (the name appears in Defender
§5 and Open Risks only; no storage location, no writer, no call site is specified).
Assume the natural implementation (timestamp updated inside `evaluateAndTrip`):
anyone — including the party conducting a reverted-`postOp` drain, a bot, or any
user — can call `evaluateAndTrip()` once per window at trivial gas cost and keep
`lastEvaluateAndTripAt` fresh forever. The switch then measures "has ANYONE called
`evaluateAndTrip()` recently", not "is the MONITOR alive". The drainer has every
incentive to ping it: it costs ~nothing and defeats the only mechanism that would
halt their drain on monitor outage.

**Outcome.** Evasion SUCCEEDS at trivial cost. B-STALE as specified provides ~zero
protection against a drainer who knows about it; it halts a policy only when
NOBODY (not even the drainer, a user, or a bot) calls a permissionless function
for `2W_p`. The design's claim that "the monitor's liveness is thus enforced
on-chain" (§5) is false under the shipped caller policy.

**Verdict: FAIL** as specified. The fix is to restrict the timestamp update to a
monitor role (or to record the CALLER and require it to be the monitor) — which
the design does not specify, and which would itself need a monitor-key management
story that does not exist anywhere in the package.

**Falsification test.** Stop the monitor; have an arbitrary EOA call
`evaluateAndTrip()` every `W_p`; advance time past `2W_p` from the monitor's last
call; assert validation still succeeds (switch defeated). This test PASSES (i.e.
the switch fails) under the specified design.

### 2.2 Attack 2 — false staleness (can a live system be declared stale?)

**Attack sequence.** Staleness is purely time-based (`now − lastEvaluateAndTripAt
> 2W_p`). An attacker cannot make a stored timestamp older, cannot prevent the
monitor's transaction from landing (no censorship power is assumed), and cannot
force `evaluateAndTrip()` to revert in a way that blocks the timestamp update
(the function does not check paused; its only revert path is `getSpendRate`
reverting when `windowSeconds > MAX_RATE_WINDOW` — a misconfiguration case, which
fails closed). The only other "false halt" vector is a guardian/admin tripping the
breaker or pausing — per-policy, fail-closed, and a trusted-role action, not a
forgery.

**Outcome.** False-stale attack FAILS. The failure mode is the reverse: monitor
outage halts the policy BY DESIGN (fail-closed, O-E4) — an availability cost the
design acknowledges but does not runbook (no recovery procedure, no override
decision recorded — O-E4 is P2/undecided).

**Verdict: PASS** on the false-trigger direction; the evasion direction (§2.1) is
where it fails.

### 2.3 Attack 3 — the latency gap (O-5) is not fixed

**Attack sequence.** At the maximum window `W_p = 86400` (24 h, permitted by
Defender §6 bounds), the staleness bound is `2W_p = 48 h`. A monitor outage of up
to 48 h does not halt the policy. A burst drain completes in minutes (the 8.5.2
review §6.5, O-5: "by the time the dead-man's switch pages, the drain it exists
to catch may already be complete"). B-STALE converts a PAGE into a HALT, but the
halt still arrives after `2W_p` — the latency gap is unchanged, only the response
is stronger. During the window the only bounds are the hard cap and the B-DRAIN
halt, not B-STALE. The factor 2 is unjustified anywhere in the docs (why 2
windows, not 1?).

**Outcome.** The 8.5.2 O-5 latency gap SURVIVES B-STALE. B-STALE's marginal value
is confined to the slow-drain-under-the-rate-threshold case after `2W_p` — and
even there it is evadable per §2.1.

**Verdict: NOT PROVEN** as a monitor-liveness guarantee. The design should state
plainly that B-STALE does not bound drain latency, and justify (or drop) the
factor 2.

**Falsification test.** Set `W_p = 86400`; stop the monitor; execute a burst drain
to the hard cap within 1 hour; assert validation still succeeds throughout the
first 48 h (demonstrating the gap). Note this test's drain is bounded by the cap —
the point is B-STALE contributes nothing inside its own window.

### 2.4 B-STALE — residual specification gaps

- Storage location / writer of `lastEvaluateAndTripAt`: unspecified. If it lives in
  the defender, the paymaster's validation must cross-call `def_p` to read it —
  call site, gas cost, and failure mode (fail-closed halt vs fail-open pass) are
  unspecified. The shipped validation already fail-closes on defender read failure
  (`GasPassPaymaster.sol:1668-1677`, `GlobalCapExceeded` on catch) — the design
  should state that B-STALE inherits that behaviour.
- Open Risks handoff item 9 (fresh timestamp, stale buckets) is NOT a live attack
  as specified: `getSpendRate` reads wall-clock buckets written by `recordSpend`,
  so a fresh `evaluateAndTrip()` always evaluates live data. No finding here; the
  handoff item can be closed on that reasoning.

## 3. B-CAP-RESERVE — the cap-reservation ledger (δ_race = 0)

Spec: `PHASE_8_5_3_DEFENDER_DESIGN.md` §8; Open Risks O-B-12. Rule: `reserve()`
increments `capCommitted_p` by `w_i`; `settle()`/release decrements it; validation
requires `(S_p − S0_p) + (unrecordedSpend_p − U0_p) + capCommitted_p + w_i ≤ C_p`;
"admissions then serialise through `reserve()` (chain-ordered transactions) and
`δ_race = 0`".

### 3.1 Attack 1 — the serialisation argument (sound core)

**Attack sequence.** Two `reserve()` calls in the same block: they are separate
transactions, executed sequentially; the second reads the first's updated
`capCommitted_p`. Two ops validated in one bundle both read pre-execution
`capCommitted_p` — but `capCommitted_p` was already incremented at `reserve()`
time (a prior transaction), so it already contains BOTH ops' `w_i`. The validation
check for each op therefore accounts for both. This part of the argument is SOUND
— chain ordering does serialise admissions, unlike the validation-time read of
`S_p` that creates `δ_race` in the first place.

**Outcome.** The core serialisation claim HOLDS — conditional on every validated op
having gone through `reserve()` (see §3.2) and on `capCommitted_p` being maintained
on every terminal transition (see §3.3).

### 3.2 Attack 2 — the requiresReservation == false bypass

**Attack sequence.** The `δ_race = 0` claim holds only if every admission goes
through `reserve()`. Policies with `requiresReservation == false` skip `reserve()`
entirely (`GasPassPaymaster.sol:2264`: `_requireReservationIfMandatory` returns
immediately; `SponsorshipPolicy.sol:90`, default false). For such a policy
`capCommitted_p` never increments and the validation check degrades to the
pre-B-CAP-RESERVE form with `δ_race ≤ (N−1) × maxSpendPerTx`. The design carries
D-1 ("persistent, per-policy") as the closure — but D-1 as carried requires
`requiresReservation == true` for FUNDED/escrowed policies, and the 8.5.3 docs
never state the D-1 predicate's exact form under B (escrowed? funded? all?).
If any funded policy can exist with `requiresReservation == false` (e.g. a legacy
policy, or a policy funded before D-1 is enforced), `δ_race = 0` fails for it.

**Outcome.** `δ_race = 0` is CONDITIONAL on a D-1 statement the package does not
write down for B. **Verdict: NOT PROVEN** as an unconditional claim.

**Falsification test.** Fund a policy with `requiresReservation == false`; submit
two ops in one bundle each passing the validation cap check; assert both settle
and total settled spend exceeds `C_p` by up to `maxSpendPerTx`.

### 3.3 Attack 3 — the decrement set is incomplete (stranding / double-count)

**Attack sequence.** The design specifies the decrement only for "`settle()`/release"
(Defender §8, line 270). The full terminal-transition set in shipped code is:
`settle()` (`SponsorshipReservation.sol:659`), `release()` (`:578`),
`releaseAll()` (`:600`, via `_release`), `releaseExpired()` (`:618`, permissionless),
`markFailed()` (`:634`), plus the postOp settle-REVERT case (settle is best-effort
try/catch in `postOp`, `GasPassPaymaster.sol:1923-1939` — on revert the reservation
stays live and `ReservationSettleFailed` is emitted). The design does not say:
(i) whether `markFailed` and `releaseExpired` decrement `capCommitted_p`;
(ii) WHERE the decrement lives (inside `reservation.settle()`/`_release()` vs in
the paymaster's `postOp` outside the try/catch). If the decrement lives inside
`settle()` and settle reverts, `capCommitted_p` strands high → admissions halt
permanently (fail-closed availability loss — the Open Risks handoff item 8
anticipates exactly this). If the decrement lives in both places, it double-counts
→ `capCommitted_p` understates (Solidity 0.8 checked arithmetic reverts on
underflow — fail-closed — unless the implementation saturates, in which case it
silently over-admits).

**Outcome.** The ledger's maintenance is underspecified on the exact transitions
that decide between "strands" and "over-admits". **Verdict: NOT PROVEN** as
specified. The fix is a transition table naming the decrement site for every
terminal transition (including settle-revert and expiry), with the invariant
"`capCommitted_p` equals the sum of live reservations' `w_i`" enforced by a test.

**Falsification test.** Reserve, then `markFailed()` the reservation; assert
`capCommitted_p` returns to its prior value. Reserve, let it expire, call
`releaseExpired()`; assert the same. Drive a postOp settle-revert; assert
`capCommitted_p` is unchanged-or-decremented exactly once (not stranded, not
double-decremented).

### 3.4 Attack 4 — no reserve-time cap admission check (cap-lock grief)

**Attack sequence.** The design puts the §8 check in VALIDATION only. `reserve()`
itself is specified to increment `capCommitted_p` with no cap check. An attacker
with quota reserves 10 worst-case ops (`10 × W′ ≈ 0.0131` ether of
`capCommitted_p`); if `C_p` is small (a unit funded just above `H_p` has
`C_p = D0 − H_p` small), `capCommitted_p` alone exceeds `C_p` and EVERY
validation for that policy fails until the reservations expire (TTL ≤ 1 h) or are
released. This is the B.1 grief re-expressed against the cap instead of the float:
one user blocks all users of one policy for up to 1 hour at the cost of their own
quota. (Bounded, priced, per-policy — like the float grief below target float —
but unaddressed: no 8.5.3 doc mentions a reserve-time cap check.)

**Outcome.** Attack SUCCEEDS as a bounded availability grief. **Verdict: NOT
PROVEN** — the design must either add the §8 check (or a `capCommitted_p + w_i ≤
C_p − (S_p − S0_p) − (unrec − U0_p)` check) to `reserve()`, or record the cap-lock
grief as an accepted residual with its bound.

**Falsification test.** Fund a unit with small `C_p`; reserve 10 × `W′` as one
user; assert a second user's validation reverts (cap-lock demonstrated); assert it
clears on expiry.

### 3.5 Attack 5 — the fallback δ_race bound rests on an unenforced U_p

**Attack sequence.** If B-CAP-RESERVE is NOT adopted (it is RECOMMENDED, not
required — Open Risks O-B-12, P1), the design carries
`δ_race ≤ (10·U_p − 1) × WORST`, where `U_p` is the per-policy concurrent-user
bound. `U_p` is a RECORDED parameter ("set at funding… the monitor alerts when
live reservations imply `u > u_p`", Accounting §7) — nothing on-chain enforces the
number of authorised users ≤ `U_p` (`authorizeUser` has no count cap). A sponsor
authorising 100 users makes the true bound `(10×100−1) × WORST ≈ 1.3` ether,
potentially exceeding `C_p` entirely. The bound is therefore monitor-only, not
on-chain.

**Outcome.** The fallback bound is NOT PROVEN as an on-chain guarantee.
**Verdict: NOT PROVEN** for the non-adoption branch. (Adopting B-CAP-RESERVE, as
recommended, removes this — which is an argument for making it REQUIRED, not
recommended.)

### 3.6 Minor: own-`w_i` double-count

The validation check adds `capCommitted_p + w_i`, but `capCommitted_p` already
includes the op's own reservation (incremented at its `reserve()`). The op's own
`w_i` is counted twice. This is fail-CLOSED (tighter cap), not a hole — but it
means the effective cap is `C_p − w_i` for a single op, and the design's formula
as written does not describe the implemented check. Note for the implementation
spec: either subtract the op's own reservation from `capCommitted_p` in the check,
or record the double-count as the intended conservatism.

## 4. B-CONFIGURE — the 10-step derivation + two-phase timelock script

Spec: `PHASE_8_5_3_DEFENDER_DESIGN.md` §9; Option B Design §8 (R-FLOAT correction);
Withdrawal §4.1. The 8.5.2 review's finding N7/X-19 was: the Configure script
still implements the OLD derivation (cap = funded deposit, threshold = cap/window)
with no validation, and the design listed no script change.

### 4.1 Step-by-step verification

| Step | What it requires | Check |
|---|---|---|
| 1 | `D0 := entryPoint.balanceOf(pm_p)`, live; `require(D0 > 0)` | Implementable. PASS. |
| 2 | `WORST_p := (callGasLimit_p + verificationGasLimit_p + preVerificationGas_p + pmVerificationGasLimit_p + pmPostOpGasLimit_p) × maxFeePerGas_p`, "read from the policy's gas limits (registry/paymaster), NOT hardcoded" | **FAIL — unimplementable as written.** The `SponsorshipPolicy` struct (`contracts/SponsorshipPolicy.sol:60-90`) has `maxGasPerTx`, `maxCallGasLimit`, `maxVerificationGasLimit`, `maxPreVerificationGas`, `maxSpendPerTx` — but NO `pmVerificationGasLimit`, NO `pmPostOpGasLimit`, and NO `maxFeePerGas` field anywhere. `maxFeePerGas` is a per-UserOp field, not a policy field. Two of the five terms and the fee do not exist on-chain in the named source. The implementable form is `WORST_p := policy.maxSpendPerTx` (the wei cap that bounds `worstCaseCost` at validation — `GasPassPaymaster.sol:1590-1592`, check 8), with the R1 fixture as the default. As written, `WORST_p` — and therefore `W′_p` (step 3), `H_p` (step 3), `C_p` (step 4) and `T_p` (step 6) — is uncomputable from the specified inputs. This is the same class of error as 8.5.2 X-16 (specifying a read from a source that does not exist). |
| 3 | `H_p := (10U+1) × W′_p` (coordinator's correction of S3's `10 × u_p × WORST_p`) | **Correction VERIFIED consistent** across all four docs that state it (Accounting §7, Defender §9 step 3, Design §4, Reservation §6). The correction changes BOTH the multiplier and the unit, and the docs agree. BUT it inherits step 2's breakage: `W′_p` per-policy is undefined (no on-chain derivation exists; the R2 opt-in `W′ = 0.001749` in Gas Analysis §4 is a manual recomputation, not a derivation). The correction is coherent; its input is not computable as specified. |
| 4 | `C_p := D0 − H_p`; `require(C_p ≥ ceil(1.25 × W_p))` | Arithmetic fine; the degenerate floor is numerically trivial (4,500 wei at `W = 3600`) and inherits the 8.5.2 review's seconds-vs-wei unit confusion without comment. Minor. |
| 5 | `W_p` from env, `600 ≤ W_p ≤ 86400`, `W_p % 60 == 0` | Implementable as script validation. PASS as specified — but NOTE the shipped `setSpendRateWindow` (`SelfDefendingController.sol:662-670`) has NO bounds check, so the script is the ONLY enforcement; a direct setter call bypasses it (see §4.3). |
| 6 | `T_p := floor(4 × C_p / (5 × W_p))`; env values accepted only if EQUAL to computed | Implementable. PASS as specified. Note: "if env exists" — absent env values skip the equality check, which is fine because step 7 applies COMPUTED values. |
| 7 | Apply via setters, "timelock-queued when owner == timelock" | See §4.2. The queuing itself is sound IF the owner is the timelock; the ownership-transfer step that gets it there is unspecified (§4.3). |
| 8 | Read back and assert the three defender parameters equal computed values | Implementable as script assertions. PASS — but a read-back failure happens AFTER the timelock ops executed; recovery is another timelock round (24 h). The design does not state the failure procedure. Minor. |
| 9 | `def_p.resetCap()` — snapshot `(D0_p, S0_p, resetAt_p)` | **FAIL — contradicts Defender §6.** §6 requires reset to be "timelock-only and requires the unit to be paused AND `R_p == 0`". A freshly deployed unit is UNPAUSED by default (OpenZeppelin Pausable), and the 10-step list contains no pause step. Step 9 as specified REVERTS on a fresh unit. The list must include pause → resetCap → unpause (all timelock-queued), or `resetCap` must exempt the first reset. Internal contradiction between §6 and §9 of the same document. |
| 10 | Assert `pointerAgreement_p() == true && pm_p.owner() == timelock` (B-FUND) | `pointerAgreement_p()` does not exist in code (new view). Its clause (vi) (spender authorisation) "may have no on-chain view" and "fails closed at validation" (Open Risks O-D2) — i.e. clause (vi) is specified to fail closed without saying what failing closed MEANS at funding time (does funding revert? presumably, but unstated). The owner assert is implementable. PASS with that caveat. |

### 4.2 Is the two-phase script enforceable on-chain, or does it depend on the operator?

The two-phase structure itself IS enforced on-chain — but not by the script. Once
`owner == TimelockController`, NOBODY can call the owner-only setters directly;
the only path is a timelock operation (proposer queues, 24 h `minDelay`, executor
executes). The script's "MUST revert when it detects timelock ownership" is a UX
guard, redundant with the chain. **That part is sound.**

What is NOT enforced is everything around it:

- **(a) Configure is optional.** Nothing on-chain requires Configure to ever run.
  B-FUND (Withdrawal §4) checks the defender EXISTS (`address(def_p) != 0`, code
  present) but NOT its parameter values. A unit can therefore be funded with the
  shipped defaults — `globalSpendCap = 0` (unlimited: `checkGlobalCaps` returns
  true immediately, `SelfDefendingController.sol:470-474`), `spendRateThreshold =
  0` (trip off: `evaluateAndTrip` no-ops, `:565-573`), `spendRateWindow = 0` —
  i.e. a fully disabled backstop, funded, live. The 8.5.2 finding N7 ("the
  corrected derivation is enforced nowhere") is NOT closed by B-CONFIGURE as
  specified: it is moved from a broken script to a correct-but-optional script.
  The on-chain enforcement gap is identical in kind. **This is the central
  B-CONFIGURE failure.** The fix is to add defender-parameter checks to B-FUND
  (e.g. `globalSpendCap == D0 − H_p`, `spendRateThreshold == floor(4C/5W)`,
  `600 ≤ W_p ≤ 86400`, or at minimum non-degenerate values) — none is specified.
- **(b) The ownership-transfer step is unspecified.** Deploy creates EOA-owned
  contracts (deploy script grants `DEFAULT_ADMIN_ROLE` to the deployer/admin;
  `ConfigureGasPass.s.sol:283` still requires `paymaster.owner() == operator`).
  Nothing in B-CONFIGURE specifies WHEN or HOW ownership moves to the timelock,
  who verifies the timelock's own configuration (`minDelay` 24 h, proposer ≠
  executor — O-D3 records the single-EOA collapse as an accepted residual, but no
  step asserts distinct proposer/executor), or what happens if Configure runs
  BEFORE the transfer (setters callable directly by the EOA — the exact shape the
  two-phase design exists to prevent). The ordering deploy → transfer → phase 1 →
  wait → phase 2 is inferable but never stated.
- **(c) The timelock anchor is not persistent.** B-FUND checks `owner == timelock`
  at funding time only. Post-funding, `transferOwnership` (two-step,
  `Ownable2Step`, `GasPassPaymaster.sol:404-408`) is NOT in the freeze table (§5
  below) and can move ownership to an EOA — after which all future owner actions
  (withdrawals, pauses, guardian changes) escape the 24 h delay. The anchor is a
  funding-time check, not an invariant.

**Verdict: FAIL** as specified. The step-3 correction is verified and the two-phase
mechanics are sound given timelock ownership, but the derivation is uncomputable
(step 2), unenforced at funding (§4.2a), internally contradictory (step 9 vs §6),
and missing the ownership-transfer step.

**Falsification tests.** (i) Run Configure with each violating env value in the §9
rejection list → must revert with the named reason (spec test; the script does not
exist yet). (ii) Deploy a unit, fund it WITHOUT running Configure → assert
`depositToEntryPoint` succeeds with defender parameters at zero (demonstrates
§4.2a — funding does not enforce the derivation). (iii) Run phase 2 step 9 on a
fresh unpaused unit → assert `resetCap()` reverts (demonstrates §4.2/step-9
contradiction). (iv) Attempt `WORST_p` computation from policy fields only →
assert two terms and the fee have no on-chain source (demonstrates step-2
unimplementability).

## 5. P-FREEZE-B — the 15-setter freeze table

Spec: `PHASE_8_5_3_WITHDRAWAL_AND_MIGRATION.md` §6. Claim: "The 8.5.2 inventory
listed 9 setters; S3 found 2 more (`setMaxAttemptsPerWindow`,
`setPaymasterCaller`) and the corrected inventory is 15." The 8.5.2 review (§5.1)
already proved the inventory was miscounted once ("all eight + two" header vs
nine setters). I re-enumerated from code.

### 5.1 The count does not reproduce under any reading

Enumerated state-changing admin/config functions in the per-policy contracts
(all `onlyOwner` / `DEFAULT_ADMIN_ROLE`, verified by grep):

- Paymaster (`GasPassPaymaster.sol`): `setRegistry` :818, `setDefender` :826,
  `setStreamController` :835, `setReservation` :847, `setPolicyAllowed` :873,
  `setLegacyPaymasterDataAllowed` :891, `setGuardian` :897, `setStream` :927,
  `clearStream` :941, `pause`/`unpause` :947/:956,
  `transferOwnership`/`acceptOwnership` (`Ownable2Step`, :404-408).
- Reservation (`SponsorshipReservation.sol`, `Ownable2Step` :205):
  `setRegistry` :434, `setStreamController` :442, `setPaymaster` :451,
  `setReserver` :459, `transferOwnership`/`acceptOwnership`.
- Stream (`GasStreamController.sol`, `Ownable2Step` :27): `setRegistry` :187,
  `setSpender` :203, `createStream`, `pauseStream` :257, `unpauseStream` :271,
  `cancelStream` :359, `transferOwnership`/`acceptOwnership`.
- Defender (`SelfDefendingController.sol`, AccessControl): `setRegistry` :630,
  `setPaymasterCaller` :639, `setGlobalSpendCap` :646, `setSpendRateThreshold`
  :654, `setSpendRateWindow` :662, `setMaxAttemptsPerWindow` :671,
  `grantRole`/`revokeRole` (inherited), `pauseAll` :493, `unpauseAll` :503,
  `tripCircuitBreaker` :517, `resetCircuitBreaker` :528.
- Registry (shared, AccessControl): `updatePolicy` :417, `createPolicy` :342,
  `activatePolicy` :364, `pausePolicy` :380, `revokePolicy` :392,
  `authorizeUser` :453, `revokeAuthorization`, `grantRole`/`revokeRole`.

Against the table's 15 rows:

- **Row 15 names a function that does not exist.** `setRequiresReservation`:
  zero hits as a function anywhere in the repo. The flag is a policy-struct field
  changed via `updatePolicy` — i.e. row 14's function. The table either
  double-counts `updatePolicy` or names a phantom. Either way the "15" is wrong:
  at most 14 distinct real functions are named.
- **Row 3 is incoherent.** "setPaymaster (any pointer setter) | paymaster /
  reservation / stream". The paymaster has no `setPaymaster`; the stream has no
  `setPaymaster`. Rows 1, 2, 4, 13 already name the paymaster's four pointer
  setters. If row 3 is a catch-all for "all other pointer setters", it covers
  `reservation.setRegistry` :434, `reservation.setStreamController` :442,
  `reservation.setPaymaster` :451 and `stream.setRegistry` :187 — but NOT
  `defender.setRegistry` :630 (the defender is not in row 3's contract list).
  Under the catch-all reading the distinct count is 14 rows + 4 = 18, not 15.
  Under the literal reading, four pointer setters are unnamed.
- **`defender.setRegistry` (:630) is missing in every reading.** This is the
  setter the 8.5.2 review PROVED critical (X-17/N5): re-pointing the defender's
  registry breaks `checkGlobalCaps` (which reads `registry.getTotalSpent()`,
  `:470-474`) and `recordSpend`'s caller gate (`_requirePolicyPaymasterOrAdmin`,
  `:714-722`). The 8.5.3 table repeats the exact omission class it claims to fix.
- **`stream.setRegistry` (:187) is missing in the literal reading.** Re-pointing
  the stream's registry auto-authorises the new registry as a spender AND revokes
  the old one (`GasStreamController.sol:187-202`) — it changes who may call
  `spendFromStream` (`:464`), i.e. who can drain stream quota bypassing paymaster
  accounting (the 8.5-MED-3 shape).

### 5.2 The 16th setter — and the ones after it

Beyond the pointer setters, the table omits the entire non-pointer admin surface:

| # | Setter | Contract / lines | Why it is security-critical |
|---|---|---|---|
| 16 | `defender.setRegistry` | `SelfDefendingController.sol:630` | Proven critical in 8.5.2 (X-17): breaks cap + `recordSpend` gating. |
| 17 | `reservation.setReserver` | `SponsorshipReservation.sol:459` | Controls who may `reserve()`/`markValidated()`/`markFailed()`/`release()`. A malicious reserver can `markFailed` others' live reservations (availability grief) and lock float (10/user). Cross-policy if the same relayer is authorised on all units (see Part 2(c)). |
| 18 | `transferOwnership` / `acceptOwnership` | Paymaster (`Ownable2Step` :408), reservation :205, stream :27 | Moves ownership away from the timelock post-funding (§4.2c). Two-step mitigates, does not prevent. |
| 19 | `grantRole` / `revokeRole` | Defender + registry (AccessControl) | Granting `GUARDIAN_ROLE` hands pause/trip power to an arbitrary address; granting `DEFAULT_ADMIN_ROLE` hands full admin. The defender's constructor grants admin to the deployer (`SelfDefendingController.sol:239`) — the role-transfer-to-timelock step is unspecified, as with ownership. |
| 20 | `paymaster.setGuardian` | `GasPassPaymaster.sol:897` | Hands the pause power (liveness halt) to a new address while funded. |
| 21 | `paymaster.setStream` / `clearStream` | `:927` / `:941` | Re-routes which stream a (policy, user) draws quota from / removes quota, changing live accounting without draining. |
| — | `stream.setRegistry` | `GasStreamController.sol:187` | See §5.1 (spender re-authorisation). Counted here if row 3 is read literally. |
| — | `reservation.setRegistry`, `reservation.setStreamController` | `:434`, `:442` | Pointer setters, unnamed in the literal reading. |

Not counted as misses (considered and set aside): `pause`/`unpause`,
`pauseAll`/`unpauseAll`, `tripCircuitBreaker`/`resetCircuitBreaker`,
`pausePolicy`/`revokePolicy`/`activatePolicy`, `authorizeUser`,
`createStream`/`pauseStream`/`cancelStream` — these are the emergency and
lifecycle controls whose use while funded is the point (freezing them would make
recovery impossible); `resetCircuitBreaker` re-enabling a tripped backstop is
admin-only/timelock-mediated and the B-DRAIN halt (which lives in validation, not
the breaker) is unaffected by it. Their exclusion is defensible; the exclusion
should be stated, not silently assumed. Note also the freeze key: the table keys
on `E_p > 0`, but under the B-SLIM fallback there is no `E_p` — the key would
need to be `D_p > 0`. Unstated.

**Verdict: FAIL** as specified. The inventory miscounts again (same error class as
8.5.2 §5.1, which the design claims to have corrected), row 15 names a phantom
function, `defender.setRegistry` — the setter with a PROVEN critical exploit path
— is missing, and the non-pointer admin surface is entirely absent.

**Falsification test.** Fund a unit; call each of `defender.setRegistry`,
`stream.setRegistry`, `reservation.setReserver`, `transferOwnership`,
`grantRole(GUARDIAN_ROLE, attacker)`, `setGuardian(attacker)`,
`setStream(policy, user, attackerStream)` → under the specified table, all must
revert; under the table as written, at least the first six succeed (the freeze
checks do not exist for them — indeed NO shipped setter has any freeze check at
all: P-FREEZE-B is 100% new code, so the test must be run against the
implementation, and the implementation spec must first be corrected to name them).

## 6. The combined withdrawal gate

Spec: Withdrawal §2, Accounting §5. Gate: `amount ≤ min(F_p − R_p, D_p − R_p −
H_p)`, both conjuncts on live state.

### 6.1 Solvency conjunct — PASS

`amount ≤ F_p − R_p` is exactly the Theorem B-1 induction step for withdrawals
(Accounting §2): `Ψ_p` falls by `amount` and stays `≥ 0`. Counterexample search:
the F-only attack from the 8.5.2 review (§4.1, N1) — `F = W′`, `R = W′`,
withdraw `W′` — now reverts under the first conjunct (`W′ > F − R = 0`). PASS.

### 6.2 Float-preservation claim — FAIL (BX-4, algebra false)

The design claims (Withdrawal §2.2): "The second conjunct preserves the float
target: after withdrawal, `F_p′ − R_p = F_p − R_p − amount ≥ H_p`." That step
requires `amount ≤ F_p − R_p − H_p`. But the gate's second conjunct is `amount ≤
D_p − R_p − H_p`. Since `D_p = F_p + E_p ≥ F_p`, the gate is WEAKER than the
claimed bound by exactly `E_p`.

**Counterexample (numbers).** `D_p = 0.1`, `E_p = 0.05`, `R_p = 0`, `H_p =
0.0405`. Then `F_p = 0.05` and the gate is `min(0.05, 0.0595) = 0.05`. Withdraw
`0.05` → `F_p′ − R_p = 0 < H_p`. The policy is left solvent but HALTED (no new
reservation can be admitted: the reserve gate `amount ≤ F_p − R_p` admits
nothing) — precisely the "solvent but halted" failure the design attributes to the
F-only gate ("S1/S2's `F_p − R_p` alone permits draining the float to zero").
Whenever `E_p ≥ H_p` the `min()` selects the FIRST conjunct and the second
conjunct is vacuous; whenever `E_p < H_p` the post-withdrawal float is `H_p −
E_p`, still below `H_p`. In NEITHER case does the gate imply `F_p − R_p ≥ H_p`
after withdrawal. What the second conjunct actually preserves is `D_p − R_p ≥
H_p` (total deposit above reservations) — a different invariant, and not the one
the design's I-WITHDRAW states ("`Ψ_p ≥ 0` AND `F_p − R_p ≥ H_p`"). The design's
own falsification test (Accounting §5) only exercises `E_p = 0`, where the two
conjuncts coincide — it is vacuous for the interesting case.

**Fix (one of):** (a) change the second conjunct to `F_p − R_p − H_p` (then the
gate is simply `amount ≤ F_p − R_p − H_p`, since `F_p ≤ D_p`); or (b) restate
the invariant as `D_p − R_p ≥ H_p` and accept that the hot path can leave a
policy solvent-but-halted, with the timelocked drain as the only recovery — in
which case the "hot path vs drain procedure" distinction collapses and the design
must say so.

**Verdict: FAIL** for the float-preservation claim as specified. Solvency holds;
liveness-after-withdrawal does not.

### 6.3 The gate makes the drain procedure unexecutable (BX-5)

Withdrawal §3.3 step 3 queues a timelock operation `withdrawFromEntryPoint(D_p)`
to `sponsor(p)` — the SAME function the gate governs, with no exemption stated.
With `R_p = 0`, `E_p = 0` (drained per the procedure's own step 2): the gate is
`min(D_p, D_p − H_p) = D_p − H_p < D_p`, so withdrawing `D_p` REVERTS. The full
drain is impossible through the gated function. Either a separate ungated
timelock-only drain function must exist (unspecified), or the gate must exempt
timelock callers (unspecified — and an exemption re-opens the exact hole the gate
closes, unless it is conditioned on `R_p == 0 && E_p == 0 && paused`, which is
also unspecified). The design's §2.1 ("Every value-out path… requires [the gate]")
and §3.3 (drain via the same function) are mutually inconsistent as specified.

**Verdict: NOT PROVEN** (unimplementable as specified). **Falsification test:**
pause a unit, wait for `R_p == 0`, `E_p == 0`, queue `withdrawFromEntryPoint(D_p)`
via the timelock → must succeed for §3.3 to be executable; under the §2.1 gate
it reverts.

### 6.4 "Every value-out path" is false — `withdrawStake` and `withdrawNative` omitted (BX-6)

The gate is specified for `withdrawFromEntryPoint` and `creditEscrowFromFloat`
only. Two further value-out paths exist in shipped code, both `onlyOwner`,
both taking an ARBITRARY `to`, both ungated and unmentioned in every 8.5.3 doc:

- `withdrawStake(address payable to)` — `GasPassPaymaster.sol:1013-1016`. Moves
  the policy's STAKE (0.1 ether minimum, 1.0 recommended — comparable to the float
  itself) to any address, after `unlockStake()` (`:1008-1010`) + delay. No gate,
  no custody rule. A shared owner (see Part 2) can withdraw every policy's stake
  to an arbitrary address. Note the stake is NOT part of `D_p`, so the gate's
  conjuncts would not bound it even if applied.
- `withdrawNative(address payable to, uint256 amount)` — `:1020-1028`. Moves the
  paymaster's raw PHRS balance (normally ~0, since funding forwards to the
  EntryPoint — but a mistaken direct transfer sits here, and the function's
  existence is a standing arbitrary-`to` path).

**Verdict: FAIL** for the coverage claim. The fix is to route both through the
custody rule (stake withdrawals to `sponsor(p)` only, timelock-gated) or to name
them as accepted residuals with bounds. `creditEscrowFromFloat` additionally has
two inconsistent gate statements: Accounting §2's table gives its gate as
`amount ≤ F_p − R_p − H_MIN_FLOAT_p`, while Withdrawal §2.1 applies the combined
`min(F_p − R_p, D_p − R_p − H_p)` — different floors (`H_MIN` vs `H_p`), never
reconciled.

### 6.5 B-CUSTODY + sponsor-change gate — NOT PROVEN as specified

- B-CUSTODY (`to == sponsor(p)`, read live from the registry): NEW code. The
  shipped `withdrawFromEntryPoint(to, amount)` takes an arbitrary `to`
  (`:974-980`). Direction sound; implementation status: specified, not shipped.
  Note the custody rule's own dependency: the sponsor address is registry state,
  so the rule is only as strong as the sponsor-change gate.
- Sponsor-change gate ("`updatePolicy` changing `sponsor(p)` reverts while `D_p >
  0`", Withdrawal §3.2): NEW code. Shipped `updatePolicy` (`GasPassRegistry.sol:
  417-451`) has no `D_p` check; sponsor change is admin-only + loosening-requires-
  PAUSED. Direction sound.
- **Gap: the PAYMASTER field is not gated.** `updatePolicy` can also change
  `policy.paymaster` (loosening, requires PAUSED — `SponsorshipPolicyLib.
  isLoosening`, `SponsorshipPolicy.sol:208`). The design gates sponsor changes
  while funded but never gates paymaster changes. Attack: pause policy → 
...[truncated 14025 chars]
---

# PART 2 — Cross-policy isolation

Method: for each of (a)–(e), the attack attempted and exactly why it fails — or
the attack that succeeds. Shared contracts in scope: `GasPassRegistry` (shared,
holds no funds, per-row state), `GasPassNFT` (shared, no funds), EntryPoint v0.7
(shared, audited), and the per-policy units. The paymaster code is shared
BYTECODE deployed P times; each instance has its OWN storage — there is no shared
state between instances (verified: no `delegatecall` to a shared implementation
with shared storage, no shared library storage; `Ownable2Step`/`Pausable`/
`ReentrancyGuard` state is per-instance).

## (a) One Paymaster spending another Paymaster's deposit — PASS

**Attack attempted.** (i) `pm_p` validates a UserOp and its `postOp` is charged
against `D_q`. (ii) `pm_p` calls `entryPoint.withdrawTo(to, amount)` to move
`D_q`. (iii) A user submits a UserOp naming `pm_p` as paymaster but `q`'s policy,
spending `q`'s escrow against `p`'s deposit (or vice versa).

**Why each fails.** (i) The EntryPoint charges the deposit of the PAYMASTER
address in the UserOp (`StakeManager.sol:134-142`: `withdrawTo` reads
`deposits[msg.sender]`; the `postOp` charge path debits the validating paymaster's
deposit — `min(actualGasCost, prefund)` against that paymaster's key). `pm_p`'s
ops can only ever be charged to `pm_p`'s key. (ii) `withdrawTo` withdraws
`msg.sender`'s OWN deposit; `pm_p` calling it moves `D_p`, never `D_q`. There is
no EntryPoint function that moves one account's deposit to another's control.
(iii) `postOp` requires `msg.sender == address(entryPoint)`
(`GasPassPaymaster.sol:1828`) so the context cannot be forged, and the escrow
access is keyed by the validated `policyId` pinned in `ctx` (8.5.2 review §3,
invariant (a) — confirmed, still holds under B since the pinning is unchanged).
`setPolicyAllowed` additionally requires `registry.getPolicy(policyId).paymaster
== address(this)` (`GasPassPaymaster.sol:873-881`), so `pm_p` cannot allowlist a
policy bound to `pm_q` at all.

**Residual.** The proof is conditional on R-B-SHARED (EntryPoint + registry + NFT
code correct) — the same assumption every paymaster design carries (Open Risks
O-B-7). The registry holds no funds, so a registry bug can misroute a ROW but
cannot move a deposit. **Verdict: PASS** (conditional on R-B-SHARED).

## (b) One Paymaster withdrawing another policy's escrow — FAIL for stake; PASS conditional for deposit/escrow

**Attack attempted.** (i) Owner of `pm_p` calls `pm_q.withdrawFromEntryPoint(to,
amount)`. (ii) Owner of `pm_p` calls `pm_p.withdrawFromEntryPoint(to, amount)`
with `to` = attacker, draining `p`'s escrow-backed deposit (the 8.5.2 §4.5
admin-custody path). (iii) Same via `withdrawStake` / `withdrawNative`.

**Why (i) fails.** `withdrawFromEntryPoint` is `onlyOwner` on `pm_q`
(`GasPassPaymaster.sol:974`); `pm_p`'s owner is not `pm_q`'s owner unless the
SAME timelock owns both — see the shared-operator caveat below. On-chain, the
caller check is per-instance. PASS on-chain.

**Why (ii) is conditional.** Under SHIPPED code the attack SUCCEEDS: the function
takes an arbitrary `to` with no custody rule. Under the DESIGN (B-CUSTODY,
Withdrawal §3) the recipient is derived live from the registry (`to ==
sponsor(p)`), so the withdrawal can only go to `p`'s sponsor — the theft
primitive does not exist in the interface. B-CUSTODY is NEW code (see §6.5), so
the verdict is conditional on it shipping together with the sponsor-change gate
(Withdrawal §3.2, also new). **Verdict: PASS conditional** on B-CUSTODY +
sponsor-gate shipping; **FAIL** as the code stands today.

**(iii) SUCCEEDS even under the design.** `withdrawStake` (`:1013-1016`) and
`withdrawNative` (`:1020-1028`) are omitted from the combined gate AND from
B-CUSTODY (BX-6). A shared owner can withdraw ANY policy's stake (0.1–1.0 PHRS)
to an arbitrary address. **Verdict: FAIL** for the stake path. This is the one
cross-policy value-out path that survives the whole 8.5.3 package as specified.

**Shared-operator caveat (applies to (i) too).** In any realistic deployment ONE
timelock owns all `pm_p` (the design's own §4.1 requires every unit's owner to be
"a TimelockController" — singular in practice). The shared timelock (or its
proposer/executor) can therefore withdraw from EVERY policy — bounded by
B-CUSTODY to each policy's own sponsor (no theft), but a mass withdrawal to the
rightful sponsors is still possible (availability attack; funds safe). Isolation
(b) holds against per-policy owners and against users; it does NOT hold against
the shared operator except through the custody rule. State this as the trust
assumption (see §11).

## (c) One policy consuming another policy's reservations — PASS on-chain, qualified

**Attack attempted.** (i) `pm_p` calls `res_q.settle(hash, amount)` to settle (and
thereby consume/free) `q`'s reservations. (ii) A user of `p` calls `reserve()` in
a way that locks `q`'s float. (iii) `pm_p`'s validation reads `R_q`.

**Why (i)–(iii) fail on-chain.** `settle()` is `onlyPaymaster` with a single
stored paymaster (`SponsorshipReservation.sol:659` + `:451`); `res_q`'s stored
paymaster is `pm_q`, so `pm_p`'s call reverts. This is the B-TOP proof
(Reservation §1), which is SOUND — a single `onlyPaymaster` slot cannot authorise
two paymasters, and the shipped code confirms the shape. `reserve()` writes only
the named `(policyId, user)` aggregates (`_reservedByUser`, `_reservedByPolicy`,
`_liveReservationCount` — `:551-563`); a reservation for `p` cannot address `q`'s
aggregates. `pm_p`'s validation reads `res_p` (its own stored pointer) and
`D_p`/`R_p` only. **Verdict: PASS** on-chain.

**Qualification — the shared reserver.** The reserver role is the cross-policy
channel the write-set enumeration omits. `reserve()` is `onlyReserverOrSelf(user)`,
`markValidated()`/`markFailed()` are reserver-only (`:565`, `:634`), and
`release()` admits any reserver (`:578-586`). In practice ONE relayer/SDK is
authorised as reserver on ALL `res_p` (via `setReserver`, `:459` — itself missing
from the freeze table, §5.2 #17). A compromised or malicious shared reserver can
`markFailed` live reservations across EVERY policy (each victim user's ops then
fail validation — availability grief, cross-policy) and can lock float across
policies (10 reservations per user per policy). Releasing FREES float (helps
others), so `release()` is not a grief vector; `markFailed` is. The design never
names the reserver as a trust assumption. Theorem B-2's write-set enumeration
("no transition of `U_p` changes `U_q`") is true of ON-CHAIN transitions and
silent about off-chain actors holding write access to multiple units. **Verdict:
PASS on-chain; the isolation claim must be restated as "conditional on the
reserver (and owner/admin/guardian) not being compromised".**

## (d) One policy triggering another policy's recovery lock — PASS on-chain, qualified

**Attack attempted.** (i) `p`'s reverted `postOp`s trip `q`'s B-DRAIN halt.
(ii) `p`'s spend trips `q`'s defender breaker / B-STALE halt. (iii) `p`'s user
calls `evaluateAndTrip()` to trip (or refresh) `q`'s defender.

**Why (i)–(ii) fail on-chain.** B-DRAIN state (`SHORT_p`, `D0_p`, `IN_p`,
`OUT_p`, `S_p`) is per-unit storage; the halt reads `SHORT_p` only. B-STALE
state (`lastEvaluateAndTripAt`) is per-unit. `def_p`'s `_totalSpent` and
`_spendPerMinute` buckets are per-instance (a single global total per DEFENDER
instance — `SelfDefendingController.sol:218` — which under B serves exactly one
policy, so per-instance == per-policy; the C5 shared-defender rejection is what
makes this true). `p`'s transitions cannot write `q`'s storage. **Verdict: PASS**
on-chain.

**Qualifications.** (1) `evaluateAndTrip()` is PERMISSIONLESS (`:565`), so anyone
— including `p`'s users — can call it on `def_q`. That call can only TRIP `q`'s
breaker when `q`'s spend rate actually exceeds its threshold (data-driven, not
forged), and can REFRESH `q`'s staleness timestamp (see §2.1 — the B-STALE
evasion). Tripping is fail-closed by design; refreshing is the evasion. Neither
is a cross-policy TRIGGER of a lock, but the permissionless surface is a
cross-policy CALL surface the design does not discuss. (2) A shared GUARDIAN
holding `GUARDIAN_ROLE` on all `def_p` (the deploy script grants roles per
contract; nothing forbids the same guardian everywhere) can `pauseAll` /
`tripCircuitBreaker` EVERY policy at once. (3) CORRELATED HALT: B-STALE
default-ON with ONE shared monitor means a monitor outage halts ALL policies
simultaneously after `2W_p` — not one policy triggering another's lock, but a
single shared dependency failing all locks together. The design treats B-STALE
per-policy and never states the correlated-halt consequence. **Verdict: PASS
on-chain, with the shared-guardian / shared-monitor qualifications.**

## (e) One policy changing another policy's security parameters — PASS on-chain per-contract, qualified via shared admin

**Attack attempted.** (i) Owner of `pm_p` calls `def_q.setGlobalSpendCap(0)` /
`pm_q.setPolicyAllowed(...)` / `res_q.setPaymaster(...)`. (ii) Sponsor of `p`
calls `updatePolicy(q, …)` to change `q`'s caps, targets, paymaster or sponsor.
(iii) Admin changes `q`'s parameters via the shared registry.

**Why (i) fails on-chain.** Every setter is `onlyOwner` (per-instance) or
`DEFAULT_ADMIN_ROLE` (per-instance) — `pm_p`'s owner holds no role on `q`'s
contracts. PASS on-chain.

**Why (ii) fails.** `updatePolicy` requires `_requireSponsorOrAdmin(policyId,
stored.sponsor)` — `p`'s sponsor is neither `q`'s sponsor nor the admin. PASS.

**Why (iii) SUCCEEDS by design.** The registry admin (the timelock, per §4.1)
can `updatePolicy` ANY policy: tighten caps immediately, or pause-then-loosen
(raise caps, add targets, extend expiry, change paymaster/sponsor — loosening
requires PAUSED, `GasPassRegistry.sol:417-451`). It can `authorizeUser` /
`revokeAuthorization` any user under any policy, and `pausePolicy` /
`revokePolicy` any policy. Likewise the shared timelock owner of all `pm_p` can
change any unit's parameters via queued operations (subject only to the freeze
table — which, per §5, is incomplete). So parameter isolation holds against
users, sponsors of OTHER policies, and per-policy owners — and does NOT hold
against the shared registry admin or the shared timelock owner. That is the
deployment's trust model, and it must be stated: **under B, "isolation" means
isolation of USER-LEVEL and POLICY-LEVEL faults and of CODE faults (one unit's
bug affects one policy); it does not mean isolation from the operator.** The
design's Theorem B-2 proof ("holds by construction of the topology") never
mentions the shared operator, and its exception list (R-B-SHARED) covers shared
CODE but not shared ROLES. **Verdict: PASS on-chain per-contract; the theorem
statement must be qualified with the shared-operator assumption.**

---

# New contradictions found (this review)

| ID | Contradiction | Locations |
|---|---|---|
| BX-1 | B-DRAIN identity as printed is vacuous: `B_p` defined as the expected balance makes `SHORT_p ≡ 0` identically | Defender §4 lines 128–132 |
| BX-2 | B-DRAIN masking bound (~8% / ~13 ops) is typical-case, not worst-case: reserve is the DECLARED `pmPostOpGasLimit` with no upper bound, so worst-case masking is up to ~`maxSpendPerTx` per settled op | Defender §4; `GasPassPaymaster.sol:1346-1347, 1585-1587, 1590-1592` |
| BX-3 | I-DRAIN (`SHORT_p ≤ H_p + W′`) false for intra-bundle multi-revert: all validations in a bundle read pre-execution state, so one bundle can drain `N × W′`; honest bound is `H_p + N_bundle × W′` (≲ `H_p + C_p`) | Defender §4; EntryPoint two-loop (`EntryPoint.sol:174–196`); `SponsorshipReservation.sol:284` |
| BX-4 | Combined withdrawal gate does NOT preserve `F_p − R_p ≥ H_p` (proof step false); it preserves `D_p − R_p ≥ H_p`. Gate permits draining the float to zero whenever `E_p ≥ H_p` | Withdrawal §2.2; Accounting §5 (falsification test covers only `E_p = 0`) |
| BX-5 | The gate (§2.1, "every value-out path") makes the §3.3 full-drain procedure unexecutable through the same function (`D_p > D_p − H_p`) — no drain function or exemption specified | Withdrawal §2.1 vs §3.3 |
| BX-6 | "Every value-out path" omits `withdrawStake` (arbitrary `to`, ungated) and `withdrawNative` (arbitrary `to`, ungated) | `GasPassPaymaster.sol:1013-1016, 1020-1028`; Withdrawal §2.1 |
| BX-7 | B-CONFIGURE step 2 references policy fields that do not exist (`pmVerificationGasLimit`, `pmPostOpGasLimit`, `maxFeePerGas`); `WORST_p` uncomputable as specified | Defender §9 step 2; `contracts/SponsorshipPolicy.sol:60-90` |
| BX-8 | B-CONFIGURE step 9 (`resetCap()`) contradicts Defender §6 (reset requires paused + `R_p == 0`); the 10-step list has no pause step, so step 9 reverts on a fresh unit | Defender §9 step 9 vs §6 |
| BX-9 | P-FREEZE-B "15" does not reproduce: row 15 names a non-existent setter (`setRequiresReservation`); row 3 is incoherent; `defender.setRegistry` (proven critical in 8.5.2 X-17) missing; non-pointer admin surface absent — same error class as 8.5.2 §5.1 | Withdrawal §6; `SelfDefendingController.sol:630`; `SponsorshipReservation.sol:459`; `GasPassPaymaster.sol:897, 927, 941` |
| BX-10 | B-FUND / B-R1c / B-R4 are bypassable via permissionless direct `entryPoint.depositTo` — the funding gate is normal-path only, and direct deposits corrupt the B-DRAIN `IN_p` baseline | Withdrawal §4; `StakeManager.sol:63-66`; Defender §4 |
| BX-11 | B-STALE is evadable because `evaluateAndTrip()` is permissionless — the switch measures "has anyone called it", not "is the monitor alive"; storage location/writer of `lastEvaluateAndTripAt` unspecified | Defender §5; `SelfDefendingController.sol:565-573` |
| BX-12 | `creditEscrowFromFloat` has two inconsistent gates: `F_p − R_p − H_MIN_FLOAT_p` (Accounting §2 table) vs the combined `min(F_p − R_p, D_p − R_p − H_p)` (Withdrawal §2.1) | Accounting §2 vs Withdrawal §2.1 |
| BX-13 | M7 (pause-variant drain closure) has NO specified enforcement site in the package: not in stream-controller code, not in any 8.5.3 doc; `_streamWiringStatus` does not check paused | `GasStreamController.sol:257-268, 359-376`; `GasPassPaymaster.sol:2360-2401`; 8.5.3 docs (M7 named only as "mandatory"/"non-droppable") |
| BX-14 | The shipped `checkGlobalCaps` call in validation reads the REGISTRY's GLOBAL total (`registry.getTotalSpent()`), a cross-policy channel that survives into B unless explicitly retired — the design never states the fate of that call site, while B-SETTLED claims registry figures are "never an input to a defender decision" | `GasPassPaymaster.sol:1668-1677`; `SelfDefendingController.sol:470-474`; Defender §1; `GasPassRegistry.sol:837` |
| BX-15 | B-CAP-RESERVE specifies the decrement only for settle()/release; `markFailed`, `releaseExpired`, settle-revert, and the decrement SITE are unspecified (strand vs double-count) | Defender §8 line 270; `SponsorshipReservation.sol:578-659`; `GasPassPaymaster.sol:1923-1939` |
| BX-16 | No reserve-time cap admission check: `capCommitted_p` can exceed `C_p` via reserves alone, blocking all validations until expiry (cap-lock grief, ≤ 1 h) | Defender §8; Reservation §6 (float gate only) |

Resolved/verified in passing (not contradictions): the S3 B-SLIM subtraction
refutation is CORRECT (postOp debits no escrow in shipped code —
`GasPassPaymaster.sol:1824-1996` — so the 590,104 baseline contains nothing to
subtract); the step-3 WORST→W′ correction is CONSISTENT across all four docs that
state it; B-TOP (shared `settle()` cannot serve P paymasters) is SOUND; the 700k
floor arithmetic is correct under the floor-relative headroom convention; the
8.5.2 review's pause-not-cancel finding is correctly carried in the design's prose
but its closure (M7) is unspecified (BX-13); Open Risks handoff item 9 (fresh
timestamp / stale buckets) is not a live attack — `getSpendRate` reads wall-clock
buckets, so a fresh `evaluateAndTrip()` evaluates live data.

## Trust assumptions Option B actually relies on (stated explicitly)

1. **R-B-SHARED (code).** EntryPoint v0.7.0, `GasPassRegistry`, `GasPassNFT` code
   is correct. A bug in any of them affects all policies (registry row-mixup,
   EntryPoint accounting). Same assumption as every paymaster design; stated in
   Accounting §3, adopted here.
2. **Shared operator (roles) — NOT stated in the design, must be added.**
   One timelock (proposer/executor), one registry admin, one reserver/relayer,
   possibly one guardian and one monitor serve ALL policies. Isolation (a)–(e)
   holds against users, per-policy sponsors, and per-policy code faults — NOT
   against the shared operator: it can pause/revoke any policy, withdraw every
   policy's float (to each policy's own sponsor, given B-CUSTODY) and every
   policy's STAKE (to an arbitrary address — BX-6), change any policy's registry
   parameters, trip every defender, and (via the shared reserver) `markFailed`
   reservations across all policies. "Isolation by construction" is true of the
   MONEY topology (one deposit per paymaster, enforced by the EntryPoint) and
   false of the CONTROL topology (one operator for all units). The design's
   Theorem B-2 must be restated with this qualification.
3. **Monitor liveness (partial).** The ~80% early trip depends entirely on the
   monitor calling `evaluateAndTrip()`; the hard cap and (if fixed) B-DRAIN do
   not. B-STALE converts monitor outage into a halt, not into safety — and is
   evadable as specified (BX-11).
4. **Measurement assumptions (provisional).** FRAME ≤ 5,000, OVH ≤ 6,000,
   validation ≤ 270,000, binding postOp 612,104/624,104, creep ≤ 1e-5/op,
   masking ~8% — ALL unmeasured on a B unit (O-E2/O-B-1/O-B-2). Every theorem
   conditioned on them (B-C1, B-C4, B-C6, B-C7) is provisional until G-8-B runs.
   The G-8 test-19 harness was deleted (`/tmp` filled); it must be rebuilt.
5. **B-C14 (open).** No transition outside the Accounting §2 table exists in the
   shipped code — NOT PROVEN by the design's own admission. This re-audit did not
   complete that enumeration either (it is Sergeant 1's scope); the withdrawal
   paths found here (`withdrawStake`, `withdrawNative` — BX-6) are exactly the
   kind of transition the table omits, which suggests the enumeration will find
   more.
6. **Funding/owner inputs (unrecorded).** Stake choice (0.1 vs 1.0), held PHRS
   budget, per-policy `U`/`u_p`, monitor staffing, B-STALE override decision
   (O-F1, O-D4, O-E4, O-B-5) — none recorded. The `P_max` budget formula cannot
   be evaluated without them.
7. **D-1 form under B (unstated).** Whether `requiresReservation == true` is
   required for ALL funded policies (needed for B-CAP-RESERVE's δ_race = 0 and
   for M1) or only escrowed ones is never written down in the package.

## Overall verdict (Sergeant 3)

**NOT A DESIGN PASS. Do not implement on this specification.**

The Option B topology itself survives: per-policy deposits are structurally
isolating for (a), (c), (d), (e) on-chain, the B-TOP proof is sound, the S3
subtraction refutation is correct, and the step-3 W′ correction is consistent.
But the mechanisms that are supposed to make B SAFE as specified fail or are
unproven at the specification level — and several failures are the SAME error
class the 8.5.2 review already caught once (a miscounted setter inventory, a
wrong gate equation, an unenforced derivation, a missing enforcement site):

- B-DRAIN's identity is printed vacuous (BX-1), its invariant is false for
  intra-bundle reverts (BX-3), and its masking bound is typical-case (BX-2).
- B-STALE is evadable by design (BX-11).
- B-CAP-RESERVE's δ_race = 0 is conditional on an unstated D-1 form and an
  incomplete decrement set (BX-15), with no reserve-time admission check (BX-16).
- B-CONFIGURE's derivation is uncomputable (BX-7), unenforced at funding, and
  internally contradictory (BX-8).
- P-FREEZE-B miscounts again and omits the setter with a proven critical exploit
  path (BX-9).
- The combined withdrawal gate does not preserve what it claims (BX-4), makes
  the drain procedure unexecutable (BX-5), and omits the stake path (BX-6).
- B-FUND is bypassable by permissionless direct deposit (BX-10); the pause-drain
  closure has no enforcement site (BX-13); the shipped global-basis cap call's
  fate is unspecified (BX-14).

**Minimum bar for re-review:** fix BX-1, BX-3, BX-4, BX-7, BX-9, BX-11 (all are
specification edits, no new measurement); add the missing gates (defender
parameter checks in B-FUND; `withdrawStake`/`withdrawNative` custody;
paymaster-field change gate; reserve-time cap check; `capCommitted` transition
table; M7 enforcement site; `checkGlobalCaps` retirement); and restate Theorem
B-2 with the shared-operator assumption. The measurement blockers (G-8-B suite,
O-E1 trigger) remain P0 regardless.

## Traceability

- Design docs read in full: `PHASE_8_5_3_OPTION_B_DESIGN.md`,
  `PHASE_8_5_3_ACCOUNTING_PROOF.md`, `PHASE_8_5_3_RESERVATION_SECURITY.md`,
  `PHASE_8_5_3_WITHDRAWAL_AND_MIGRATION.md`, `PHASE_8_5_3_DEFENDER_DESIGN.md`,
  `PHASE_8_5_3_GAS_ANALYSIS.md`, `PHASE_8_5_3_ARCHITECTURE_DECISION.md`,
  `PHASE_8_5_3_OPEN_RISKS.md` (commit `6580af5`).
- Prior review read in full: `PHASE_8_5_2_FINAL_ADVERSARIAL_REVIEW.md` (commit
  `d1a56ee`, §§1–12, X-1–X-24).
- Code verified by direct read (HEAD `6580af5`, no modifications): listed file:
  line citations throughout. Key greps: zero hits for `escrowBalance`,
  `creditEscrowFromFloat`, `SHORT_p`, `unrecordedSpend`, `capCommitted`,
  `lastEvaluateAndTripAt`, `resetCap`, `pointerAgreement`, `setRequiresReservation`,
  `liveByStream` in `contracts/` and `scripts/`.
- No transactions, deploys, broadcasts, keys, or PHRS used. All Foundry/forge
  work: none required (no new measurements were run; arithmetic was hand-checked
  and is marked as such).
