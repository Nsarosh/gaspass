# Phase 8.5.6 — Final Report: Root-Cause Remediation & Security Architecture Closure

**Phase:** 8.5.6 Root-Cause Remediation & Security Architecture Closure.
**Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, Pharos Atlantic Testnet ONLY, Chain ID 688689.
**Priority:** P0 — Security-Critical.
**Mode:** Design remediation, reproducible testing. **Implementation Authorization: NOT GRANTED.** Deployment / live transactions: STRICTLY PROHIBITED. Mainnet: PROHIBITED. Budget: $0 — no PHRS, no paid services/APIs. No private keys, seed phrases, or wallet secrets. Repo has no remote — local commits only, never push.
**Base:** `f776954` (Phase 8.5.7, DESIGN FAIL), which bases on `7275456` (Phase 8.5.5, DESIGN FAIL), which bases on `e6c549d` (Phase 8.5.4 independent re-audit, DESIGN FAIL).

## 0. Executive verdict

# DESIGN FAIL — IMPLEMENTATION PROHIBITED

The objective was not to make the report look secure. The objective was to make the system secure under the actual deployed execution model — and it is not. O-E1 is NOT PROVEN, U-7 is NOT PROVEN, B2-9 is REFUTED. No required P0 property is proven and reproducible in shipped code; several are refuted. **Do not begin production implementation or deployment.** Return the revised design, evidence and exact proposed code changes for review first — that is what this phase delivers.

**The one-sentence result.** The design reasons about money, state, and isolation as if the paymaster could see and control them, while the actual architecture gives it neither the visibility nor the authority: the EntryPoint owns the money and the revert boundary, the paymaster keeps a ledger it cannot observe, a halt it cannot persist, an enumeration it did not derive from the code, and a configuration schema it did not derive from the structs — and the topology the isolation claims depend on has no deployment procedure.

## 1. What 8.5.6 did

Coordinator + exactly 3 sergeants, each with a separate part (they cannot spawn further subagents):
- **Sergeant 1** — O-E1 float/solvency + B-DRAIN v2 defence-in-depth + FRAME/gas remeasurement. Deliverables: `PHASE_8_5_6_FLOAT_PROOF.md`, `PHASE_8_5_6_GAS_FRAME.md`.
- **Sergeant 2** — B2-9 channel inventory + Theorem B-2′ replacement + B-FUND/value-out accounting. Deliverables: `PHASE_8_5_6_CHANNEL_INVENTORY.md`, `PHASE_8_5_6_THEOREM_B2.md`, `PHASE_8_5_6_BFUND_PROOF.md`, `PHASE_8_5_6_VALUE_OUT.md`.
- **Sergeant 3** — B-CONFIGURE rebuild from Solidity + proof-obligation ledger reconciliation + architecture simplification. Deliverables: `PHASE_8_5_6_CONFIG_SCHEMA.md`, `PHASE_8_5_6_PROOF_LEDGER.md`, `PHASE_8_5_6_ARCHITECTURE.md`.
- **Coordinator** — baseline establishment, 8.5.5 incorporation, 8.5.7 corrections to the ledger, synthesis. Deliverables: `PHASE_8_5_6_ROOT_CAUSE.md`, `PHASE_8_5_6_TEST_RESULTS.md`, `PHASE_8_5_6_RESIDUAL_RISKS.md`, `PHASE_8_5_6_FINAL_REPORT.md` (this file).

**Inputs (verified, not assumed):** the 8.5.4 design (`425d262`), the 8.5.4 independent re-audit (`e6c549d`, 36 contradictions), Phase 8.5.5 (`7275456`, 7 files), Phase 8.5.7 (`f776954`, 6 files in `phase-8.5.7/`), the durable backups `~/workspace/854-reaudit-backup/` (verified byte-for-byte identical to the original `/tmp` harness, sha256 `074b0a18…`) and `~/workspace/855-backup/` (52M, 1,750 files). All measurements are against **pinned contracts** (byte-identical to the 425d262/e6c549d state); the live working tree's `contracts/` were modified mid-phase by another agent (Phase 8.5.8, currently non-compiling at `GasPassPaymaster.sol:1331`) and no 8.5.6 measurement depends on that working tree. A VM restart wiped `/tmp` mid-phase (R-38, demonstrated live); S2/S3 test logs were lost to it — see TEST_RESULTS §0.2.

## 2. Verdicts

