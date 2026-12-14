# Phase 8.5.6 — Root-Cause Analysis

**Phase:** 8.5.6 Root-Cause Remediation & Security Architecture Closure.
**Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, HEAD `f776954` (Phase 8.5.7, DESIGN FAIL).
**Mode:** DESIGN ONLY. No production-contract or SDK changes. No deployment, no live transactions, no Mainnet, no PHRS, no paid services/APIs. No private keys or seed phrases. Budget $0.
**Method:** coordinator + 3 sergeants (S1: float/B-DRAIN/FRAME; S2: channels/theorem/B-FUND; S3: config/ledger/architecture). Evidence base: the 8.5.4 design (`425d262`), the 8.5.4 independent re-audit (`e6c549d`, 36 contradictions S1-N1–N7, S2-N1–N17, S3-N1–N12), Phase 8.5.5 (`7275456`), Phase 8.5.7 (`f776954`), and this phase's own executed tests against **pinned contracts** (byte-identical to the 425d262/e6c549d state). The live working tree's `contracts/` were modified mid-phase by another agent (Phase 8.5.8, currently non-compiling at `GasPassPaymaster.sol:1331`); no 8.5.6 measurement depends on that working tree.

## 0. Verdict

**DESIGN FAIL — IMPLEMENTATION PROHIBITED** (unchanged: O-E1 NOT PROVEN, U-7 NOT PROVEN, B2-9 REFUTED).

The failures are not three independent bugs. They share one root: **the design reasons about money, state, and isolation as if the paymaster could see and control them, while the actual architecture gives it neither the visibility nor the authority.** Every root cause below is a specific instance of that mismatch, proven by execution or by source inspection — not by re-reading the design documents.

**The one-sentence summary.** The EntryPoint owns the money and the revert boundary; the paymaster keeps a ledger it cannot observe, a halt it cannot persist, an enumeration it did not derive from the code, and a configuration schema it did not derive from the structs — and the topology the isolation claims depend on has no deployment procedure.

## 1. RC-1 — Split accounting authority (the U-7 root cause)

**What it is.** The EntryPoint holds the deposit (`deposits[paymaster]`, one balance per paymaster, not per policy). The paymaster keeps a local ledger (`N_p`, `X_p`, `R_p`, `F_p`) that it maintains from its own calls only. A direct call to `entryPoint.depositTo(paymaster)` bypasses the paymaster entirely: the EntryPoint balance rises, no paymaster function runs, no event is readable on-chain, and the ledger never learns of it.

**Why it is a root cause, not a bug.** Every U-7 failure is a corollary of this split, not a separate defect:
- Shared deposit double-counts: two allowlisted policies over one 10-ether deposit claim `F_p + F_q = 20 ether` vs 10 real (8.5.5 U7 test 8, adopted; S856-F11: full closure within the current architecture REFUTED).
- Direct deposit inflates the GATE-HOT allowance 1:1 (9.95937 → 10.95937 ether on +1 ether, test 5).
- Dust-splitting evades any per-event rule (25 × 0.0004 ether, test 6).
- "Masker cannot recover X" is false in shipped code: `withdrawFromEntryPoint(to, amount)` takes an arbitrary `to` (test 7).
- `rebaselineDeposit()` as specified launders surplus (U-7-F7; S856-F16).
- Reconcile requires `R_p == 0`, blockable forever via chained self-reservations.
- Forced native transfers (selfdestruct) create unattributed surplus invisible to every deposit read (+0.3 ether → EntryPoint, +0.7 ether → paymaster, tests 3–4; S856-F15 PROVEN).
- The count-based detector (closer (a)) is REFUTED as specified: BX-15 is a reservation-cap decrement set, `Deposited` carries no sender/amount, EVM code cannot read events.

