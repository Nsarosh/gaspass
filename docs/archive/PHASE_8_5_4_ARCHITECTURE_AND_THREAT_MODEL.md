# Phase 8.5.4 — Revised Architecture & Threat Model (Option B)

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**Predecessor:** Phase 8.5.3 Option B design (commit `6580af5`, 8 deliverables,
provisional CONDITIONAL PASS) and its independent accounting re-audit 8.5.3-B
(commit `d7129ac`, verdict FAIL — IMPLEMENTATION PROHIBITED). This document revises
the seven P0 findings that killed 8.5.3-B. It supersedes 8.5.3's §2 (transition table),
§4 (B-DRAIN), §5 (B-STALE), §6 (B-CONFIGURE), §7 (P-FREEZE-B), §8 (withdrawal gate),
§9 (B-FUND), and §10 (Theorem B-2).
**Sources:** Sergeant 1 (`/tmp/854-drafts/S1_DRAIN_STALE.md`, `/tmp/854-drafts/S1_GAS.md`),
Sergeant 2 (`/tmp/854-drafts/S2_CONFIGURE.md`, `/tmp/854-drafts/S2_SETTER_INVENTORY.md`,
`/tmp/854-drafts/S2_CONFIGURE_PART1.md`, `/tmp/854-drafts/S2_SETTER_PART1.md`),
Sergeant 3 (`/tmp/854-drafts/S3_WITHDRAWAL_FUND.md`, `/tmp/854-drafts/S3_THEOREM_B2.md`).

---

## 1. Architecture — what survives and what changes

### 1.1 What survives from 8.5.3 (re-audit-confirmed)

- **Option B topology:** one paymaster per policy (`pm_p`), one deposit per policy
  (`D_p`), one float per policy (`F_p`), per-policy escrow ledger (B-LEDGER variant)
  or single-balance fallback (B-SLIM variant — see §1.5). No shared deposit pool.
  Solvency `F_p ≥ 0` at all times (D-1). This is the structural isolation that
  8.5.3-B confirmed.
- **OVH measurement** (696–1,101 gas, FRAME-corrected) and the **700k postOp floor**
  (passes on every basis, GAS_METHODOLOGY.md §6).
- **D-1 persistence** (the float invariant, re-stated in ACCOUNTING_MODEL.md §1).
- **ERC-7562 compliance machinery** from 8.5.3 (116-byte `paymasterData`, stored-epoch
  bucketing, pre-reservation default, `SpendSettledAfterRevoke`).
- **Mandatory reservation** (8.4) and **stream checkpoint** (8.4) designs.

### 1.2 What 8.5.3-B killed and what replaces it