| # | Item | Verdict |
|---|---|---|
| 1 | O-E1 (real-`handleOps` `postOp`-revert trigger) | **NOT PROVEN** — trigger class demonstrated twice independently in real `handleOps`, but owner-gated, unreachable by A1 in default deployment; 10 further classes hunted to dead ends; `INNER_REVERT_LOW_PREFUND` proven unreachable |
| 2 | U-7 (B-FUND full closure) | **NOT PROVEN** — full closure within the current architecture REFUTED (shared deposit double-counts, direct deposit inflates allowance 1:1, dust-splitting, rebaseline laundering); only the masking bound is PROVEN (gross ≤ ~0.0603 ether at R1, net ≤ H) under a SPECIFIED, unbuilt treatment |
| 3 | B2-9 (channel enumeration completeness) | **REFUTED** — 41 channels (CH-1–CH-41); 16 new beyond CH-12–CH-25; N3/N5/N6 FAIL under Option B itself; N1/N2 closed only by assumption (no deployment procedure) |
| 4 | B-DRAIN v2 as delivered | **REFUTED** — unimplementable as specified (stored `SHORT_p` unwritable, `resetCap()` cannot clear, D-3 omits the direct-deposit term) |
| 5 | B-DRAIN v2 §9b redesign (defence-in-depth) | **CONDITIONAL PASS** — engages in two independent prototypes; per-epoch ceiling measured (~244× reduction at R1); coefficients conditional |
| 6 | Float rule S856-FLOAT as a design | **CONDITIONAL PASS** — proof complete modulo preconditions P-FLOAT-1…7, all unshipped |
| 7 | Float rule as a system property of shipped code | **NOT PROVEN** — no implementation exists; 0 of 5 U-7 §7 conditions met in code |
| 8 | Theorem B-2′ | **WITHDRAWN** (by 8.5.5); replaced by B-2″ (restated, not proven): (1) NOT PROVEN, (2) NO CLAIM, (3) PASS for money / PASS for the `withdrawStake` reentrancy deviation / NOT PROVEN for remaining reentrancy, (4) solvency PASS / liveness FAIL by design, (5) NO CLAIM vs protocol faults / PASS for keying |
| 9 | B-CONFIGURE schema | **Rebuilt from shipped Solidity (SPECIFIED)** — the 8.5.4 §2.1 schema was FAIL (false in multiple rows); the rebuild is a verified specification, not an implementation |
| 10 | FRAME / gas floors | **FRAME reconciled** (constant 6,569 cold and warm; ≤5,000 bound REFUTED); **700k floor RETAINED** on every basis; 650k passes frame / fails delta — do not lower; 300k validation floor CONDITIONAL PASS |
| 11 | Proof-obligation ledger | **Reconciled; closer 9 PARTIALLY DONE** — baseline 29/33/15/8/4 (89 rows); extended 32/34/20/14/28 + 2 DISCHARGED (130 rows); the 8.5.5 master table is 85 rows not 89; the 87-row updated ledger is 2 short of 89, shortfall unexplained |
| 12 | Architecture | **CHOSEN: B-1:1 enforced + the 8.5.5 U-7 §7 treatment**, fallback B-PM, singleton REJECTED for per-policy isolation claims — as a design (SPECIFIED), not as a built system |
| 13 | **Programme verdict** | **DESIGN FAIL — IMPLEMENTATION PROHIBITED** |

## 3. Key evidence (the numbers that matter)