**The fix direction (not a fix).** S856-FLOAT (FLOAT_PROOF §4) restates the ledger as a net since-reset quantity `L_p`, observes the gap as a derived quantity `SHORT_obs = L_p − A_p − prefund` at validation, halts on **both** sides, gates withdrawals by the ledger, and rebaselines only as a gated funding event — **under the enforced 1:1 topology** (one paymaster + one deposit per policy). The one thing PROVEN in this area is the masking bound under the specified §7 treatment: gross ≤ ~0.0603 ether at R1, net ≤ H ≈ 0.04063 ether (U-7g). Full closure under shared deposits is REFUTED, not merely unproven.

## 2. RC-2 — The revert-boundary persistence fallacy (the O-E1 root cause)

**What it is.** The delivered B-DRAIN v2 records the drain inside `postOp` (stored `SHORT_p += charge`, halt flag set in `postOp`). But a reverted `postOp` rolls back every SSTORE in its frame. The mechanism's own trigger destroys the state it needs.

**Proof (executed).** F2 (`test_s856_f2_revert_boundary_halt_flag_rolls_back`, PASS): halt flag false + ledger unchanged after a reverting postOp (deposit charged); true + decreased after a succeeding one. The 8.5.5 OE1 prototype test 8 shows the same (halt-write rolls back, charge 223,823 gwei). The O-E1 probe (2/2 PASS): deposit charged 418,674 wei == actualGasCost exactly, zero `SpendSettled`.

**What survives a reverted postOp.** Only three things: the deposit debit (`min(actualGasCost, prefund)` — real money, recorded nowhere on-chain), the `PostOpRevertReason` event (monitor-only, not readable on-chain), and `UserOperationEvent(success=false)`. Hence the drain observation **must** be a derived quantity computed from live `balanceOf` at validation time; it **cannot** be a stored counter written by postOp. Any design that records the charge inside postOp is unimplementable — this is the S1-N2 refutation of the delivered B-DRAIN.

**Consequences.** D-3 as stated is REFUTED (omits the direct-deposit term; corrected T1: `X_rev ≤ H_halt + maxSpendPerTx + D_dep + E_mask`). The delivered formula additionally false-halts on a legitimate 0.05 ether owner withdrawal (F3 PROVEN: delivered-formula SHORT_obs +48,830,000,000,000,000 wei > H_halt; corrected formula unmoved). The §9b redesign (stateless validation-time gap check) survives precisely because it writes nothing in postOp — it engages in two independent prototypes, with a measured ~244× reduction in per-epoch exposure at R1 (10 ether → 0.041 ether).

## 3. RC-3 — An owner-gated trigger presented as attacker-reachable

**What it is.** The demonstrated trigger class (mid-flight stream cancel/pause → victim postOp reverts `StreamDebitFailed` → deposit charged, zero `SpendSettled`) is real and was demonstrated twice independently in real `handleOps`. But it is **owner-gated**: the stream owner is the deployer/admin EOA, which cannot submit UserOps, and `_isAllowedTarget` hard-denies paymaster, registry, EntryPoint and stream controller for every sponsored policy — so a sponsored op can never call `cancelStream`/`pauseStream`/`setSpender`/`createStream`.

**Proof (executed).** 8.5.5 hunted 10 further trigger classes to dead ends; `INNER_REVERT_LOW_PREFUND` proven unreachable (`pmPostOpGasLimit` ≥ 650k vs max postOp try 431k). FLOAT_PROOF §2 actor model: **max per-epoch unaccounted loss via A1 alone = 0 on current evidence.**

**Why it matters.** The honest closure is closer (b): restate the float rule so it does not depend on an unproven trigger, B-DRAIN v2 as defence-in-depth (owner decision D-1, ARCHITECTURE §10). Any document that represents the owner-gated demonstration as an attacker-reachable exploit is mislabelled, and this phase does not do so. The float rule protects sponsor funds against the trigger **whoever** pulls it — including the operator — and bounds the damage per reset epoch.

## 4. RC-4 — B-DRAIN v2 unimplementable as specified

**What it is.** Three independent defects in the delivered mechanism (re-audit S1-N2, S1-N3; confirmed by 8.5.5 and this phase):
- Stored `SHORT_p` is unwritable: postOp never runs in `postOpReverted` mode, so the counter the halt reads is never written.
- `resetCap()` cannot clear the halt: the check reads live `SHORT_obs`, not stored `SHORT_p`.
- D-3 omits the direct-deposit term the design itself acknowledges; the bound as stated is false.

