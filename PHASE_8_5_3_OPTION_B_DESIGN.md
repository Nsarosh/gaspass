# Phase 8.5.3 — Option B Design (Architecture Recovery)

**Status:** DESIGN ONLY — no implementation, no deployment, no transactions.
**Repo:** `~/workspace/pharos-gaspass/`, HEAD `d1a56ee` (8.5.2 final adversarial review: FAIL).
**Provisional verdict:** **CONDITIONAL PASS — SPECIFIC BLOCKERS REMAIN** (see §9 and
`PHASE_8_5_3_OPEN_RISKS.md`). A separate independent adversarial reviewer must break every
invariant in this package before any implementation decision.
**Preserved:** Phase 8.5 CRIT-1 zero-anchor reject, CRIT-2 admin-gate + allowlist,
HIGH-1 650k floor is SUPERSEDED by the 700k floor adopted in 8.5.2 and retained here
(floors never lowered; 650k is proven to fail — §6).

## 0. What this document is

The 8.5.2 final adversarial review (commit `d1a56ee`) gave the revised A-P design verdict
FAIL — IMPLEMENTATION PROHIBITED (3 FAIL + 3 NOT PROVEN + 1 PASS). This phase designs and
formally evaluates **Option B**: one independent Paymaster per policy, one independent
EntryPoint deposit per Paymaster, independent escrow and reservation accounting, independent
withdrawal and migration controls, failure isolation between policies.

This document is the master design. The proofs live in the companion documents:

| Doc | Contents |
|---|---|
| `PHASE_8_5_3_ACCOUNTING_PROOF.md` | Theorem B-1 (solvency), B-2 (strict isolation), B-3 (fairness); FRAME/OVH; float sizing |
| `PHASE_8_5_3_RESERVATION_SECURITY.md` | Reservation targets, races, lock exhaustion, recovery |
| `PHASE_8_5_3_WITHDRAWAL_AND_MIGRATION.md` | Withdrawal gates, custody, migration, timelock, P-FREEZE-B |
| `PHASE_8_5_3_DEFENDER_DESIGN.md` | SETTLED basis, B-DRAIN, B-STALE, B-U-COUNTER, B-CONFIGURE |
| `PHASE_8_5_3_GAS_ANALYSIS.md` | Binding paths, floors, C-4/D-7b resolution, G-8-B suite spec |
| `PHASE_8_5_3_ARCHITECTURE_DECISION.md` | A-P vs B vs A-PP vs C1–C7, funding model, decision rule |
| `PHASE_8_5_3_OPEN_RISKS.md` | Consolidated risk register, blockers, re-audit handoff |

Sergeant sources (ephemeral drafts in `/tmp/853-drafts/`, coordinator synthesis):
S1 Accounting + Gas (1,001 lines), S2 Reservation + Withdrawal (342 lines),
S3 Pointers + Defender + Comparison (1,491 lines). All three sergeants were read in full.
Where they diverge, the coordinator's reconciliation is recorded in §8 with the dissent
preserved — dissent is not deleted, it is answered.

## 1. Topology — B-FULL

One **per-policy unit** `U_p` for each policy `p`:

```
U_p = ( pm_p,           // GasPassPaymaster instance, POLICY_ID = p, owner = timelock
        res_p,          // SponsorshipReservation instance (per-policy; B-TOP forces this)
        def_p,          // SelfDefendingController instance (per-policy; shared-defender rejected, C5)
        stream_p,       // GasStreamController instance (per-policy; §1.1)
        D_p,            // EntryPoint deposit, keyed by pm_p — the ONLY money of U_p
        E_p,            // escrow ledger balance inside pm_p (B-LEDGER primary; §2)
        F_p,            // float inside D_p: F_p = D_p − E_p
        R_p )           // outstanding reservations against U_p
```

Shared (no funds, per-row failure domain): `GasPassRegistry` (policy rows, allowlist,
`POLICY_ID` binding), `GasPassNFT` (entitlement token). The registry holds no funds; a
registry bug can misroute a row but cannot move another policy's deposit.

**B-TOP (proven, S2/S3):** a shared reservation contract CANNOT serve P paymasters —
`settle()` is `onlyPaymaster` with a single stored paymaster. Per-policy `res_p` is forced,
not a choice. A shared defender with a global cap reintroduces coupling — per-policy
`def_p` is forced. A shared stream controller is rejected (§1.1).

### 1.1 Stream controller: per-policy (B-FULL) — coordinator decision R-STREAM

