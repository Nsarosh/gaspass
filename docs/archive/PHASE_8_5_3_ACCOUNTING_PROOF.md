# Phase 8.5.3 — Accounting Proof for Option B

**Status:** DESIGN ONLY. Companion to `PHASE_8_5_3_OPTION_B_DESIGN.md`.
**Sources:** S1 (Accounting + Gas) draft, S2 §1, S3 §D–§E; 8.5.2 review §§2–4, 8.5.2 design
§§4–6, G8 measurement doc.
**Ledger shape:** B-LEDGER primary (single-balance escrow ledger, B-L1); B-SLIM/B0 fallback
proved in §8. All theorems are stated per policy `p`; the policy index is dropped only
where the statement is policy-local.

## 0. Notation

| Symbol | Meaning |
|---|---|
| `D_p` | EntryPoint deposit of `pm_p` (wei). The only money of unit `U_p`. |
| `E_p` | Escrow ledger balance inside `pm_p` (B-LEDGER). `0 ≤ E_p ≤ D_p`. |
| `F_p` | Float: `F_p = D_p − E_p`. |
| `R_p` | Outstanding reservations against `U_p` (sum of live `amount`s). |
| `R*_p` | `R_p` plus the in-flight worst-case cost of the operation currently validating (`w_i ≤ W′`). |
| `Ψ_p` | Solvency potential: `Ψ_p = F_p − R*_p`. Invariant I-E2-R_p: `Ψ_p ≥ 0`. |
| `WORST` | 0.00122 ether = 1,220,000 gas at 1 gwei. `ESCROW_MAX_GAS_PER_TX`. |
| `W′` | 0.001309 ether = 1,309,000 gas. `W′ = WORST + FRAME + OVH + debit + penalty` (R1 fixture). |
| `FRAME` | 5,000 gas provisional (R-FRAME). EntryPoint frame overhead above the paymaster's own accounting. |
| `OVH` | 6,000 gas. True `_postExecution` entry overhead measured 5,000–5,267. |
| `S_p` | Settled spend recorded by `def_p` since last cap reset (`S0_p` at reset). |
| `C_p` | Defender cap for policy `p` (see Defender Design). |
| `H_p` | Float target: `(10U+1)·W′`, `U` = per-policy concurrent-user bound (default 3). |
| `H_MIN_FLOAT_p` | 10 × W′ = 0.01309 ether. Absolute minimum liveness floor. |
| `N_p` | Number of users whose worst-case load the float covers at target. |

EntryPoint v0.7.0 semantics used throughout (canonical implementation, no `postOp`
retry; `PostOpReverted` is an error, not an event; deposit charged
`min(actualGasCost, prefund)`; state rollback on revert).

## 1. The falsified equation — why 8.5.2's eq. 6 failed and what replaces it

The 8.5.2 design's eq. 6 asserted `S′ ≤ W′` where `S′` is the settled cost of an
operation and `W′` the worst-case bound. The final adversarial review falsified it: the
EntryPoint's frame overhead (~1–3k gas) sits **outside** the paymaster's metered frame, so
the paymaster's own accounting of `S′` undercounts the true charge by the frame. The
review measured the design-formula OVH at ≈ 700–1,100 gas but the true `_postExecution`
entry overhead at ≈ 5,000–5,267 gas — the design formula (X-7) was wrong by ~4–5k gas.

**Attack sequence (frame-overflow).** A policy funds its float to exactly `W′` per the
8.5.2 formula (which omits FRAME). An operation settles with metered cost `S′ = W′`
(according to the paymaster). The EntryPoint charges `S′ + FRAME` from the deposit.
`F_p` goes negative by FRAME. Repeated operations drive the float negative while the
escrow ledger still reads solvent — the ledger and the deposit disagree by `k × FRAME`.

**Replacement.** `W′` is redefined to **include** FRAME and the true OVH explicitly:

```
W′ = WORST + FRAME + OVH + firstDebit + penalty
   = 1,220,000 + 5,000 + 6,000 + 34,000 (upper) + penalty ≈ 1,309,000 gas (R1 fixture)
```