| 8.5.3-B finding | 8.5.3 defect | 8.5.4 replacement |
|---|---|---|
| B-C14 DISPROVEN | §2 transition table incomplete (61/70 transitions outside it; R2 wrong three ways; R3+R5 double-count; R9 omits prefund debit) | Complete 70-transition table in TRANSITION_TABLE.md (enumerated by S3 from first principles, not by patching §2) |
| B-DRAIN vacuous | `SHORT_p ≡ max(0, X − X) ≡ 0`; halt can never fire; one bundle drains N×W′ | **B-DRAIN v2** — two independently measured quantities (`E_p` from paymaster counters, `A_p` from live `entryPoint.balanceOf`); exact-charge reconstruction in `postOp`; halt condition `SHORT_obs > H_halt_p` with `H_halt_p = H_p − maxSpendPerTx_p`; no-false-halt margin 0.00403 ether |
| B-STALE FAIL | `evaluateAndTrip()` permissionless — drainer refreshes it; 2W_p unjustified; up to 48h exposure | **B-STALE v2** — `MONITOR_ROLE` heartbeat (`observedBlockNumber` ≤ 10 blocks old) mirrored to paymaster (`noteHeartbeat`); `evaluateAndTrip()` stays permissionless but writes NOTHING to liveness; timeout `T_stale = κ·W_p`, κ = 1/8 default; max slow-drain loss ≈ 0.1·`C_p`; 48h concern answered (max loss during any outage = `C_p + H_p + μ·C_p`, independent of `T_stale`) |
| B-CONFIGURE FAIL | Step 2 references nonexistent fields; funding never checks defender params; cap=0/threshold=0/window=0 fundable; step 9 contradicts §6 | **B-CONFIGURE v2** — exact field-level schema (ACCOUNTING_MODEL.md §2.1); funding gate enforces parameter equality vs `D_ref` snapshot; degenerate floor `C_p ≥ W′_p`; bootstrap mode; resetCap semantics |
| P-FREEZE-B FAIL | "15" doesn't reproduce (row 15 is a phantom setter; `defender.setRegistry` missing; 35 setters omitted) | **P-FREEZE-B v2** — reproducible inventory: 105 externally callable functions (103 strictly state-mutating: 79 implemented + 24 inherited OZ; plus 2 view/pure entry points) across 7 contracts; 48 numbered rows in freeze/gate scope (50 dispositions incl. `authorizeUser` + `createStream`); freeze key corrected to `D_p > 0 OR R_p > 0` (SETTER_INVENTORY.md). (Correction: the S2 draft stated "105 state-mutating (81 implemented)"; the 8.5.4 recovery re-ran the greps — the strict mutating total is 103.) |
| Combined withdrawal gate FAIL | Preserves `D_p − R_p ≥ H_p`, not `F_p − R_p ≥ H_p`; omits `withdrawStake`/`withdrawNative` | **GATE-HOT** — one gate preserving `F_p − R_p ≥ H_p` and the deposit-side invariant; ALL six value-out functions gated + custody-bound; `drainToSponsor()` as the only bypass (by strictly stronger preconditions) |
| B-FUND NOT PROVEN | Direct `depositTo` bypassable; no ledger update on direct deposits | **B-FUND v2** — rejection impossible (immutable EntryPoint); quarantine impossible (single-uint deposit, no callback); **detect + reconcile** adopted; IN/OUT definitions fixed (Y-3); masking bounded 1:1; full closure via count-based detector is P1 (blocked on BX-15 + test 16B) |
| Cross-policy isolation qualified | Theorem B-2 unqualified; shared operator/stake exposure unacknowledged | **Theorem B-2′** — six adversary classes (A1–A6); clause (a) isolation vs A1/A2/A3 except enumerated channels; (b) NO claim vs A4; (c) NO control isolation vs A5 (weakened funds-flow claims C-F1/C-F2); (d) solvency isolated vs A6, liveness NOT |

### 1.3 The revised Option B unit (per policy `p`)

```
                            ┌─────────────────────────────────┐
                            │  EntryPoint v0.7.0 (canonical)  │
                            │  D_p = deposits[pm_p]           │
                            │  St_p = stakes[pm_p]            │
                            └──────────┬──────────────────────┘
                                       │ balanceOf (live read)
                                       ▼
┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────────┐
│  pm_p        │   │  registry    │   │  defender    │   │  reservation │
│  (paymaster) │──▶│  (policy,    │   │  (caps,      │   │  (R_p,       │
│  E_p, X_p,   │   │   sponsor,   │   │   trip,      │   │   lock       │
│  SHORT_p,    │   │   paymaster, │   │   heartbeat  │   │   counters)  │
│  lastHB_p)   │   │   totals)    │   │   mirror)    │   └──────────────┘
└──────┬───────┘   └──────────────┘   └──────┬───────┘
       │                                     │ noteHeartbeat
       │ validation (view)                   │ (MONITOR_ROLE only)
       │  • escrow check                     ▼
       │  • B-DRAIN v2 check (X_p vs A_p)  ┌──────────────┐
       │  • B-STALE v2 check (lastHB_p)    │  stream      │
       │  • defender caps (via registry)   │  (quota,     │
       │ postOp (writes)                   │   checkpoint)│
       │  • exact-charge reconstruction    └──────────────┘
       │  • X_p / SHORT_p update
       │  • debit ledger
       └───────────────────────────────────────────────────────┘
       Money OUT (all gated by GATE-HOT, all custody-bound to sponsor(p)):
         withdrawFromEntryPoint / withdrawStake / withdrawNative /
         withdrawEscrow / creditEscrowFromFloat / drainToSponsor (timelock only)
```

**One float, one halt, one gate per policy.** The float `F_p = D_p − E_p` is the
single money quantity that every mechanism protects: B-DRAIN v2 protects it from
unaccounted `postOp` charges; B-STALE v2 protects it from slow drains during
monitor outages; GATE-HOT protects it from withdrawals; B-FUND v2 protects its
accounting from unaccounted deposits. The defender's hard cap `C_p` and the float
target `H_p` are the two size parameters; everything else derives from them
(ACCOUNTING_MODEL.md §2).

### 1.4 The two halts (validation-time, independent)