S1 held a shared stream controller compatible with B; S2 and S3 require per-policy.
**Adopted: per-policy** (2 of 3, and the deciding argument is S3's freeze-key argument:
freezing a shared controller's `setRegistry` would require the key Σ_p D_p, which needs
policy enumeration that does not exist on-chain — the X-16 trap. A per-policy controller's
freeze key is D_p, computable locally). Cost: 1,442,626 gas per policy (≈ 0.00144 PHRS at
1 gwei). S1's shared-controller position is recorded as dissent; it is not adopted because
it leaves the freeze key uncomputable.

### 1.2 What B does NOT change

- EntryPoint v0.7.0 (`0x0000000071727De22E5E9d8BAf0edAc6f37da032`) semantics: no `postOp`
  retry; `PostOpReverted` is an error, not an event; deposit charged
  `min(actualGasCost, prefund)`; state rollback on revert.
- The paymaster's validation/postOp structure, the 116-byte `paymasterData` with
  caller-supplied `validUntil` + 4-way clamp, stored-epoch bucketing, mandatory
  pre-reservation, D-1 (persistent, per-policy), M1 (`Reserved`-only validation),
  M7 (stream pause/cancel lock — NON-droppable), C-7 hard-exclusion.
- The 700k postOp floor and 300k validation floor (see §6).

## 2. Ledger shape — B-LEDGER primary, B-SLIM fallback (coordinator decision R-LEDGER)

| Variant | Shape | Status |
|---|---|---|
| **B-LEDGER (B-L1)** | Single-balance escrow ledger: one `escrowBalance[p]` inside `pm_p`; deposit `D_p`, escrow `E_p`, float `F_p = D_p − E_p` | **PRIMARY** — the task brief requires "independent escrow and reservation accounting". S1/S2 retain it; S1 §4.6 proves it sound. |
| **B-SLIM (B0)** | Escrow code DELETED; the deposit IS the money (`D_p` only); no `E_p`, no debit | FALLBACK — S3's recommendation. S1 §4.6 proves B0 sound as a design; it is not the primary because the brief requires escrow accounting. |
| **B-FLAG** | Ledger present but bypassable by an immutable flag when `E_p == 0` | Migration path between B-LEDGER and B-SLIM; the flag is set at deployment, never flipped while funded. |

**Why the primary matters for the numbers:** S3's projected binding postOp
≈ 562,904 / 568,104 gas is obtained by subtracting the escrow debit from the measured
590,104 baseline. That subtraction is **unsound and is REFUTED** (S2): the 590,104 baseline
contains no escrow debit to subtract — it is the measured A-P path in which the debit was
already absent/zero-cost in that trace. The binding postOp for B-LEDGER is therefore
**612,104 central / 624,104 upper** (590,104 + 22,000/34,000 first debit), identical to the
corrected A-P binding path. Under B-SLIM the debit is genuinely absent and the binding
path must be **re-measured**, not derived by subtraction (open risk O-E2). No floor in this
package rests on the refuted subtraction.

## 3. The seven review findings → B resolutions

