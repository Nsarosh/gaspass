# Phase 8.5.3 — Open Risks

**Status:** DESIGN ONLY. Companion to `PHASE_8_5_3_OPTION_B_DESIGN.md`.
**Provisional verdict:** **CONDITIONAL PASS — SPECIFIC BLOCKERS REMAIN** (see §3).
This register consolidates every open risk from the three sergeant drafts (S1 O-B-1–O-B-12,
S2, S3 O-D1–O-D4 / O-E1–O-E4 / O-F1–O-F3) with the coordinator's severity and blocking
assessment. Nothing in this register is a FAIL of the design as specified; the P0/P1 items
are measurements and owner inputs that must exist before an implementation decision.

## 1. Consolidated risk register

| ID | Risk | Severity | Blocks | Owner / next step |
|---|---|---|---|---|
| O-E2 | B gas floors unmeasured (projections only — no B-unit measurement exists) | **P0** | B implementation (measure first) | Measurement team: build + run G-8-B suite (Gas Analysis §6, tests 14B–22B) |
| O-B-1 | G-8-B suite (tests 14B–22B) does not exist — must be built from scratch | **P0** | B implementation | Measurement team: disposable Foundry harness in /tmp; method + results written into the repo (the 852f harness was lost this way — do not repeat it) |
| O-E1 | No reachable real-`handleOps` `postOp`-revert trigger demonstrated (G8 §B.2 gap survives); B-DRAIN integration test conditional (unit-level proof exists) | P1 | B-DRAIN integration proof (unit proof exists) | Measurement team: find a trigger (a `postOp` that reverts through real `handleOps` without breaking the EntryPoint's cleanup path); if none is found, record B-DRAIN as unit-proven only |
| O-B-2 | FRAME ≤ 5,000 provisional (R-FRAME); if test 19B measures a larger frame, `W′` and every derived constant must be recomputed | P1 | Implementation decision | Measurement team: test 19B |
| O-D1 | FRAME bound in `W′` still unmeasured (B-5 survives under B) | P1 | B implementation (measurement, not design) | Same as O-B-2 (duplicate entry from S3 — merged; keep both IDs for traceability) |
| O-F2 | B-SLIM vs B-LEDGER binary undecided for measurement purposes — the floors must be measured on the binary that ships | P1 | B measurement (measure the binary that ships) | Owner: confirm B-LEDGER primary (coordinator decision R-LEDGER); measurement team measures that binary |
| O-F1 | "P ≤ 5" replaced by a budget formula — the formula needs the deployer's actual held balance + stake choice, neither recorded yet | P1 | Architecture decision sign-off | Owner: two numbers — stake choice (0.1 vs 1.0) and held PHRS |
| O-D4 | Per-policy float top-up duty assigned to sponsors but not yet staffed in any deployment record | P1 | Deployment (record per policy: sponsor + funding source + response time) | Owner/deployment record |
| O-D3 | Single-EOA proposer+executor collapses timelock separation | P1 | Deployment record must name distinct proposer/executor or record the accepted residual | Deployment record |
| O-B-3 | The `creditEscrowFromFloat` gate (float never below minimum) must be verified in the shipped code — the 8.5.1-D audit found the analogous gate missing (D-1 not enforceable as specified) | P1 | Implementation (code check) | Re-audit: enumerate the shipped transitions against the Accounting Proof §2 table |
| O-B-5 | Per-policy `U`/`u_p` values unrecorded; the monitor alert threshold depends on them | P1 | Deployment (record per policy) | Owner/deployment record |
| O-E4 | B-STALE default-ON halts a policy on monitor outage (fail-closed by design) | P2 | Deployment decision (override must be conscious + timelock-gated) | Owner: accept default-ON or record a timelocked override |
| O-E3 | B-DRAIN masking term delays the halt (~13 settled ops per masked revert, bounded) | P2 | None (bound stated, Defender §4) | None — accepted as a delay, not a bypass |
| O-D2 | `pointerAgreement_p()` clause (vi) (spender authorisation) may have no on-chain view | P2 | None (fails closed at validation) | Implementation: provide the view or document the fail-closed behaviour |
| O-B-4 | B-SLIM binding postOp unmeasured; measure on the shipping binary, never by subtraction | P2 | None unless B-SLIM ships | Measurement team: test 17B if B-SLIM ships |
| O-F3 | Faucet rate unverified (0.2/day vs 0.02/day, Phase 8.6) — 10× swing in faucet-days funding | P2 | Funding plan (live portal read by the user) | User: read the portal amount/cooldown in a browser |
| O-B-6 | The 10% unused-execution-gas penalty is bounded inside `W′` by the R1 fixture; a policy with non-fixture gas limits must recompute `W′` from its own limits | P2 | Deployment (per-policy Configure derivation) | Configure script (Defender §9, step 2 — computed from live limits, not hardcoded) |
| O-D5 | Migration is a multi-step manual procedure enforced by the Configure script's migration mode, not by an on-chain state machine; a partial migration (row moved before the old unit is drained) violates I-MIGRATE | P2 | None (script assertion + timelock delay bound the window) | Future improvement: on-chain migration state machine in the registry; not a blocker |
| O-B-7 | R-B-SHARED: shared registry/NFT/EntryPoint code is a trust assumption outside Theorem B-2 | P2 | None (stated explicitly in the proof) | Re-audit: confirm the shared-code assumption is the same one every paymaster design carries |
| O-B-8 | `unrecordedSpend_p` grows monotonically between resets; a defender bug failing every `recordSpend` halts the policy at the cap until the defender is fixed AND the cap is reset | P2 | None (fail-closed, correct direction; availability cost runbooked) | Runbook: defender-fix + cap-reset procedure |
| O-B-9 | Lazy expiry means `R_p` can overstate live reservations between expiry and the next interaction (transient, conservative overstatement — blocks admissions, never over-admits) | P2 | None | Monitor: alert on aged `R_p` |
| O-B-10 | The B-STALE override, if ever used, must be a timelock decision; an operator toggle would silently disable the dead-man's switch | P2 | Deployment (no operator toggle may exist in the shipped interface) | Re-audit: confirm no operator override path exists |
| O-B-11 | The freeze table (P-FREEZE-B, 15 setters) is enforced in the contracts; a contract bug omitting a setter reopens X-23 per policy | P1 | Implementation (code check) | Re-audit: enumerate the shipped setters against the 15-row table |
| O-B-12 | B-CAP-RESERVE is RECOMMENDED, not required; if it is not adopted, the `δ_race ≤ (10·U_p − 1) × WORST` bound must be carried and the cap sized against it | P1 | Implementation decision (adopt the ledger or carry the bound) | Implementation team: record the choice; re-audit verifies the cap sizing matches the choice |

## 2. What B does NOT solve (stated plainly)

- **The FRAME gap persists** (blast radius local to one policy, not eliminated). FRAME is
  bounded inside `W′`, not removed.
- **The 700k floor does not disappear.** B needs the 700k floor just as A-P did (on the
  corrected binding path); the floor question is settled, not dissolved.
- **Defender early trip is monitor-dependent.** The ~80% trip fires only if the monitor
  calls `evaluateAndTrip()`; the hard cap and B-DRAIN are on-chain, the early trip is
  not. B-STALE converts a silent monitor failure into a loud halt — it does not make
  the monitor unnecessary.
- **Reverted-`postOp` drain is bounded per policy, not eliminated.** B-DRAIN halts it;
  the drain itself (up to `H_p + W′` per policy) is a real loss when it happens.
- **`recordSpend` undercount is bounded, not eliminated.** B-U-COUNTER puts the
  undercount inside the cap check; a broken defender still halts the policy at the cap.
- **Float top-up duty is per-policy and sponsor-owned, not eliminated.** Each policy
  needs a staffed funding source (O-D4).
- **Shared-code risk remains** (R-B-SHARED, O-B-7).
- **Funding scales linearly in P** with no justified sharp threshold. The decision is
  the budget formula (Architecture Decision §3), not a P constant.
- **The G-8-B suite does not exist.** Every B gas figure that is not a measured A-P
  baseline plus an analytic debit is a projection until the suite runs.

## 3. Provisional verdict and its conditions

**CONDITIONAL PASS — SPECIFIC BLOCKERS REMAIN.**

The design is complete and coherent: all seven 8.5.2 review findings are resolved as
specified, the accounting theorems are proven by induction under stated bounds, and the
architecture recommendation (Option B, B-LEDGER primary) is justified on structural
isolation rather than code-change count. No property in this package is FAIL.

It is CONDITIONAL, not a full DESIGN PASS, because the following specific blockers
remain before any implementation decision:

1. **G-8-B measurement suite (tests 14B–22B) does not exist** (O-E2, O-B-1). FRAME ≤
   5,000, OVH ≤ 6,000, validation ≤ 270,000, and the B-unit binding postOp are
   PROVISIONAL bounds — specified, not measured. Implementation requires the suite
   built and run first.
2. **B-DRAIN integration test is conditional** on finding a reachable real-`handleOps`
   `postOp`-revert trigger (O-E1 — the G8 §B.2 gap; unit-level proof exists).
3. **Owner inputs unrecorded:** stake choice (0.1 vs 1.0), held PHRS budget (for the
   `P_max` formula), per-policy concurrent-user counts `u_p`/`U`, monitor staffing and
   the B-STALE override decision (O-F1, O-D4, O-E4, O-B-5).
4. **B-SLIM vs B-LEDGER binary** is decided (B-LEDGER primary, R-LEDGER) but the
   shipping binary's floors must be measured on that binary (O-F2, O-B-4).
5. **Independent adversarial re-audit required** — this package is provisional by
   design; a separate reviewer must try to break every invariant before implementation.

**What this verdict authorises:** building and running the G-8-B measurement suite, and
the independent adversarial re-audit. **What it does NOT authorise:** implementation,
deployment, or any transaction. U-6 is MOOT under B (no shared float) and is recorded
as such; it reopens only if a shared-paymaster cohort is ever added.

## 4. Re-audit handoff — what the independent adversarial reviewer should attack

The reviewer is a separate agent, not part of this team. The strongest attacks to
attempt, in priority order:

1. **The §2 transition table (Accounting Proof).** Enumerate the shipped contracts'
   transitions and find one outside the table, or one whose effect on `Ψ_p` the table
   misstates. A single missing transition falsifies Theorem B-1 (claim B-C14 is the
   known NOT PROVEN item — attack it first).
2. **I-FRAME.** Measure FRAME on a B unit (test 19B). If FRAME > 5,000, every derived
   constant falls. Also check whether the EntryPoint charges anything the `W′`
   formula omits (e.g. a second frame on the revert path).
3. **The combined withdrawal gate.** Find a value-out path that bypasses either
   conjunct — especially `withdrawFromEntryPoint`'s live code path (the 8.5.2 §8
   omission) and any owner-only function that moves funds without the gate.