**Verdict.** B-DRAIN v2 **as delivered: REFUTED**. B-DRAIN v2 **§9b redesign: CONDITIONAL PASS** as defence-in-depth (engages in two independent prototypes; per-epoch ceiling measured; coefficients conditional on D-10). The redesign is kept only because its protection is measurable (§6 of FLOAT_PROOF: trip at 241 bundles, 0.039542064 ether, inside the tight bound; post-trip freeze, deposit delta 0; recovery via re-baseline without masking the new epoch).

## 5. RC-5 — Enumeration by curation, not by derivation (the B2-9 root cause)

**What it is.** The CH-1–CH-11 inventory was assembled by selecting known functions, not by deriving channels from the code. A curated list cannot prove completeness — and it did not: the re-audit found 14 channels outside it (CH-12–CH-25), 8.5.5 found 8 more independently (N1–N6, N8, N15), and this phase found 11 more independently (CH-26–CH-36) plus 5 from the 8.5.5 cross-check (CH-37–CH-41). Total: **41 channels**. Three FAIL under Option B itself (N3 shared reserver, demonstrated; N5 global entitlement-token swap; N6 NFT global pause). N1/N2 close only by assumption under B — no per-policy deployment procedure exists.

**The structural reason.** The shipped topology is a set of singletons (one paymaster, one defender, one reserver, one NFT, one registry, one stream controller) shared across policies. Shared state **is** a cross-policy channel by construction. The most consequential new channel (CH-32, PROVEN by test): `recordSpend` takes an unconstrained `amount` — a compromised policy paymaster inflating the shared `_totalSpent` halts **every** policy via `checkGlobalCaps` (a global halt weapon, not just coupling).