Validation reverts if EITHER condition holds (independent checks, same call):

```
SHORT_obs > H_halt_p                     → DrainHalt          (timelocked resetCap() to clear)
now − lastHeartbeatAt > T_stale_p        → StaleMonitor       (self-heals on next heartbeat)
```

The drain halt is about MONEY (reverted charges); the staleness halt is about the
MONITOR (liveness). They compose without interference: a staleness halt never
clears a drain halt (different state), and a `resetCap()` never clears a staleness
halt (different state). The defender's circuit breaker (`evaluateAndTrip` trip) is
a THIRD, independent halt (spend-rate). All three are fail-closed; recovery
authorities differ (timelock / monitor-itself / admin `resetCircuitBreaker`) and
must not be conflated in the runbook.

### 1.5 B-LEDGER vs B-SLIM (ledger shape — NOT resolved by this document)

The design carries two ledger variants because the re-audit could not settle which
ships:

- **B-LEDGER** (three counters: `E_p`, `X_p`, `SHORT_p` as distinct storage): first
  escrow debit 27,700–34,700 gas; validation worst ≈ 268,977 gas (ESTIMATED);
  300k floor CONDITIONAL PASS (margin ~1k — test 16B decides).
- **B-SLIM** (single-balance: escrow tracked as `D_p − F_p` derived, one counter):
  first escrow debit 10,350–13,100 gas (design's 22,000 REFUTED); validation worst
  ≈ 262,577 gas (ESTIMATED); 300k floor PASS.

The binding postOp path is given for BOTH shapes (GAS_METHODOLOGY.md §5); the
shipping binary's shape decides (O-F2). **No design figure in the 8.5.4 package may
cite a Method A delta as a true cost, and no figure may assume one ledger shape
without stating which.**

---

## 2. Canonical constants (R1 fixture, U=3, 1 gwei) — FRAME-corrected

| Symbol | Value | Status |
|---|---|---|
| `WORST` (maxSpendPerTx) | 1,220,000 gas = 0.00122 ether | PROVEN (validation check 8) |
| `FRAME` (true `_postExecution` entry overhead) | 6,545–6,644 gas (adopt 6,644 max) | MEASURED (19B re-run) |
| `OVH` (design formula residual) | 696–1,101 gas (adopt 6,000 as conservatism) | MEASURED (19B re-run) |
| `ADDON_GAS` | 90,600 gas | PROVISIONAL (fixture; test 19B on B binary) |
| `W′ = WORST + ADDON_GAS × feeCeiling` | 1,310,600 gas = 0.0013106 ether | RECOMPUTED from measured FRAME |
| `H_p = (10U_p+1)·W′_p` | 0.0406286 ether ≈ 0.04063 | RECOMPUTED |
| `H_MIN_FLOAT` | 0.013106 ether | RECOMPUTED |
| `H_halt_p = H_p − maxSpendPerTx_p` | 0.03941 ether | DERIVED (B-DRAIN v2) |
| No-false-halt margin | 0.00403 ether | DERIVED (B-DRAIN v2) |
| `C_p` (defender hard cap) | `D0_p − H_p` | DERIVED (B-CONFIGURE v2) |
| `T_p` (trip threshold) | `⌊4C_p/(5W_p)⌋` | DERIVED (B-CONFIGURE v2) |
| `F_PREAMBLE` | 1,257–1,261 gas (adopt 1,261) | MEASURED (penalty identity) |
| `F_epilogue` | 5,288–5,383 gas | MEASURED (penalty identity) |
| Binding postOp (frame) | 431,206 + debit → 441,556–465,906 gas | MEASURED (19B re-run) |
| PostOp floor | **700,000 gas (RETAINED)** | PASS on every basis (10.74–36.2%) |
| Validation floor | **300,000 gas (CONDITIONAL PASS)** | B-LEDGER ≈ 268,977 (ESTIMATED, margin ~1k); test 16B decides; fallback 310k + cascade (GAS_METHODOLOGY.md §7) |
| Effective callGas ceiling | ~100k gas (R1 fixture) | MEASURED (D-7b/C-4 reproduced) |

**Cascade rule.** If test 16B forces the validation floor to 310k, then `WORST` →
1,230,000, `W′` → 1,320,600, `H_p` → 0.04094 ether, `H_MIN_FLOAT` → 0.013206
ether, and every downstream constant (caps, B-DRAIN `H_halt`, floors' headroom)
recomputed. The cascade is stated here so it is decided as one change.

---

## 3. Threat model — adversary classes (Theorem B-2′ §2)

| Class | Actor | Power | Covered by the design? |
|---|---|---|---|
| A1 | Users (authorised spenders) | Submit UserOps; hold reservations; can grief via reverted `postOp`s and lock-exhaustion | YES (clause a) — except enumerated channels CH-1–CH-11 |
| A2 | Per-policy sponsor | Funds the unit; can withdraw (gated, custody-bound); can change sponsor only while unfunded | YES (clause a) — except enumerated channels |
| A3 | Per-policy faults | A bug in one policy's instance state (paymaster/defender/reservation/stream) | YES (clause a) — except enumerated channels |
| A4 | Shared-code faults | A bug in shared code (registry, EntryPoint, OZ libraries, shared defender logic) | **NO** — clause (b) makes no claim vs A4, except: no shared stake pool exists (PROVEN); `updatePolicy` re-pointing is gated while funded |
| A5 | Shared operator | Timelock/admin/registry-admin/reserver keys; can pause, withdraw (to sponsors), change caps, re-point | **NO control isolation** — clause (c): weakened funds-flow claims C-F1/C-F2 only (operator can only move funds to the policy's own sponsor; cannot spend `q`'s deposit on `p`'s ops — conditional on P0-5 §5.1) |
| A6 | Shared infrastructure | Monitor, bundler, RPC, chain liveness, EntryPoint/protocol-level failure | Solvency isolated (clause d); **liveness NOT** — correlated halt is possible and demonstrated (T-B2-4) |

**What "isolation" means in this document.** Clause (a): a fault or attack confined
to `p` cannot change `q`'s money state (`F_q`, `E_q`, `D_q`, `St_q`) or `q`'s
availability, EXCEPT through the enumerated shared channels (§4), each of which is
either CLOSED, CONDITIONAL on a named mechanism, or ACKNOWLEDGED with a bound.
Clause (b): no claim is made vs shared-code faults — the design does not pretend
otherwise. Clause (c): the shared operator is trusted for control; the design
bounds what the operator can DO with money (custody + gates), not what the operator
can DECIDE. Clause (d): solvency is isolated vs infrastructure failure (money
cannot move without a transaction); liveness is not (a monitor outage halts every
policy simultaneously — by design, fail-closed).

### 3.1 Trust assumptions (stated, not hidden)

1. **The timelock/admin is honest-but-compromisable.** Its keys are the single
   point of control failure. Defence is key hygiene, timelock delay (so a
   compromise is observable before it executes), and off-chain alerting — not
   on-chain mechanisms. (T-B2-2 expects the operator's power to be real.)
2. **The monitor key is honest-but-compromisable (T6).** A compromised monitor key
   defeats B-STALE v2 (ATTACK_TRACES.md §2, S-A6). Defence is key hygiene, rotation,
   and cadence-based anomaly detection — operational, not on-chain.
3. **The sponsor is trusted for funding.** A sponsor who funds a unit can drain
   their own funds (gated, custody-bound to themselves). Direct-deposit masking is
   self-funded 1:1 (ATTACK_TRACES.md §1, A4).
4. **EntryPoint v0.7.0 canonical code is trusted.** The prefund bound, the
   two-loop `handleOps` shape, and `F_PREAMBLE` all depend on it. A different
   EntryPoint version requires re-measurement (GAS_METHODOLOGY.md §4 method).
5. **The bundler is untrusted for ordering but trusted to execute.** Same-bundle
   ordering attacks are bounded by the B-DRAIN v2 proof (the prefunds that fund the
   blind window are the same prefunds the check already counted).
6. **Off-chain monitor evaluation cadence and alerting are operational duties.**
   B-STALE v2 proves the heartbeat is fresh and the key is live; it does NOT prove
   the monitor evaluated spend or delivered an alert. An off-chain watchdog must
   page a human if heartbeats or evaluations stop.

---

## 4. Shared channels (CH-1–CH-11) — enumeration and status

| # | Channel | Mechanism | Status |
|---|---|---|---|
| CH-1 | Registry global total (`getTotalSpent`) | One global counter read by every policy's `checkGlobalCaps` | CONDITIONAL — closes only on the M-A rewire (per-policy totals; the global total must not gate any single policy's validation) |
| CH-2 | Rollover (daily spend reset) | Permissionless `rollover()` restores daily remaining on ALL policies simultaneously | ACKNOWLEDGED — simultaneous effect is expected (T-B2-6); bounded by the per-policy daily cap |
| CH-3 | NFT re-binding | `setTokenPolicy(tokenId, otherPolicy)` moves an entitlement between policies | CONDITIONAL — closes only on the P-FREEZE-B freeze (reverts while either policy funded) |
| CH-4 | NFT transfer | Entitlement NFT transfer moves spend authority between users | ACKNOWLEDGED — bounded by the per-policy cap; the NFT is a bearer entitlement by design |
| CH-5 | EntryPoint `msg.sender` keying | `withdrawTo`/`withdrawStake` key on caller | CLOSED — only `pm_p` can move `D_p`/`St_p` (B-1/B-2) |
| CH-6 | EntryPoint shared code | A bug in the canonical EntryPoint affects all policies | EXCLUDED by class (A4 — no claim) |
| CH-7 | Stream `setRegistry` | Re-points the stream's registry (spender side effect) | CONDITIONAL — closes only on the P-FREEZE-B freeze |
| CH-8 | One-bundle delay | A bundle containing ops for `p` and `q` delays `q`'s ops by one bundle | ACKNOWLEDGED — bounded by one bundle's execution time; no money effect |
| CH-9 | Roles (admin/owner) | Shared roles across policies | EXCLUDED by class (A5 — no control isolation claim) |
| CH-10 | Gas price | A gas-price spike raises every policy's per-op cost simultaneously | ACKNOWLEDGED — bounded by `maxSpendPerTx` per op and `W′` per policy |
| CH-11 | `checkpointStream` | Permissionless checkpoint updates accrued quota on the stream | ACKNOWLEDGED — monotone-forward-only; stale-checkpoint over-admission bound exactly 0 (8.4) |

**Completeness of this enumeration: NOT PROVEN.** It is the best enumeration the
design team could produce (70 transitions enumerated from first principles in
TRANSITION_TABLE.md). An independent re-enumeration is required (proof obligation
B2-9, PROOF_OBLIGATIONS.md §7). Any channel found by the re-enumeration that is not
in this table is a finding against the design, not a gap in the table's formatting.

---

## 5. The seven P0 mechanisms — design summaries

Each mechanism is specified in full in its own deliverable; this section states the
design decision, the invariant, and the proof status. **For every proposed fix:
attack sequence, invariant, formal reasoning, falsification test, residual risk**
— the full treatment is in ATTACK_TRACES.md and PROOF_OBLIGATIONS.md.

### 5.1 P0-1 — B-DRAIN v2 (non-vacuous halt)

**Decision.** Replace the vacuous `SHORT_p` with two independently measured
quantities: `E_p` (paymaster counters — `D0_p + N_p − X_p`, where `N_p` is
paymaster-mediated deposits and `X_p` is paymaster-mediated settled charges) and
`A_p` (live `entryPoint.balanceOf(pm_p)`). `SHORT_obs = E_p − A_p −
prefund_current` (validation-time, with the current op's prefund subtracted so the
check is exact). Exact-charge reconstruction in `postOp`: `charge_true = preCost +
F_preamble + T + penalty`, with `F_PREAMBLE = 1,261` (measured 1,257–1,261),
`CALL_OVERHEAD` ≈ 1,000 ± 500 (ESTIMATED), `EP_OVERHEAD` ≤ 5,000 (ESTIMATED).
Per-op error ≤ ~11,000 gas, all toward masking (never creep).
**Invariant.** `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p` where `SHORT*` is the true
cumulative reverted-`postOp` charge since last reset.
**Proof status.** Unit-level proof COMPLETE (ACCOUNTING_MODEL.md §2.4). Integration
proof NOT PROVEN (O-E1 — no reachable real-`handleOps` `postOp`-revert trigger
demonstrated). The mechanism is defence-in-depth for an unproven event until a
trigger is found or the float rule is restated without claiming a demonstrated loss.
**Preconditions (P-DRAIN-1–5).** D-1 in exact form; on-chain `#authorised(p) ≤ U_p`
in `authorizeUser` (NEW code); `maxSpendPerTx ≠ 0` and `updatePolicy` cannot raise
it while funded; `H_p > 10·U_p·maxSpendPerTx` at funding; context always non-empty.

### 5.2 P0-2 — B-STALE v2 (real liveness)

**Decision.** `MONITOR_ROLE` heartbeat (`observedBlockNumber` ≤ 10 blocks old)
mirrored to the paymaster via `noteHeartbeat`; `evaluateAndTrip()` stays
permissionless but writes NOTHING to liveness — the separation is the whole BX-11
fix. Timeout `T_stale = κ·W_p`, κ = 1/8 default → max slow-drain loss ≈ 0.1·`C_p`;
`2W_p` REFUTED (at κ=2 the "bound" permits 1.6×`C_p` — the cap binds first).
Self-healing (no timelock to recover). 48h concern answered: max loss during any
monitor outage = `C_p + H_p + μ·C_p` independent of `T_stale`; at max window
(W=86400, κ=1/8) the clock is 3h with a 10%-of-cap bound.
**Invariant.** Slow-drain loss before the staleness halt `< 0.8·κ·C_p`.
**Proof status.** PROVEN for the stated scope (heartbeat freshness + separation).
NOT defended: T6 (monitor key compromise) and T7 (censorship) are stated assumptions.
**Costs (ESTIMATED).** Heartbeat ~5k gas; `evaluateAndTrip` ~128k at W=3600, ~3M at
W=86400 — test 21B must measure.

### 5.3 P0-3 — B-CONFIGURE v2 (exact schema)

**Decision.** Five-term sum deleted; `WORST_p := policy.maxSpendPerTx` (proven from
validation check 8, `GasPassPaymaster.sol:1618-1619`); funding requires
`maxSpendPerTx > 0`. `W′_p := WORST_p + ADDON_GAS × feeCeiling_p` (new per-policy
fee ceiling, default 1 gwei; ADDON_GAS = 90,600 fixture, PROVISIONAL pending test
19B on the B binary). `H_p := (10U_p+1)·W′_p`; `C_p := D0 − H_p` (minus `δ_race`
when B-CAP-RESERVE absent); `T_p := ⌊4C_p/(5W_p)⌋`; degenerate floor `C_p ≥ W′_p`
(wei-denominated). Funding gate enforces parameter equality vs the `D_ref`
snapshot; bootstrap mode (inactive + unallowlisted policy); resetCap (first-reset
exemption `D_ref==0` still requires `R_p==0`; later resets pause → wait `R_p==0` →
resetCap → unpause; Y-4 reset forgives accumulated `SHORT_p`, monitor-visible).
Ownership transfer T1–T5 (incl. acceptOwnership-by-timelock). Setter bounds Y-10
(cap/threshold/window non-zero, 600 ≤ W ≤ 86400, W % 60 == 0). Env vars REQUIRED
(no warn-and-continue).
**Proof status.** Schema COMPLETE (9 positive + 27 negative test vectors:
P-VEC-0–9, N-FUND-1–12, N-CFG-1–9, N-SET-1–5, N-RST-1–3, N-OVF-1–2, N-FEE-1–3,
N-U-1–2, N-DRACE-1–2). B-CAP-RESERVE dependency: the simple cap form is
CONDITIONAL on (a) a complete decrement set, (b) a reserve-time cap admission
check, (c) the D-1 form, (d) the own-`w_i` double-count resolution — else the
`δ_race` fallback applies.

### 5.4 P0-4 — P-FREEZE-B v2 (reproducible inventory)

**Decision.** The "15" is DISPROVEN under every reading — 13 real functions + 1
incoherent row + 1 phantom (row 15 `setRequiresReservation`, zero hits in the repo;
the flag lives in the policy struct via `updatePolicy`). True count by grep: **105**
externally callable functions (103 strictly state-mutating: 79 implemented + 24
inherited OZ; plus 2 view/pure entry points) across 7 contracts; **48 numbered rows
in freeze/gate scope** (50 dispositions incl. `authorizeUser` + `createStream`); the 15-row table omits 35. Freeze key
corrected: `E_p > 0` replaced by `D_p > 0 OR R_p > 0` with read chains + new state
(immutable `policyId` on defender/stream, `totalLiveReservations`,
`liveCountByStream`, NFT registry pointer, `fundedPolicyCount`). `updatePolicy`
field-level gate table (exhaustive; gas-cap raises, sponsor/paymaster/entitlement
re-pointing, target additions, `requiresReservation` true→false all forbidden while
funded; tightening permitted). Value-out V-1–V-7 (incl. `withdrawStake`/
`withdrawNative` custody + timelock-drain; separate timelock-only
`drainToSponsor()`; M7 enforcement site named).
**Proof status.** Inventory REPRODUCIBLE (grep commands in SETTER_INVENTORY.md §1;
every row cites contract, signature, access control, and state affected). Freeze
checks do not exist in code today — every §7 test currently FAILS against shipped
contracts (which is itself the falsification of any claim that the freeze already
exists).

### 5.5 P0-5 — GATE-HOT (one consistent withdrawal gate)

**Decision.** Single gate replacing the false `min(F−R, D−R−H)`: precondition (0)
`F_p − R_p ≥ H_p` + (1) `amount ≤ F_p − R_p − H_p` (float-reducing); (2) `amount ≤
E_p − R_p` AND `amount ≤ D_p − R_p − H_p` (escrow-reducing). One floor `H_p` for
all float-reducing moves; `H_MIN` gate discarded (BX-12/Y-2 resolved — below-target
credit never useful, breaks the T-16 bound); `H_MIN` retains one role: absolute
admission floor. Invariants I-W1–I-W8. All six paymaster value-out functions gated
+ custody-bound (recipient derived live from `registry.getPolicy(p).sponsor`; NO
`to` parameter anywhere — shipped signatures must change). `drainToSponsor()`
(timelock + paused + `R_p == 0` + atomic `E_p := 0` + B-DRAIN re-baseline to zero)
— the ONLY path bypassing GATE-HOT, by strictly stronger preconditions. Bypass
proof §6 of the withdrawal draft, 18 cases (B-1–B-18 — reproduced in
ATTACK_TRACES.md §3).
**Proof status.** Gate algebra PROVEN (ACCOUNTING_MODEL.md §4). Depends on §5
companion gates (`updatePolicy` D==0 gates, ownership freeze, validation-time
wiring checks) + Y-5 single-release (reverted postOp releases NOTHING in its tx;
later markFailed/release/releaseExpired releases FULL reservedAmount exactly once).
**Tests:** F-1–F-11.

### 5.6 P0-6 — B-FUND v2 (direct depositTo)

**Decision.** Rejection impossible (EntryPoint immutable canonical code;
`depositTo` permissionless, `StakeManager.sol:63`; `receive()`:42 forwards plain
transfers to `depositTo(msg.sender)`). Quarantine impossible (single-uint deposit,
no callback). **Detect + reconcile (adopted).** IN/OUT definitions fixed (Y-3): IN
counts only paymaster-mediated deposits; OUT only paymaster-mediated debits;
`creditEscrowFromFloat` moves neither; `withdrawStake`/`withdrawNative` move
neither. Reconciliation: monitor alerts on `Deposited` events not from the funding
flow → guardian pause above dust threshold (`H_p`/100) → timelock
`rebaselineDeposit()` after `R_p==0` (absorbs surplus into `D0`, records
`maskedAtMost`) → unpause. Masking bounded 1:1 (self-funded); worst case degrades
the early-halt guarantee to deposit exhaustion. Full closure via a count-based
detector specified as P1, blocked on BX-15 + test 16B. Open question: whether
reverted ops consume attacker quota. B-FUND restated as a *sponsoring* property
(validation-time fail-closed checks), NOT "no miswired unit can be funded".
**Proof status.** Bypass demonstrated, not denied (F-2/F-3). Reconciliation
demonstrated as a procedure. Full closure NOT PROVEN.

### 5.7 P0-7 — Theorem B-2′ (restated isolation)

**Decision.** Original unqualified statement WITHDRAWN. Six adversary classes
(A1–A6, §3). Clauses: (a) isolation holds vs A1/A2/A3 except via enumerated §4
channels; (b) NO claim vs A4; (c) NO control isolation vs A5, but weakened
funds-flow claims C-F1/C-F2 (operator can only move funds to its own sponsor,
cannot spend `q`'s deposit on `p`'s ops — conditional on P0-5 §5.1); (d) solvency
isolated vs A6, liveness NOT (correlated halt). 11 shared channels CH-1–CH-11
(CH-1 registry global total — CONDITIONAL on M-A rewire; CH-3 NFT re-binding —
CONDITIONAL on freeze; CH-7 stream setRegistry — CONDITIONAL; CH-2 rollovers,
CH-4 NFT transfer, CH-8 one-bundle delay, CH-10 gas price, CH-11 checkpointStream
— ACKNOWLEDGED with bounds; CH-5/CH-6 EntryPoint keying — CLOSED; CH-9 roles —
EXCLUDED by class). Channel enumeration completeness NOT PROVEN (needs independent
re-enumeration, B2-9). Sub-verdicts: (a) PASS conditional; (b) FAIL for stake
(shipped), PASS-conditional otherwise; (c)(d)(e) PASS on-chain, qualified. No
shared stake pool exists (PROVEN). Tests T-B2-1–T-B2-7 (several designed to EXPECT
the cross-policy effect, proving exclusions are real).

---

## 6. What is NOT in this design (explicit exclusions)

1. **No implementation.** No Solidity, SDK, dashboard, deployment script, or
   production configuration is changed by this phase. Every "must" in this document
   is a design requirement for a future implementation decision, not a description
   of shipped code.
2. **No deployment.** No transaction, no wallet, no PHRS. The deployment blockers
   from 8.6 (no JS-tracer Debug API, no public bundler, faucet amount unverified,
   no testnet deployer wallet, no competition link) are unchanged and are not
   addressed here.
3. **No shared-operator defence.** The timelock/admin is a single point of control
   failure by design. Multi-sig, key rotation, and timelock delay are operational
   mitigations, not part of this design's proof.
4. **No monitor-key defence beyond hygiene.** T6 is a stated assumption.
5. **No B-FUND full closure.** Detect + reconcile is adopted; the count-based
   detector is P1.
6. **No B-SLIM/B-LEDGER resolution.** Both shapes are carried; the shipping binary
   decides (O-F2).
7. **No 650k floor.** It passes on the frame basis but is NOT recommended (the
   shipping binary is unmeasured). The 700k floor is retained.

---

## 7. Dependencies between the seven mechanisms

```
B-CONFIGURE v2 ──► H_p, C_p, T_p, W′ (sizing) ──► B-DRAIN v2 (H_halt), GATE-HOT (H_p floor)
P-FREEZE-B v2 ──► updatePolicy gates, ownership freeze ──► GATE-HOT (B-8/B-9/B-10/B-14)
P-FREEZE-B v2 ──► defender.setRegistry freeze ──► B-STALE v2 (heartbeat mirror integrity)
B-DRAIN v2 ──► SHORT_p / X_p counters ──► GATE-HOT (drain re-baseline to zero)
B-FUND v2 ──► rebaselineDeposit() ──► B-DRAIN v2 (re-baseline after direct deposit)
GATE-HOT ──► custody (sponsor(p)) ──► B-FUND v2 (direct deposits cannot create an out-path)
B-STALE v2 ──► lastHeartbeatAt ──► validation (third halt, independent of the other two)
Theorem B-2′ ──► enumerates the channels the other six mechanisms must close
```

A mechanism's proof is conditional on its dependencies shipping. In particular:
GATE-HOT's bypass proof is void without the P-FREEZE-B companion gates; B-DRAIN
v2's no-false-halt property is void without P-DRAIN-1/2/4; B-STALE v2's bound is
void if `evaluateAndTrip()` is ever allowed to write liveness state. The
VERDICT.md verdict is therefore about the PACKAGE, not about any single mechanism.

---

## 8. Verdict inputs (summary — see VERDICT.md for the verdict)

| P0 | Mechanism | Design verdict | Blocking condition |
|---|---|---|---|
| P0-1 | B-DRAIN v2 | CONDITIONAL PASS | O-E1 (integration NOT PROVEN); estimated coefficients (15B/16B) |
| P0-2 | B-STALE v2 | CONDITIONAL PASS | T6/T7 stated assumptions; `evaluateAndTrip` gas unmeasured (21B) |
| P0-3 | B-CONFIGURE v2 | CONDITIONAL PASS | B-CAP-RESERVE dependency; ADDON_GAS provisional (19B on B binary) |
| P0-4 | P-FREEZE-B v2 | CONDITIONAL PASS | Inventory reproducible; freeze checks do not exist in code today |
| P0-5 | GATE-HOT | CONDITIONAL PASS | Depends on §5 companion gates + Y-5 single-release |
| P0-6 | B-FUND v2 | NOT PROVEN as closure / CONDITIONAL PASS as bounded mitigation | Full closure via count-based detector is P1 (BX-15 + 16B) |
| P0-7 | Theorem B-2′ | CONDITIONAL PASS | Channel enumeration completeness NOT PROVEN (B2-9) |

**Gas (supporting):** 700k floor PASS on every basis; validation floor CONDITIONAL
PASS (16B decides); `W′`/`H_p` recomputed from measured FRAME; penalty gap G
RESOLVED; postOp-revert charge NOT PROVEN (O-E1).