| # | 8.5.2 review finding | B resolution | Verdict (as specified) |
|---|---|---|---|
| 1 | I-E2-R NOT PROVEN — frame overhead (~1–3k) omitted; eq. 6 `S′ ≤ W′` falsified | Theorem B-1: induction over Ψ_p = F_p − R*_p ≥ 0 with explicit FRAME ≤ 5,000 bound inside `W′` (Accounting Proof §2–§4) | PROVEN, conditional on G-8-B test 19B measuring FRAME ≤ 5,000 |
| 2 | Revert-drain NOT PROVEN — pause variant misattributed; intra-bundle gap for pre-C-7 policies; reservation contract not in `_isAllowedTarget` | M7 mandatory (pause is the real drain; cancel settles base-only via re-validation re-pinning); `_isAllowedTarget` hard-excludes reservation contract AND defender (B-11) + funding-time check B-R1c + registry paymaster-set check B-R1b; per-policy blast radius bounds any residual drain to `D_p` | PROVEN as specified (Reservation Security §3–§5) |
| 3 | Withdrawal isolation FAIL — gate missing from §8; F-only vs F−R inconsistency; unrestricted destination | Combined gate `amount ≤ min(F_p − R_p, D_p − R_p − H_p)`; `withdrawEscrow` requires `to == sponsor` or timelocked allowlist; §8 of this package contains the gate explicitly (Withdrawal §2–§3) | PROVEN as specified |
| 4 | Pointer protection FAIL — migration bypass; enumeration impossible; no on-chain timelock anchor; unfrozen Defender setters | B-FULL: no stale pointer exists (per-policy units, live-keyed); `pointerAgreement_p()` enforced at funding; owner MUST be OpenZeppelin `TimelockController` (24 h delay, proposer ≠ executor); 15-setter P-FREEZE-B inventory (S3 found 2 setters the 8.5.2 inventory missed) | PROVEN as specified |
| 5 | Defender FAIL — stale Configure derivation; no automatic on-chain trigger; reverted-postOp drain invisible | SETTLED basis + M-A + α=4/5 (math re-proven); B-DRAIN makes reverted drain visible + halting on-chain; B-STALE dead-man's switch; B-U-COUNTER closes `recordSpend` undercount; B-CONFIGURE 10-step derivation + two-phase script; on-chain vs monitor split stated honestly | PROVEN as specified (Defender §2–§8) |
| 6 | 700k floor survives but debit understated (27–34k, not +23k); C-4 vs D-7b contradiction (500k callGas reverts, ceiling ~100k) | Binding 612,104/624,104; 700k retained (12.56% central / 10.84% upper); 650k fails (5.83%/3.98%); effective call-gas ceiling ~100,000 derived (1,220,000 − 1,120,000); 500k cap deleted as independent cap; R2 per-policy opt-in specified | PROVEN (Gas Analysis §2–§4) |
| 7 | Lock-exhaustion: 9 worst-case reservations block other `reserve()` calls ≤ 1 h | Per-user cap 10 reservations; per-policy concurrent-user bound `U`; float sized `H_p = (10U+1)·W′` so the grief cannot block at target float (Theorem B-12); same-policy grief demoted to a priced, bounded, monitor-visible event | PROVEN at target float (Reservation §6, Accounting §7) |

**What survived from 8.5.2 and is carried forward unchanged:** D-1 PASS (persistent,
per-policy); OVH < 28,200 confirmed (measured ≈ 700–1,100 design formula; true
`_postExecution` entry overhead ≈ 5,000–5,267; margin ≈ 27,000); solvency `F ≥ 0` proven
under stated assumptions; 700k floor clears the 10% bar; WORST = 0.00122 ether arithmetic
confirmed (H_MIN_FLOAT restated: 10 × W′ = 0.01309 — the old 0.0122 covers only 9.32 × W′).

## 4. Canonical constants (1 gwei fixture; all derived in the companion docs)

| Symbol | Value | Source / status |
|---|---|---|
| `WORST` | 0.00122 ether (1,220,000 gas) | Confirmed (8.5.2 review); `ESCROW_MAX_GAS_PER_TX` = 1,220,000 |
| `W′` (W-prime) | 0.001309 ether (1,309,000 gas) | R1 fixture; includes FRAME = 5,000 + OVH = 6,000 + debit 27–34k + penalty |
| `FRAME` | 5,000 gas (provisional) | R-FRAME: S2's bound; S1's 3,000 is the measured ~1–3k range; pending test 19B |
| `OVH` | 6,000 gas | S1; true `_postExecution` overhead measured 5,000–5,267 |
| First escrow debit | 22,000 (single-balance) / 27,200–34,000 (three-counter) | Measured/corrected; the 8.5.2 "+23k" is superseded |
| PostOp floor | **700,000** | Retained; 12.56% central / 10.84% upper; exact minimum 680,116 / 693,449 |
| Validation floor | **300,000** | Retained; predicted worst 269,770 → 10.08%; conditional on test 16B ≤ 270,000 |
| `reserve()` bound | 400,000 | Measured ~371–378k; test 14B ceiling 630,000 (slack 17,896/5,896) |
| `H_p` (float target) | `(10U+1)·W′`, U default 3 → ≈ 0.0405 ether | R-FLOAT (S2); S1's 10×W′ = 0.01309 is the absolute minimum floor |
| `H_MIN_FLOAT_p` | 10 × W′ = 0.01309 ether | Minimum liveness floor; below this, `reserve()` for a second user may block |
| Effective call-gas ceiling | ~100,000 gas | Derived: 1,220,000 − 1,120,000; 500k cap deleted as independent cap |
| Stake | 0.1 ether min (on-chain) / 1.0 ether recommended | Unchanged from 8.5.1; per paymaster under B |