**The vacuous channel.** CH-3 is DELETED, not merely refuted: `setTokenPolicy` is a no-op on-chain — `policyOf` has zero on-chain readers (T-N5b 4/4 PASS, 8.5.7; corroborated by S2's own execution this phase). A channel with no on-chain reader is not a channel; it was an artefact of reading the code as if every setter mattered. The inventory's scorecard after this rebuild: 8 correct as stated, 1 understated (CH-8: rejection + re-bundle, not one-bundle delay), 1 false as stated (CH-3), 2 conditional on unshipped mechanisms (CH-1(B), CH-7).

**The fix direction.** Theorem B-2′ is WITHDRAWN; B-2″ (restated, not proven) is the base, with A5 split into A5a–A5k + A7 per key-holder class and a pause-drain qualification on the custody claims (custody bounds withdrawals, not charges). Completeness remains NOT PROVEN: the inventory is a reproducible method plus manual review, and the honest statement is that no third-party independent re-enumeration has yet found nothing further (gate D in the sequencing).

## 6. RC-6 — Custody bounds withdrawals, not charges (the pause-drain)

**What it is.** GATE-HOT custody gates `withdrawFromEntryPoint` / `withdrawStake` / `withdrawNative` — value **out** through paymaster functions. But a reverted postOp's charge is value out through the EntryPoint itself: the deposit is debited and the EntryPoint's `_compensate` pays the beneficiary (the bundler). An owner who pauses a stream and self-bundles the victim op moves deposit value to themselves as bundler, bypassing custody entirely (§6.1 qualification, 8.5.5; OUT-8 in VALUE_OUT).

**Economics (measured, F9, real paymaster).** Victim charge 418,674 gwei (= the re-audit probe value exactly); beneficiary receipt 557,872 gwei; tx gas 550,349; operator-as-bundler net **−131,675 gas** before base+calldata. At equal gas prices the pause-drain is **loss-making griefing, not profitable theft** (~2.6:1 leverage: sponsor loss : operator loss ≈ 418,674 : 160,675). It turns profitable only if the victim op's effective fee exceeds the bundler's tx gas price by ~38% — a narrow, monitor-visible priority-fee condition. The drain is therefore bounded twice: by the §9b halt per epoch and by its own negative economics at equal prices. **Not closed:** an operator willing to pay the griefing cost can still drain one bundle's worth per epoch before the halt engages (R-23, Critical, OPEN).

## 7. RC-7 — Configuration schema derived from intent, not from structs

**What it is.** The 8.5.4 §2.1 "exact field-level schema" was written from the design's intent, not from the shipped Solidity. Against shipped code it is false in multiple rows (B-CONFIGURE v2: FAIL):
- `maxUsers` does not exist (zero hits in `contracts/` + `scripts/`); `U_p` and `H_p = (10U_p+1)·W′_p` are anchored to nothing.
- `maxSpendPerTx == 0` means **unlimited** (check 8 is `!= 0`-gated, `GasPassPaymaster.sol:1618-1619`); there is no funding-time `> 0` enforcement. Proven live: a 100-ether worst-case op validates against a zero-cap policy (S856-CFG-01). C-1 is REFUTED as stated; the qualified claim is PROVEN as new row C-1q.
- `feeCeiling` has no field (zero hits) yet `W′_p`/`H_p`/`C_p`/`T_p` all depend on it.
- Cap/threshold/window are **global** defender params on a single deployed defender (no `policyId` in the defender; deploy script `:273`).
- Shipped setters accept 0 with disabling semantics — a "non-zero shape check" would be a semantic change, not a bugfix.
- S3-N6 demonstrated live (closer 6): a FUNDED (10-ether) policy can be paused → `maxSpendPerTx` lowered to 0 → reactivated, and a 2-ether op (above the old 1-ether cap) then validates. Fix specified: non-zero floor + `D_p == 0` requirement (FG-7).

**The fix direction.** CONFIG_SCHEMA rebuilds the schema from shipped source: 22 policy fields + 4 defender globals + paymaster/registry/stream/NFT fields, each with source → semantics → validation → security impact → test; the 11-rule funding gate FG-1–FG-11 (specified, not built); `feeCeiling` → deployment-wide `FEE_CEILING` constant; `H_p` re-anchored via the `requiresReservation == true` funding mandate (FG-8). **No funding-time configuration enforcement exists at all** (`depositToEntryPoint` has no parameter checks — S856-CFG-07).

## 8. RC-8 — The topology the isolation depends on has no deployment procedure

**What it is.** Option B's isolation claims rest on a 1:1 topology (one paymaster + one deposit + one defender + one stream + one reservation per policy). No per-policy deployment procedure exists anywhere in the 8.5.4 package or the repo — the deploy script deploys singletons only (S856-ARCH-01, PROVEN). N1 (shared deposit) and N2 (shared breaker) are therefore CLOSED-BY-ASSUMPTION under B, not demonstrated. The procedure is now specified (ARCHITECTURE §5, 12 steps with read-back verifications); deployment test T-N1 is the un-run control — and 8.5.7 ranks it the first next step.

**Related.** The heartbeat mirror (S1-N4) is design-only: no heartbeat symbol exists in shipped contracts (grep zero hits, S856-ARCH-02). The design choice is to never create a mirror; the defender stores the heartbeat, the paymaster reads it via a view (existing `isCircuitBreakerTripped()` try/catch pattern).

## 9. RC-9 — The ledger was a narrative, not a ledger

**What it is.** The proof-obligation counts did not reproduce because there was no stated counting rule: dual-status rows counted under an unstated convention, grouped/range IDs (CH-12–CH-25, 14B–22B, N-U7-1…7) hiding per-item status, and headline counts that do not sum. The 8.5.4 claim was 30/34/7/4/3 over 81 claimed obligations (parts sum to 78); the re-audit recount was 38/36/9/3/3 over 89 rows; the 8.5.5 stated net was 39/36/9/7/8 (parts sum to 99, not 89) over a master table that actually contains **85 rows, not 89** (16+14+30+15+10, independently re-counted by script in 8.5.7) — and the 8.5.5 headline must not be quoted.

**What this phase did.** PROOF_LEDGER reconciles under a stated rule (§1: one row = one obligation, one unique ID, one status; leading-token counting; baseline and extended counted separately): baseline **29/33/15/8/4 (89 rows)**; extended **32/34/20/14/28 + 2 DISCHARGED (130 rows)**. Corrections applied in this revision (8.5.7): N-B29-1/N-B29-2 SPECIFIED → DISCHARGED (T-N10 6/6, T-N5b 4/4); B2-8 split (combined row REFUTED as stated; CH-7 preserved as Annex B row B2-8b); N-U7-1…7 expanded into seven rows so the counts reproduce row-for-row (a grouped-row defect this revision itself found and fixed while verifying: the extended total had rested on counting one displayed row as seven). Closer 9 is **PARTIALLY DONE**, not closed: the updated 87-row ledger (85 master + 2 addendum) is still 2 short of the claimed 89, shortfall unexplained.

## 10. RC-10 — The FRAME bound was an assumption, not a measurement

**What it is.** The design assumed `EP_OVERHEAD ≤ 5,000`. Measured FRAME is **6,545–6,644** (re-audit), and this phase reconciles it: FRAME is **constant 6,569 cold and warm** (F6, both identities close exactly); the ≤5,000 bound is REFUTED. The cold premium (~8,200 gas) lives in preOpGas/call/postOp, not in FRAME — F6 decomposes the 341,912-gas cold-vs-warm delta into preOpGas Δ 158,222, account execution cold access Δ 24,400, postOp ledger first-writes Δ 179,700, offset by penalty Δ −20,410. The loop-1-warming explanation is REFUTED (−3 gas; the 8,564-gas gap is the allowlist-size effect). Method A (whole-`handleOps` delta) overstates the real postOp by ~148k gas (frame) / ~159k (delta) — a comparison artefact, not a measurement of the binding path; the design's 612,104/624,104 are REFUTED as measurements and valid only as conservative upper bounds.

**What survives.** 19B reproduced 11/11 (values exact); penalty identity closes exactly (gap G = 0, all variants); OVH 696–1,101; binding postOp 431,206 (real handleOps try frame); **700k floor RETAINED** (passes every basis, headroom ≥30.6% even at the 486,006 worst case with the S1-N7 correction). **650k passes the frame basis but fails the delta basis — do NOT lower.** The 300k validation floor is CONDITIONAL PASS (B-LEDGER 10.34%, ~1,031 gas margin) and the lower-side check adds validation-path cost that 16B must measure. Two new measured facts change gas modelling: preOpGas is not a constant (63,422 nonce 0 vs 46,322 nonce 1, Δ exactly 17,100 — S856-NEW-1, PROVEN); a validation-aborted bundle does not consume its nonce (whole `handleOps` reverts — S856-NONCE, PROVEN).

## 11. RC-11 — Liveness FAILs by design

**What it is.** Under B-2″ clause (4): solvency PASS, liveness FAIL by design. The guardian pause is paymaster-wide (a cross-policy availability channel missing from CH-1–CH-11); the shared breaker halts every policy; the §9b halt aborts whole bundles including innocent ops (8.5.5 prototype test 10: 2 healthy ops abort at op index 1). The B-STALE clock contradiction (blocks vs seconds, S1-N1) means the staleness bound is wrong by the block-time factor if built as delivered — Pharos block time is undocumented. These are not implementation bugs; they are properties of the chosen architecture, and the honest statement is the weakened claim, not a stronger one.

## 12. RC-12 — Privilege concentration

**What it is.** A5 is a monolith conflating ≥8 distinct key-holders (timelock proposer/executor/canceller, guardian, registry admin, shared reserver, monitor, NFT minter, deployer) — a partially compromised operator has no class in the theorem (S3-N9). **No timelock exists anywhere in `contracts/`** (R-26); the deployer retains admin roles after wiring (CH-9); every discretionary withdrawal in shipped code takes an arbitrary `to` (custody is ABSENT, not merely ungated). The theorem split (A5a–A5k + A7, THEOREM_B2 §2) and the architecture's constructor-immutability + deployer-renounces-roles + timelock-instantiation (ARCHITECTURE §5, §9 change 21) are the remediation directions — all SPECIFIED, none built.

## 13. What the redesign changes (root cause → remediation)

| Root cause | Remediation (design only — implementation NOT authorised) | Location |
|---|---|---|
| RC-1 split accounting authority | S856-FLOAT: net ledger `L_p`, two-sided validation check, ledger `min` withdrawal gate, gated rebaseline, enforced 1:1 topology | FLOAT_PROOF §4; ARCHITECTURE §2, §9 changes 7, 9–10, 14–15 |
| RC-2 revert-boundary fallacy | §9b stateless validation-time gap check (derived `SHORT_obs`, nothing written in postOp); D-3 restated as T1 | FLOAT_PROOF §4–§5; ARCHITECTURE §9 change 15 |
| RC-3 owner-gated trigger | Closer (b) as an owner decision (D-1); no attacker-reachability claim | ARCHITECTURE §10 D-1 |
| RC-4 B-DRAIN unimplementable | Delivered B-DRAIN discarded; §9b kept as defence-in-depth (CONDITIONAL PASS) | FLOAT_PROOF §7 |
| RC-5 enumeration by curation | 41-channel inventory (CH-1–CH-41) from automated enumeration + manual review; B-2″ with split adversary classes | CHANNEL_INVENTORY; THEOREM_B2 |
| RC-6 custody vs charges | Pause-drain qualified (R-23 economics measured); mitigation is the §9b halt + stream-owner ≠ bundler key separation (neither exists as delivered) | FLOAT_PROOF §9; VALUE_OUT OUT-8 |
| RC-7 intent-derived schema | Solidity-derived schema (22 policy fields + 4 defender globals); FG-1–FG-11 funding gate; `FEE_CEILING` constant | CONFIG_SCHEMA |
| RC-8 no deployment procedure | 12-step per-policy deployment procedure with read-back verifications; T-N1 as the control | ARCHITECTURE §5 |
| RC-9 narrative ledger | Stated counting rule; B2-8 split; N-U7 expansion; DISCHARGED status; closer 9 PARTIALLY DONE | PROOF_LEDGER |
| RC-10 assumed FRAME bound | FRAME reconciled (constant 6,569); frame basis governs; 700k floor retained; 650k not recommended | GAS_FRAME |
| RC-11 liveness by design | Weakened claim (B-2″ clause 4); defender-stored heartbeat, no mirror; no fix claimed | THEOREM_B2; ARCHITECTURE §8 |
| RC-12 privilege concentration | Constructor-immutability; deployer renounces roles; timelock instantiated (minDelay ≥ 86400 s); custody (`to` removed, recipient derived) | ARCHITECTURE §5–§6, §9 changes 8, 10–12, 16–17, 21 |

## 14. What is NOT a root cause (correctly excluded)

- EntryPoint v0.7.0 semantics (no postOp retry; `PostOpReverted` is an error; deposit charged `min(actualGasCost, prefund)`; penalty 10% of unused execution gas) — the protocol behaves as specified; the design mis-modelled it.
- The penalty identity (gap G = 0 on all variants), the 19B measurements (11/11 reproduced), OVH (696–1,101), and the 700k floor — all verified true and retained.
- Option B topology itself (B-TOP proof sound); D-1 persistence; solvency itself (`F ≥ 0` — no attack breaks it).
- The 103 strictly-mutating setter count (reproduced exactly); the `addStake` premise (verified TRUE).
- T-N10/T-N5b: `withdrawStake` reentrancy NOT EXPLOITABLE by a non-owner attacker (6/6 PASS, 8.5.7); `setTokenPolicy` a no-op on-chain (4/4 PASS, 8.5.7). The missing `nonReentrant` remains a PROVEN deviation (hygiene item); CH-3 is DELETED as vacuous.

*End of root-cause analysis. No repo file modified except this deliverable; no transaction, key, or PHRS used; $0.*