- **Float:** corrected D-3 (Theorem T1): `X_rev ≤ H_halt + maxSpendPerTx + D_dep + E_mask`. PROVEN masking bound with the two-sided check: gross ≤ 0.0603 ether, net ≤ H ≈ 0.04063 ether at R1. **D-4's 0.00403-ether margin must not be used** — ~15× smaller than the proven gross bound. Trip measured at 241 poisoned bundles, 39,542,064 wei, inside the tight bound; post-trip freeze (deposit delta 0); recovery via re-baseline without masking the new epoch.
- **Revert boundary (PROVEN by test F2):** a reverted postOp rolls back every SSTORE in its frame (halt flag false, ledger unchanged); only the deposit debit, the `PostOpRevertReason` event, and `UserOperationEvent(success=false)` survive. The drain observation must therefore be a derived quantity from live `balanceOf` at validation — never a stored counter written by postOp.
- **Prefund cancellation (S856-PREFUND, PROVEN):** the EntryPoint debits the current op's prefund *before* `validatePaymasterUserOp`, so the check sees the true gap. Tight bound is `H_halt + one per-op charge`, not `H_halt + one prefund`.
- **Pause-drain economics (F9, real paymaster):** victim charge 418,674 gwei; beneficiary receipt 557,872 gwei; tx gas 550,349; operator net −131,675 gas — loss-making griefing at equal prices (~2.6:1 leverage, ~38% fee-spread break-even). Custody bounds withdrawals, not charges (R-23, Critical, OPEN).
- **Channels:** 41 enumerated (CH-1–CH-41). CH-32 PROVEN by test (`recordSpend` unconstrained `amount` → shared `_totalSpent` inflation halts every policy). CH-3 DELETED as vacuous (T-N5b 4/4 PASS, 8.5.7). N10 exploitability REFUTED (T-N10 6/6 PASS, 8.5.7); the missing `nonReentrant` remains a PROVEN deviation.
- **Config (PROVEN live):** a 100-ether op validates against a zero-cap policy (`maxSpendPerTx == 0` = unlimited); a FUNDED (10-ether) policy can be paused → cap lowered to 0 → reactivated, and a 2-ether op then validates (S3-N6). No funding-time configuration enforcement exists at all.
- **Gas (MEASURED):** 19B reproduced 11/11 (values exact); FRAME 6,545–6,644, constant 6,569 cold = warm; penalty identity closes exactly (gap G = 0); OVH 696–1,101; binding postOp 431,206; Method A overstates ~148k (frame) / ~159k (delta); preOpGas 63,422 (nonce 0) vs 46,322 (nonce 1), Δ exactly 17,100; `evaluateAndTrip` W=86400 = 3,485,829 gas.
- **Ledger:** baseline 29/33/15/8/4 (89 rows); extended 32/34/20/14/28 + 2 DISCHARGED (130 rows); N-B29-1/N-B29-2 DISCHARGED (T-N10 6/6, T-N5b 4/4); B2-8 split (combined row REFUTED as stated; CH-7 preserved as Annex B row B2-8b); N-U7-1…7 expanded into seven rows so the counts reproduce row-for-row. The 8.5.5 headline (39/36/9/7/8) sums to 99 ≠ 89 and is not quoted as a valid count.
- **Tests executed this phase:** 785 executions, 0 failures (S1 58, S2 36, S3 691 — see TEST_RESULTS §6 for the honest reading of that total, including what is new vs re-run vs baseline regression). Adopted: 8.5.5 regression 38 executions, 0 failures; 8.5.7 T-N10 6/6 + T-N5b 4/4.

## 4. Deliverables (13 files, repo root)