and every theorem below is proven over the **deposit** `D_p` (what the EntryPoint
charges), not over the paymaster's metered cost. The frame is a cost, not an accounting
error, once it is inside `W′`.

**Invariant (I-FRAME).** For every settled or reverted operation, the deposit charge
`ΔD_p` satisfies `ΔD_p ≤ W′`.

**Formal reasoning.** `ΔD_p = min(actualGasCost, prefund) ≤ prefund`. The prefund is
bounded by the gas limits (`callGasLimit + verificationGasLimit + preVerificationGas +
pmVerificationGasLimit + pmPostOpGasLimit`) times `maxFeePerGas`, plus the EntryPoint's
own frame. The R1 fixture caps each term; the sum is `WORST` by construction, and
`W′ = WORST + FRAME + OVH + debit + penalty` bounds the frame, the entry overhead, the
first escrow debit, and the 10% unused-execution-gas penalty (EntryPoint v0.7,
`_postExecution`: a reverting `postOp` still charges the prefund-derived amount).

**Falsification test (19B).** Deploy a B unit; run the GasProfiles worst cases through
real `handleOps`; measure `ΔD_p` per operation from `entryPoint.balanceOf(pm_p)` deltas;
assert `ΔD_p ≤ W′` for every operation including reverted-`postOp` cases. If any
`ΔD_p > W′`, the bound — and every theorem depending on it — is falsified.

**Residual risk.** FRAME ≤ 5,000 and OVH ≤ 6,000 are provisional bounds (R-FRAME).
They are the measured range plus margin, not a proof. Test 19B must measure them on the
B unit; if the measured frame exceeds 5,000, `W′` and every derived constant (float,
floors, caps) must be recomputed.

## 2. Theorem B-1 — Per-policy solvency (I-E2-R_p)

**Statement.** For every policy `p`, at all times, `Ψ_p = F_p − R*_p ≥ 0`, where `F_p` is
the float, `R*_p` the outstanding reservations plus the in-flight worst-case cost.
Equivalently: the deposit always covers the escrow plus all live reservations plus the
operation currently validating.

**Attack sequence (the 8.5.1-D finding 1, restated for B).** Under A-P, a reverted `postOp`
charged the shared deposit in full while debiting zero escrow (zero float, one reverted
`postOp` broke I-E2). Under B the same transition exists — but its blast radius is one
policy, and the invariant is stated over the deposit, so the transition is accounted:
a reverted `postOp` debits `F_p` by at most `W′` and debits `E_p` by zero. The invariant
holds iff the float was funded to cover it — which is exactly the `H_MIN_FLOAT_p`
minimum-float rule (see §7).

**Proof (induction over the transition list).** Base: at funding, `R_p = 0`, `R*_p = 0`,
`F_p = D_p − E_p ≥ H_MIN_FLOAT_p > 0` (funding gate B-FUND rejects `D_p ≤ H_p`).
Inductive step — each transition preserves `Ψ_p ≥ 0`:

| Transition | Effect on `F_p`, `R*_p` | Preservation |
|---|---|---|
| `reserve(amount)` | `R_p += amount`; gate requires `amount ≤ F_p − R_p` (and `≤ E_p − R_p`) | `Ψ_p` unchanged in the worst case (`R*_p` grows by exactly the gated amount) |
| `settle(w)` (success) | `E_p -= w` (escrow debit), `F_p += w` (deposit already charged `w` by EntryPoint; the ledger moves `w` from escrow to spent), `R_p -= w` | `F_p − R_p` increases by `w − w = 0` net; `Ψ_p` preserved |
| `settle` with reverted `postOp` | `E_p` unchanged (debit reverted with the frame), `F_p -= ΔD_p ≤ W′`, `R_p -= w` | `Ψ_p` decreases by at most `W′ − w ≤ W′`; preserved iff the float held `≥ W′` of headroom — the minimum-float rule |
| `release()` | `R_p -= amount` | `Ψ_p` increases |
| `markFailed()` | `R_p -= amount`; no deposit charge | `Ψ_p` increases |
| `creditEscrowFromFloat(amount)` | `E_p += amount`, `F_p -= amount`; gate `amount ≤ F_p − R_p` | `Ψ_p` unchanged (`F_p − R*_p` invariant: `F_p` falls by `amount`, `R*_p` unchanged — wait: `R*_p` includes only reservations + in-flight cost, so `Ψ_p` falls by `amount`) — **gate required:** the credit gate `amount ≤ F_p − R_p − H_MIN_FLOAT_p` (i.e. the float never drops below the minimum) preserves `Ψ_p ≥ H_MIN_FLOAT_p ≥ 0` |
| `withdrawFromEntryPoint(amount)` | `D_p -= amount`, `F_p -= amount`; combined gate §5 | `Ψ_p` falls by `amount`; gate `amount ≤ F_p − R_p` preserves `Ψ_p ≥ 0`, and the second conjunct preserves the float target |
| `creditFloat` (top-up) | `F_p += amount` | `Ψ_p` increases |
| Validation of a new op (in-flight) | `R*_p` grows by `w_i ≤ W′`; gate requires `F_p − R_p ≥ w_i` | `Ψ_p ≥ 0` by the gate |

The induction is over the **deposit**, not the metered cost: every transition that the
EntryPoint charges is bounded by `W′` (I-FRAME, §1), and every transition the ledger
moves is gated by `F_p − R_p`. The 8.5.1-D 11-scenario table collapses under B to the
rows above: scenario 11 (whole-tx rollback) holds trivially; scenarios 3, 4, 5, 6, 10
(the ones that violated I-E2 under A-P) are exactly the reverted-`postOp` row, which is
now bounded by the minimum-float rule instead of being unaccounted.

**Falsification test.** Fuzzed reserve/settle/revert/release/withdraw sequences against a
B unit through real `handleOps`; assert `Ψ_p ≥ 0` after every transaction (read `D_p`,
`E_p`, `R_p` live). A single negative reading falsifies Theorem B-1.

**Residual risk.** The proof is conditional on (a) I-FRAME (test 19B), (b) the
minimum-float rule being enforced at funding (B-FUND) and at every `creditEscrowFromFloat`
(the gate above), and (c) no transition outside the table existing in the shipped code —
the re-audit must enumerate the shipped transitions against this table.

## 3. Theorem B-2 — Strict cross-policy isolation

**Statement.** For distinct policies `p ≠ q`: no transition of unit `U_p` changes `D_q`,
`E_q`, `F_q`, `R_q`, or any defender/reservation state of `U_q`. In particular, a
reverted `postOp`, a reservation lock, a defender trip, or a withdrawal in `p` cannot
halt, drain, or delay any operation in `q`.

**Attack sequence (the A-P failure, for contrast).** Under A-P, policy P's 9 worst-case
reservations lock the shared float; policy Q's `reserve()` reverts for up to 1 hour
(B.1 grief, zero cost to P). Under B, P's reservations are against `res_p` and `D_p`
only; Q's `reserve()` reads `D_q`, `R_q` only.

**Proof (write-set enumeration).** The write set of every function in `U_p` is contained
in `{ pm_p storage, res_p storage, def_p storage, stream_p storage, entryPoint deposit
of pm_p }`. The registry is shared but holds no funds and its per-row writes are
keyed by `POLICY_ID`; a registry write for row `p` cannot address row `q`'s fields.
The EntryPoint's deposit map is keyed by paymaster address; `pm_p`'s deposit is a
distinct key from `pm_q`'s. The only cross-policy channels are (i) the shared registry
code, (ii) the shared NFT code, (iii) the shared EntryPoint code — all of which are
**code**, not state, shared. The theorem is therefore structural: it holds by
construction of the topology, not by the correctness of ~15 mechanisms. The exceptions
are stated explicitly: (a) a one-bundle delay — validations in one bundle read the same
pre-execution state, so a `p` operation admitted in bundle `n` settles in bundle `n`
without affecting `q`'s admission in the same bundle (no shared state is read); (b) the
shared-code assumption (R-B-SHARED): a bug in the shared registry/NFT/EntryPoint code
is out of scope for this theorem, exactly as it is out of scope for any paymaster design.