4. **B-DRAIN's counters.** Find a deposit movement that `IN_p`/`OUT_p`/`S_p` fail to
   capture, making `SHORT_p` understate the drain. In particular: does the EntryPoint
   charge anything on a path where the paymaster's counters do not move?
5. **The masking bound.** Construct a settled-operation sequence that masks a reverted
   drain longer than the ~13-ops-per-revert bound, delaying the halt past `H_p + W′`.
6. **P-FREEZE-B completeness.** Enumerate the shipped setters and find one missing
   from the 15-row table (the 8.5.2 inventory missed two — the same error may recur).
7. **The registry row.** Construct a registry state in which `pointerAgreement_p()`
   returns true but the row's paymaster is not the unit holding the policy's funds
   (row-mixup attack on Theorem B-2's deployment assumption).
8. **B-CAP-RESERVE vs `δ_race`.** If the ledger is not adopted, show the cap sizing
   does not cover `(10·U_p − 1) × WORST`; if it is adopted, find a path where
   `capCommitted_p` strands (never decremented) and halts admissions permanently.
9. **B-STALE's window.** Find a timing in which `lastEvaluateAndTripAt` is fresh
   while the defender's state is stale (e.g. `evaluateAndTrip()` called but tripping
   on stale buckets), so validation proceeds on a stale defender.