## 5. Mechanism inventory (what ships with B)

**Carried from A-P (per policy, blast radius 1):** D-1 (persistent), M1, M3, M6, M7
(non-droppable), C-3 (availability only — cancel settles base-only via re-validation
re-pinning), C-7 hard-exclusion, CRIT-1 zero-anchor reject, CRIT-2 admin-gate + allowlist,
`requiresReservation` mandatory flag, `SpendSettledAfterRevoke`.

**New in B (each with attack sequence / invariant / formal reasoning / falsification test /
residual risk in its companion doc):**

| ID | Mechanism | Doc |
|---|---|---|
| B-TOP | Per-policy reservation + defender forced (shared `settle()` cannot serve P paymasters) | §1, Reservation §2 |
| B-LEDGER / B-SLIM / B-FLAG | Ledger-shape decision + migration path | §2, Accounting §8 |
| B-1 … B-17 | Per-policy solvency, isolation, fairness theorems + gates (numbered in Accounting Proof) | Accounting |
| B-R1b / B-R1c | Registry paymaster-set check + funding-time `_isAllowedTarget` check | Reservation §2 |
| B-11 | `_isAllowedTarget` hard-excludes reservation contract AND defender (all policies incl. legacy) | Reservation §2 |
| B-LOCK / B-12 | Per-user (10) + per-policy reservation limits; float sizing that bounds the grief | Reservation §6 |
| B-CUSTODY | All value-out functions require `to == sponsor(p)` live from registry; sponsor-change gate | Withdrawal §3 |
| B-FUND | Funding gate: `pointerAgreement_p()` + timelock owner + defender non-zero + code check | Withdrawal §4 |
| B-PIN | Migration = redeploy-on-migration (preferred) or mutable-but-pinned pointer with pinning gates | Withdrawal §5 |
| P-FREEZE-B | 15-setter freeze table (corrected inventory) | Withdrawal §6 |
| B-DRAIN | `SHORT_p` unattributed-drain halt | Defender §4 |
| B-STALE | Dead-man's switch: validation reverts if `lastEvaluateAndTripAt` older than `2W_p` | Defender §5 |
| B-U-COUNTER | Monotonic `unrecordedSpend_p` counter in the `recordSpend` catch block | Defender §8 |
| B-CAP-RESERVE | `capCommitted_p` ledger serialising admissions through `reserve()` (δ_race = 0) | Defender §8 |
| B-CONFIGURE | 10-step corrected Configure derivation + two-phase timelock script | Defender §9 |
| B-R4 | Funding-time defender check (`address(0)` + codeless defender cannot be funded) | Defender §8 |

## 6. Gas floors (summary; full analysis in Gas Analysis)

- Binding postOp (opReverted, B-L1): **612,104 central / 624,104 upper**.
- **700,000 floor retained: 12.56% central / 10.84% upper.** 650,000 fails (5.83%/3.98%).
  Exact minimum floor: 680,116 / 693,449. The 700k floor is retained for uniformity
  across B-LEDGER and B-SLIM (B-SLIM's binding path is unmeasured — it must be measured,
  not assumed lower).
- Validation worst: 263,370 reproduced; predicted 269,770 → 10.08% at 300k (conditional,
  test 16B unrun).
- `reserve()` ~371–378k vs 400k bound.

## 7. Funding model (summary; full analysis in Architecture Decision)

Per-policy overhead beyond the first: `(stake + H_p)` locked capital per additional policy
(recoverable: stake after unstake delay, float on drain) + 0.01175 PHRS deployment gas
(burned). At minimum stake (0.1) + H_p ≈ 0.0405: **0.1405 PHRS/policy**. At recommended
stake (1.0): **1.0405 PHRS/policy**. Deployment gas per B unit measured (S3 §F.1):
paymaster 5,503,714; reservation 2,518,809; defender 2,282,676; stream 1,442,626;
registry 4,003,458 (shared); NFT 1,956,322 (shared); per-policy unit 11,747,825 gas.

There is no P at which B becomes cheaper in funding — B is always more expensive by
`(P−1)(stake + H_p)`. The decision is a **budget constraint**, not a P threshold:

```
P_max = floor((Budget − ΣE_p − deployGas) / (stake + H_p)) + 1
```