**Falsification test.** Two B units `U_p`, `U_q`; drive `U_p` through the B.1 grief
(9 worst-case reservations), a reverted-`postOp` drain, and a defender trip; assert
`U_q`'s `reserve()`, validation, and settlement all succeed throughout, and `D_q`,
`F_q`, `R_q` are unchanged except by `U_q`'s own transitions.

**Residual risk.** R-B-SHARED (shared code). The registry row-mixup risk (a bug mapping
row `p` to unit `q`) is a deployment/wiring risk, closed by the funding-time
`pointerAgreement_p()` check (Withdrawal §4), not by this theorem.

## 4. Theorem B-3 — Revert fairness (P pays for P's reverts)

**Statement.** The deposit charge of a reverted operation (including a reverted `postOp`)
is debited from the reverting policy's own float `F_p` and from no other policy's funds,
and the charge is bounded by `W′` per operation.

**Attack sequence.** Policy P submits an operation whose `postOp` reverts. The EntryPoint
charges `min(actualGasCost, prefund)` from `D_p`. Under A-P this charge was socialised
across all policies' float (no write-off, D-C3). Under B the charge lands on `D_p`
only, and the escrow debit for that operation is zero (the frame rolled back) — the
accounting records it as a float charge, visible via B-DRAIN (Defender §4).

**Formal reasoning.** Direct from EntryPoint accounting (deposit keyed by paymaster) +
I-FRAME (`ΔD_p ≤ W′`) + Theorem B-2 (no cross-policy write). The per-operation bound
`W′` plus the float target `H_p` bounds the total revert drain a policy can suffer
before its own admissions halt: at most `H_p / W′` reverts can be absorbed before
`F_p − R_p < W′` blocks new validations — and each such revert is charged to the policy
that caused it.

**Falsification test.** Revert-drain sequence against `U_p` through real `handleOps`;
assert `D_q` unchanged, `F_p` decreased by exactly the sum of the EntryPoint charges,
and `E_p` unchanged by the reverts.

**Residual risk.** The revert drain within a policy is bounded but not eliminated
(B-DRAIN halts it on-chain when `SHORT_p > H_p`; Defender §4). A policy whose users
revert repeatedly will halt itself — fail-closed, correct, but an availability cost that
must be runbooked per policy.

## 5. Withdrawal accounting (the combined gate)

**Gate (B-LEDGER).** `withdrawFromEntryPoint(amount)` and `creditEscrowFromFloat(amount)`
require:

```
amount ≤ F_p − R_p        (solvency conjunct — S1/S2, proven by Theorem B-1 induction)
amount ≤ D_p − R_p − H_p  (float-preservation conjunct — S3, B-SLIM form)
```

i.e. `amount ≤ min(F_p − R_p, D_p − R_p − H_p)`. The first conjunct alone is the
solvency gate; the second alone is NOT solvency-sound under B-LEDGER (it does not bound
`E_p − R_p`). Under B-SLIM the two conjuncts coincide up to the `H_p` margin (there is
no `E_p`), which is why S3's single form is correct for B-SLIM and incomplete for
B-LEDGER. The reserve gate is the same shape: `amount ≤ min(E_p − R_p, F_p − R_p)`
(S1/S2, proven) — the `H_p` margin is a funding target for reserves, not a reserve gate
(see §7).

**Why the second conjunct.** The first conjunct permits withdrawing the float down to
zero (solvent but unable to admit any new operation). The second conjunct preserves the
float target `H_p` after withdrawal, so a withdrawal cannot silently convert a live
policy into a halted one. A withdrawal that would breach the target must go through the
timelocked drain procedure (Withdrawal §3), not the hot path.

**Falsification test.** Fund `U_p` to `D_p = H_p + R_p + 1 wei`; attempt withdrawal of
`1 wei` above the combined gate → must revert. Withdraw exactly the gated amount →
`F_p − R_p ≥ H_p` must hold after.