| # | File | Lines | Content |
|---|---|---|---|
| 1 | `PHASE_8_5_6_ROOT_CAUSE.md` | ~470 | Root-cause analysis (RC-1–RC-12 + remediation mapping + what is NOT a root cause) |
| 2 | `PHASE_8_5_6_ARCHITECTURE.md` | 489 | Updated architecture: B-1:1 enforced + §7 treatment; deployment procedure; 22 exact proposed code changes; 6 owner decisions; residual-risk input |
| 3 | `PHASE_8_5_6_CHANNEL_INVENTORY.md` | 537 | Complete CH inventory (CH-1–CH-41) + newly discovered channels + cross-checks |
| 4 | `PHASE_8_5_6_THEOREM_B2.md` | 320 | Replacement Theorem B-2″ (from 8.5.5's B-2″, with split adversary classes A5a–A5k + A7) |
| 5 | `PHASE_8_5_6_FLOAT_PROOF.md` | 357 | Float solvency proof (S856-FLOAT, corrected D-3/T1, B-DRAIN v2 defence-in-depth, F9 economics) |
| 6 | `PHASE_8_5_6_BFUND_PROOF.md` | 341 | B-FUND accounting proof (funding/value-out paths, inequalities, §6 remediation design) |
| 7 | `PHASE_8_5_6_CONFIG_SCHEMA.md` | 481 | Solidity-derived configuration schema (22 policy fields + 4 defender globals + FG-1–FG-11 funding gate) |
| 8 | `PHASE_8_5_6_VALUE_OUT.md` | 258 | Full value-out path inventory (OUT-1–OUT-12, incl. OUT-8 pause-drain) |
| 9 | `PHASE_8_5_6_GAS_FRAME.md` | 224 | FRAME and gas measurement report (19B 11/11, FRAME reconciled, 700k floor retained) |
| 10 | `PHASE_8_5_6_PROOF_LEDGER.md` | 445 | Reconciled proof-obligation ledger (baseline 29/33/15/8/4; extended 32/34/20/14/28 + 2 DISCHARGED) |
| 11 | `PHASE_8_5_6_TEST_RESULTS.md` | ~330 | Reproducible test results (785 executions this phase + adopted 8.5.5/8.5.7 runs + specified-not-run list) |
| 12 | `PHASE_8_5_6_RESIDUAL_RISKS.md` | ~230 | Residual-risk register (R-01–R-40 carried, none CLOSED; R-41–R-50 + S856-ARCH-03–06 new) |
| 13 | `PHASE_8_5_6_FINAL_REPORT.md` | (this file) | Executive verdict, files, commit hashes, authorization recommendation |

## 5. Exact proposed code changes (design only — implementation NOT authorised)

The 22 exact proposed changes (file, function, exact new behaviour) are specified in `PHASE_8_5_6_ARCHITECTURE.md` §9. Summary by area — **none is implemented by this phase; the coordinator owns the implementation decision; the re-audit owns the verification:**

1. **Registry (`GasPassRegistry.sol`):** `createPolicy` — revert `PaymasterAlreadyBound` if the paymaster is already bound (new mapping, set on creation, never cleared); per-policy `entitlementToken` field (replacing the registry-global pointer). `updatePolicy` — FG-7 rule (lowering `maxSpendPerTx` to 0 requires `D_p == 0`). `setEntitlementToken` — DELETED. `recordSpend` — add a `SpendFailed` event emission path for the `postOp` catch branch (N8). New views `getPolicySpent(bytes32)`, `getPolicyOfPaymaster(address)`.
2. **Paymaster (`GasPassPaymaster.sol`):** NEW funding-gate function `checkFundingGate(bytes32 policyId, uint256 amount)` enforcing FG-1–FG-11 before any `entryPoint.depositTo`. Pointer setters (`setRegistry`, `setDefender`, `setStreamController`, `setReservation`) — DELETED (constructor-immutable). `depositToEntryPoint` — calls the funding gate; updates `N_p`; emits `DepositRecorded`. `withdrawFromEntryPoint(uint256 amount)` — NO `to` parameter (recipient `sponsor(policyId)` derived live); `min(allow_ledger, allow_live)` gate; timelock-only. `withdrawStake()` — add `nonReentrant`; NO `to` parameter; timelock-only. `withdrawNative(uint256 amount)` — NO `to`; amount `≤ B_p`. `setPolicyAllowed` — freeze direction split by policy (`false → true` frozen while funded; `true → false` always permitted). NEW `rebaselineDeposit()` as a funding event (re-runs the funding gate; cannot silently absorb surplus above `δ`). `validatePaymasterUserOp` — add the two-sided check (`−δ ≤ SHORT_obs ≤ H_halt`); remains `view`.
3. **Defender (`SelfDefendingController.sol`):** `setRegistry` — DELETED. `checkGlobalCaps` — re-pointed at per-policy totals via the M-A rewire (reads `registry.getPolicySpent(policyId)`; defender stores its `policyId` at deploy time). 0-means-disabled semantics KEPT.
4. **Stream (`GasStreamController.sol`):** `setRegistry` — DELETED. Registry REMOVED from the auto-authorised spender set (CH-7); spenders are the unit's paymaster only.
5. **Reservation (`SponsorshipReservation.sol`):** per-policy scoping becomes structural (one reservation contract per policy). `releaseAll` added to the C-8 decrement set.
6. **NFT (`GasPassNFT.sol`):** `setTokenPolicy` + `tokenPolicy` mapping — DELETED (CH-3 vacuous). `pause()`/`unpause()` replaced by `pauseToken(tokenId)` / `unpauseToken(tokenId)` (N6).
7. **TrustRegistry:** EXCLUDED from deployment. No code change.
8. **Deploy script (`scripts/DeployGasPass.s.sol`):** rewritten to the §5 procedure — shared registry + NFT + timelock once, then one unit (defender + stream + reservation + paymaster) per policy; deployer RENOUNCES its roles after wiring; timelock INSTANTIATED (does not exist today) with `minDelay` ≥ 86400 s, proposer = deployer multisig, executor = `address(0)`, canceller = proposer.
9. **SDK (`sdk/`):** NO CHANGE (new functions are additive; the SDK cannot bypass the on-chain funding gate).

**Deliberately NOT changed:** the defender's 0-means-disabled setter semantics (the funding gate enforces non-zero, not the setters); the `validate()` checks; `isLoosening()`; the EntryPoint interface (canonical v0.7.0); the registry's stored-epoch counters.

## 6. Owner decisions (exact wording in ARCHITECTURE §10 — these are OWNER decisions, not technical TODOs)

No implementation step in §9 may begin before D-1 and D-2 are recorded, because they determine whether the design is implementable at all:
- **D-1 — O-E1, closer (b):** accept that no attacker-reachable trigger has been demonstrated; B-DRAIN v2 as defence-in-depth; float rule restated.
- **D-2 — U-7, bounded mitigation:** accept the §7 treatment bounds masking error to ~0.0603 ether gross at R1, net ≤ H; full closure impossible under per-policy accounting over a shared deposit (hence B-1:1).
- **D-3 — O-F2:** adopt the single `E_p` definition (`E_p := D0_p + N_p − X_p`, expected deposit only).
- **D-4 — B-PM fallback:** judge per-policy deployment operationally feasible or not.
- **D-5 — Timelock `minDelay` and key roles.**
- **D-6 — `FEE_CEILING` sizing constant.**

## 7. Sequencing — what happens next (8.5.7 recommendation, adopted)

1. **Per-policy deployment procedure + T-N1 (N-B29-7) first** — write the procedure against the actual shipped struct, execute T-N1 locally against two full Option B units so N1/N2 move from CLOSED-BY-ASSUMPTION to demonstrated.
2. **Owner decision on closer (b)** (D-1).
3. **§9b completion** (the B-DRAIN redesign as a buildable specification).
4. **§7 build-spec after 8.5.6 lands** (the U-7 treatment as a buildable specification + falsification tests F-U7-1–F-U7-7).
5. **Independent re-enumeration (gate D)** — a third party, not the author of the revision, finding no further channel.
6. **Closer 12: fresh independent re-audit** of the revised design.
7. **Only then any implementation decision.**

## 8. What 8.5.6 did NOT do

- No production contract, SDK, script, test, or deployment file was modified. No deployment, no broadcast, no wallet, no key, no PHRS, no Mainnet. $0 spent.
- No implementation is authorised by this phase. The 22 proposed code changes (§5) are design only.
- This phase did not touch Phase 8.5.8's files (its parallel implementation work and its non-compiling working-tree edits are out of scope; all 8.5.6 measurements are against pinned contracts).
- This phase did not re-run the 8.5.5 or 8.5.7 harnesses from scratch except where stated (S1 re-ran the OE1 prototype 13/13 and the U7 harness 10/10 against pinned contracts); their evidence is adopted from their committed reports.
- The S2/S3 test logs were lost to the mid-phase `/tmp` wipe (TEST_RESULTS §0.2); their results rest on their deliverables' records.

## 9. Exact files and commit hashes

- **Base commit:** `f776954` (Phase 8.5.7, 6 files in `phase-8.5.7/`, verdict DESIGN FAIL). `contracts/` unchanged by 8.5.7.
- **Prior commits in the chain:** `7275456` (Phase 8.5.5, 7 files, DESIGN FAIL); `e6c549d` (Phase 8.5.4 independent re-audit, 1,341 lines, DESIGN FAIL); `425d262` (Phase 8.5.4 design, 10 files, DESIGN FAIL); `d7129ac` (Phase 8.5.3-B re-audit, FAIL); `6580af5` (Phase 8.5.3 design, provisional CONDITIONAL PASS).
- **This phase's commit:** one local commit containing exactly the 13 deliverables in §4, no push (repo has no remote). The hash is recorded in the coordinator's report to the parent agent and in `git log`.
- **Evidence bases:** `~/workspace/854-reaudit-backup/` (byte-for-byte identical to the original `/tmp/s854-reaudit/` harness, sha256 `074b0a18…` for the O-E1 probe); `~/workspace/855-backup/` (52M, 1,750 files); `~/workspace/856-s1-work/` (S1's test file + trace script, durable after the `/tmp` wipe).
- **Still needed from the user (unchanged):** official competition link/source; testnet-only deployer wallet; PHRS funding (~0.0165 PHRS); alternate Atlantic RPC key (Debug API); git remote URL. Boundary: tell the user + screenshot before any submission.

## 10. Final verdict rules applied

- **PASS** requires every required P0 property proven and reproducible. Not met: O-E1 NOT PROVEN, U-7 NOT PROVEN, B2-9 REFUTED.
- **CONDITIONAL PASS** requires remaining conditions explicitly bounded and not invalidating required security guarantees. Not met: the unproven items ARE the required security guarantees (float solvency, B-FUND closure, cross-policy isolation); the conditions (P-FLOAT-1…7, the §7 treatment, the deployment procedure, T-N1) are unshipped and unmeasured.
- **FAIL** applies when any required P0 property is unproven, refuted, or dependent on an unenforceable assumption. **Met on all three counts.**

# Final verdict: DESIGN FAIL — IMPLEMENTATION PROHIBITED.

*End of final report. No repo file modified except this deliverable; no transaction, key, or PHRS used; $0.*