The "P ≤ 5 → B" number from the 8.5.2 review is **unjustified as a constant** (it swings
100× with stake 0.1 vs 1.0 and faucet 0.2 vs 0.02/day) and is replaced by this formula.
The pooling subtlety, stated honestly both directions: A-P's apparent float saving is an
artifact of undersizing the shared float; under honest per-user sizing, A-P's float total
equals B's float total — the real pooling benefit is statistical multiplexing, which is
precisely the benefit that creates the B.1 grief.

## 8. Coordinator reconciliation log (sergeant divergences, decided)

| # | Question | Decision | Dissent recorded |
|---|---|---|---|
| R-LEDGER | Ledger shape | B-LEDGER primary (brief requires escrow accounting); B-SLIM fallback; B-FLAG migration path | S3 recommends B-SLIM as the binary; answered in §2 — B-SLIM is sound but not the brief's requirement; its gas projection is refuted (unsound subtraction) |
| R-STREAM | Stream controller | B-FULL per-policy (freeze key computable) | S1: shared compatible; answered in §1.1 — shared freeze key needs impossible enumeration |
| R-FRAME | FRAME bound | 5,000 gas provisional (S2) | S1: 3,000 (measured range); 5,000 adopted as the more conservative bound pending 19B |
| R-FLOAT | Float formula | `H_p = (10U+1)·W′`, U=3 default → ≈0.0405; S1's 10×W′ = 0.01309 is the minimum floor | S3: `H_p = 10·u_p·WORST` — superseded: uses WORST not W′, the same undersizing error as legacy 0.0122 (covers only 9.32×W′) |
| R-GATE-W | Withdrawal gate | Combined `min(F_p − R_p, D_p − R_p − H_p)` | S1/S2: `F_p − R_p` alone (solvency conjunct — adopted as the first term); S3: `D_p − R_p − H_p` alone (not solvency-sound under B-LEDGER without the `F_p − R_p` conjunct — adopted as the second term) |
| R-SPENDER | `setSpender` freeze | Frozen both directions while `E_p > 0` (S2/S3) | S1: not frozen (validation catches revocation, deposit delta 0) — noted; freeze adopted as strictly more conservative |
| R-GAS | B postOp projection | 612,104/624,104; S3's 562,904/568,104 REFUTED | S3's subtraction is unsound (590,104 baseline contains no debit to subtract) — S2's refutation adopted |
| R-MIGRATION | Migration mechanism | Redeploy-on-migration preferred (S2/S3); mutable-but-pinned pointer as fallback (S1) with pinning gates | S1's pinned-pointer alternative retained as the fallback, not the default |
| R-DEFENDER | Defender package | S3 §E adopted wholesale (no divergence; S1/S2 do not contradict) | — |

## 9. Provisional verdict

**CONDITIONAL PASS — SPECIFIC BLOCKERS REMAIN.**

The design is complete and coherent: all seven 8.5.2 review findings are resolved as
specified, the accounting theorems are proven by induction under stated bounds, and the
architecture recommendation (Option B, B-LEDGER primary) is justified on structural
isolation rather than code-change count. No property in this package is FAIL.

It is CONDITIONAL, not a full DESIGN PASS, because the following specific blockers remain
before any implementation decision (full register in `PHASE_8_5_3_OPEN_RISKS.md`):

1. **G-8-B measurement suite (tests 14B–22B) does not exist.** FRAME ≤ 5,000, OVH ≤ 6,000,
   validation ≤ 270,000, and the B-unit binding postOp are PROVISIONAL bounds — specified,
   not measured. Implementation requires the suite built and run first (P0, O-E2).
2. **B-DRAIN integration test is conditional** on finding a reachable real-`handleOps`
   `postOp`-revert trigger (O-E1 — the same G8 §B.2 gap; unit-level proof exists).
3. **Owner inputs unrecorded:** stake choice (0.1 vs 1.0), held PHRS budget (for the
   `P_max` formula), per-policy concurrent-user counts `u_p`/`U`, monitor staffing and the
   B-STALE override decision (O-F1, O-D4, O-E4).
4. **B-SLIM vs B-LEDGER binary** is decided (B-LEDGER primary) but the shipping binary's
   floors must be measured on that binary (O-F2).
5. **Independent adversarial re-audit required** — this package is provisional by design;
   a separate reviewer must try to break every invariant before implementation.

**What this verdict authorises:** building and running the G-8-B measurement suite, and the
independent adversarial re-audit. **What it does NOT authorise:** implementation,
deployment, or any transaction. U-6 is MOOT under B (no shared float) and is recorded as
such; it reopens only if a shared-paymaster cohort is ever added.