10. **The B-SLIM refutation.** If the reviewer believes S3's 562,904/568,104 subtraction
    is sound after all, they must produce a trace in which the 590,104 baseline
    contains an escrow debit to subtract. (The coordinator's position: no such trace
    exists — the baseline's debit was already absent.)

## 5. Standing blockers (unchanged — gate deployment + final submission)

1. **8.5.1-MED-1 MUST-FIX before final submission (user order 2026-12-07 ~23:02 Dhaka)**
   — this design is the fix's specification; implementation is NOT authorised by this
   phase.
2. Official competition link/source not verified (needs user, or standalone-build
   confirmation).
3. Testnet-only deployer wallet not provided (secure channel, never chat).
4. PHRS funding not provided (deploy ≈0.0165 PHRS + deposit + ≥1 PHRS stake + builder
   float; per-policy overhead under B per Architecture Decision §3).
5. No JS-tracer Debug API endpoint (safe-mode bundling BLOCKED; ZAN probe closed the
   last free lead — JS tracer rejected).
6. Public RPC lacks `debug_traceCall` (-32012) and rejects `forge script` (block-hash
   objects, -32602 PARAM_VERIFY_ERROR).
7. T13 live safe-mode verdict BLOCKED. Legacy 84-byte flag flip needs on-chain owner tx
   after deploy.
8. Git remote URL not provided (local commits only). ERC-1155 live mint/transfer/burn
   unproven. No live EntryPoint round-trip.