## 6. The escrow debit correction (27–34k, not +23k)

The 8.5.2 design used +23k for the first escrow debit. The final review corrected it:
first debit ≈ **27,200 analytic to ≈ 34,000 trace-upper**. The 8.5.2 "four cold SLOADs"
reasoning was wrong — three of the four are warm in `postOp`. The corrected binding
paths (Gas Analysis §2) are 617,304 central / 624,104 upper for A-P and **612,104 /
624,104** for B-LEDGER (590,104 measured baseline + 22,000 single-balance / 34,000
three-counter first debit — the B-LEDGER debit is the single-balance 22,000 because
B-L1 keeps one `escrowBalance[p]`).

**Consequence for the floor.** The 700k floor clears the ≥10% bar at 12.56% central /
10.84% upper; 650k fails at 5.83% / 3.98%. The exact minimum floor is 680,116 /
693,449. The 700k floor is retained for uniformity across B-LEDGER and B-SLIM
(B-SLIM's binding path is unmeasured; it must be measured, not assumed lower — O-E2).
S3's B-SLIM projection (≈ 562,904 / 568,104) is **refuted** (see Option B Design §2):
the 590,104 baseline contains no debit to subtract.

## 7. Float sizing — the canonical formula (R-FLOAT)

**Canonical target (S2, adopted):** `H_p = (10U+1)·W′`, where `U` is the per-policy
concurrent-user bound (default `U = 3` → `H_p ≈ 0.0405` ether at 1 gwei).

**Why this formula.** It is the sizing that proves the lock-exhaustion bound
(Theorem B-12, Reservation §6): after one user's 9 worst-case reservations
(`9 × W′`), the remaining float is `H_p − 9W′ = (10U+1)W′ − 9W′ = (10U−8)W′`; for
`U = 3` that is `22W′ ≈ 0.0287` ether — enough for any other user's reservation
(`≥ W′`). The grief cannot block at target float.

**Minimum floor (S1, adopted as the floor, not the target):**
`H_MIN_FLOAT_p = 10 × W′ = 0.01309` ether (`N_p = 1`). Below this, one user with 10
worst-case reservations CAN block same-policy users (S1 §11.1 — the block is then a
priced, bounded, monitor-visible intra-policy event, not a cross-policy grief).
The legacy A-P figure 0.0122 ether covers only 9.32 × W′ and is **undersized**;
it is superseded.

**Superseded (S3):** `H_p = 10 × u_p × WORST`. Uses WORST instead of W′ — the same
undersizing error as the legacy figure (covers only 9.32 × W′ at `u_p = 1`). Recorded
and not adopted.

**Per-policy sizing.** `U` (equivalently `u_p`) is a recorded per-policy parameter,
set at funding from the expected concurrent-user count; the monitor alerts when live
reservations imply `u > u_p`. The float top-up duty is per-policy and sponsor-owned
(see Open Risks O-D4).

## 8. B-SLIM / B0 fallback proof (S1 §4.6, summarised)

Under B-SLIM the escrow ledger is deleted and `D_p` is the only money. The theorems
restate with `E_p ≡ 0`, `F_p ≡ D_p`:

- **Theorem B-1 (B0 form):** `D_p − R*_p ≥ 0`. Proof: same induction; the `settle`
  row becomes trivial (no ledger move); the reverted-`postOp` row debits `D_p` by
  `≤ W′` and is bounded by the same minimum-float rule.
- **Theorem B-2:** unchanged (structural).
- **Theorem B-3:** unchanged (the revert charge lands on `D_p` directly).
- **Gates:** the combined gate of §5 collapses to `amount ≤ D_p − R_p − H_p`
  (S3's form — correct here, because there is no `E_p` to bound separately).

B0 is proven sound. It is the fallback, not the primary, because the brief requires
independent escrow accounting (B-LEDGER). B-FLAG migrates between the two: the flag is
set at deployment and never flipped while the unit is funded; flipping requires
draining the unit through the timelocked procedure first.

## 9. Lock-exhaustion recovery costs (S1 §11)

At target float `H_p = (10U+1)·W′` the grief cannot block (Theorem B-12). Below target
float (down to `H_MIN_FLOAT_p`), a same-policy block is possible and its recovery costs
are:

- **Expiry:** reservations expire (≤ 1 h); the block clears without action. Cost: the
  blocked user's delay, bounded by the reservation TTL.
- **Release:** the reserving user (or the paymaster, via `release()`/`markFailed()` on
  expiry/failure) frees `R_p`. Cost: one transaction per reservation.
- **Top-up:** the sponsor tops up `F_p` above the grief threshold. Cost: the top-up
  amount (recoverable capital, not burned).
- **Monitor alert:** the float-below-target condition is monitor-visible (float gauge
  per policy); the alert fires before the block, not after.

No recovery path touches another policy's funds or float (Theorem B-2).

## 10. Claims register (B-C1 – B-C14)

| ID | Claim | Status |
|---|---|---|
| B-C1 | I-E2-R_p holds by induction over the §2 transition table | PROVEN conditional on I-FRAME (19B) + minimum-float rule |
| B-C2 | Strict cross-policy isolation (Theorem B-2) | PROVEN by construction (write-set enumeration) |
| B-C3 | Revert fairness (Theorem B-3) | PROVEN by EntryPoint accounting + I-FRAME |
| B-C4 | FRAME ≤ 5,000, OVH ≤ 6,000 bound `W′` | PROVISIONAL — test 19B must measure |
| B-C5 | First escrow debit 22,000 (B-L1) / 27,200–34,000 (three-counter) | MEASURED/corrected; +23k superseded |
| B-C6 | Binding postOp 612,104/624,104 (B-L1) | MEASURED baseline + analytic debit; B-unit re-measurement required (G-8-B) |
| B-C7 | 700k floor clears ≥10% (12.56%/10.84%); 650k fails | PROVEN on the stated binding paths |
| B-C8 | Effective call-gas ceiling ~100,000; 500k cap deleted | PROVEN empirically (Gas Analysis §4) |
| B-C9 | Combined withdrawal gate preserves solvency + float target | PROVEN (Theorem B-1 induction) |
| B-C10 | Float target `(10U+1)·W′` proves the lock-exhaustion bound at target | PROVEN (Theorem B-12) |
| B-C11 | `H_MIN_FLOAT_p = 10 × W′ = 0.01309` is the absolute minimum | PROVEN (S1 §11.1 construction) |
| B-C12 | B0 (B-SLIM) sound as a fallback | PROVEN (§8) |
| B-C13 | S3's 562,904/568,104 B-SLIM projection is unsound | PROVEN (refutation: baseline contains no debit to subtract) |
| B-C14 | No transition outside the §2 table exists in the shipped code | NOT PROVEN — re-audit must enumerate |

## 11. Open items (accounting)

- **O-B-1 (P0):** G-8-B suite (tests 14B–22B) does not exist — build from scratch
  (Gas Analysis §6). In particular test 19B (FRAME/OVH measurement) and test 16B
  (validation ≤ 270,000).
- **O-B-2 (P1):** FRAME ≤ 5,000 is provisional; if 19B measures a larger frame, `W′`
  and every derived constant must be recomputed.
- **O-B-3 (P1):** The `creditEscrowFromFloat` gate (float never below minimum) must be
  verified in the shipped code — the 8.5.1-D audit found the analogous gate missing
  (D-1 not enforceable as specified).
- **O-B-4 (P2):** B-SLIM binding postOp unmeasured; measure on the shipping binary,
  never by subtraction.
- **O-B-5 (P1):** Per-policy `U`/`u_p` values unrecorded; the monitor alert threshold
  depends on them.
- **O-B-6 (P2):** The 10% unused-execution-gas penalty is bounded inside `W′` by the
  R1 fixture; a policy with non-fixture gas limits must recompute `W′` from its own
  limits (Configure derivation, Defender §9).
