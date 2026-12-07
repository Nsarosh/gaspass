# Channel Inventory Update (Phase 8.5.7)

- **Repo:** `~/workspace/pharos-gaspass/`, base HEAD `7275456` (Phase 8.5.5, verdict DESIGN FAIL).
- **Mode:** read-only inspection + local tests only. No implementation, no deployment, no Mainnet, no PHRS. Budget $0.
- **Scope:** this document records ONLY the inventory changes produced by the two 8.5.7 test runs (T-N10, T-N5b). It does not re-enumerate the inventory (8.5.6 owns the CH-1–CH-41 rebuild) and does not close any other channel.

## 1. T-N10 — N10 / F-B29-10: `withdrawStake` reentrancy

**Evidence:** `T_N10_EVIDENCE.md` — 6/6 PASS against the real canonical EntryPoint v0.7.0 (live runtime bytecode etched, codehash pinned); harness `/tmp/857-tn10/tests/attacks/TN10WithdrawStakeReentrancy.t.sol`.

| Item | Before (8.5.5) | After (8.5.7) |
|---|---|---|
| N10 exploitability | NOT PROVEN | **NOT EXPLOITABLE — drain REFUTED by execution.** A non-owner receiver cannot extract more than the entitled stake: canonical `StakeManager.withdrawStake` zeroes the stake before the transfer (checks–effects–interactions, `:112–127`), and the paymaster's `onlyOwner` blocks every re-enterable path for a non-owner receiver. Single round, 5 looped rounds, partially-unlocked stake, second paymaster — all exact. |
| N10 guard deviation | PROVEN (missing) | **PROVEN (missing), UNCHANGED.** `GasPassPaymaster.withdrawStake` (`:1013–1016`, `external onlyOwner`) still has no `nonReentrant`, unlike guarded siblings `:974` and `:1020`. Variant (f) proves the gap is observable when the owner is itself a reentrant contract (reentrant `withdrawFromEntryPoint` / `withdrawNative` succeed mid-flight) — but the actor is the owner moving its own funds, which it can already do directly. No privilege gain. Hygiene item: add `nonReentrant` for V-1/V-3 consistency (implementation NOT authorized here; recorded, not done). |
| F-B29-10 | NOT PROVEN (exploitability) | **Exploitability REFUTED; guard deviation PROVEN.** Split the finding: the vulnerability half is closed by execution; the deviation half stays open as hygiene. |
| R-17 | Medium, OPEN ("exploitability NOT PROVEN") | **Exploitability settled: NOT EXPLOITABLE.** Residual: guard inconsistency (Medium, hygiene). |
| B-2″ clause (3) reentrancy half | NOT PROVEN | **PASS for the `withdrawStake` reentrancy deviation** (money + reentrancy on this path). The broader stake-liveness question (unlock-delay stranding) is NOT covered by T-N10 and is unchanged. |
| Obligation N-B29-1 (T-N10 run) | SPECIFIED | **DISCHARGED (T-N10 run, 6/6 PASS).** |

**Side-effects demonstrated (do not over-read the PASS):**
- Variant (e): a malicious `to` whose `receive()` propagates a revert bricks *that one* withdrawal call (whole tx reverts via EP `require(success)`). No funds lost; stake stays put with `withdrawTime` set; retry to a benign address delivers the full stake. Liveness dent, single-call, recoverable.
- Variant (f): owner-contract receiver — reentrant `withdrawStake` fails even as owner; the guard slot is genuinely unset mid-flight. No third-party loss.

## 2. T-N5b — CH-3 / F-B29-05: `setTokenPolicy` no-op

**Evidence:** `T_N5B_EVIDENCE.md` — 4/4 PASS against shipped code; harness `/tmp/857-tn5b/tests/regression/TN5b.t.sol`. Invariant asserted by bit-equality of full validation outputs, with a sensitivity control proving the assertions are non-vacuous.

| Item | Before (8.5.5) | After (8.5.7) |
|---|---|---|
| CH-3 (NFT re-binding) | REFUTED as stated (grep proof) | **DELETE — vacuous, PROVEN by execution.** `setTokenPolicy` (`GasPassNFT.sol:106`) writes `tokenPolicy` (`:51`), whose only on-chain reader is the `policyOf` getter itself (`:173–175`). The entitlement decision (`GasPassRegistry._entitlementStatus`, `:705–740`) reads `balanceOf` (`:720`) + `tokenExpiry` (`:731`) only. Full paymaster validation outcome bit-identical across rebinds to a different live policy, back, to zero, and to a garbage id, for two tokenIds/policies. |
| F-B29-05 | REFUTED (as stated) | **PROVEN-vacuous-by-execution.** |
| Obligation N-B29-2 (T-N5b run) | SPECIFIED | **DISCHARGED (T-N5b run, 4/4 PASS).** |
| T-70 (transition table), T-B2-7 (test matrix) | Conditional on P-FREEZE-B freeze | **MOOT for CH-3.** The freeze is not required to close CH-3 — there is nothing to freeze, because the guarded transition has no on-chain effect. (The freeze question for N5, the real re-binding mechanism, is untouched and remains FAIL.) |
| B-2″ clause (1) | Carried a CH-3 exception | **No longer needs a CH-3 exception.** Clause (1) stays NOT PROVEN on N3/N5/N6. |

**What CH-3's deletion does NOT do:** it does not touch N5 (global `entitlementToken` pointer, `GasPassRegistry.setEntitlementToken` `:811`) — the real entitlement re-binding vector, still FAIL. It does not move O-E1, U-7, or any gas row.

## 3. What does NOT change

- **B2-9 stays REFUTED** as a completeness claim. CH-12–CH-25 remain unclosed/unacknowledged; the ≈40 missing 8.5.3-B transitions are still missing; no independent third-party re-enumeration has run.
- **N3 (shared reserver), N5 (global entitlement-token swap), N6 (NFT global pause) stay FAIL** under both topologies.
- **N1/N2 stay CLOSED-BY-ASSUMPTION (B) / FAIL (S)** — no per-policy deployment procedure exists; T-N1 has not run.
- **O-E1 NOT PROVEN, U-7 NOT PROVEN** — neither test touches them.
- **Theorem B-2″ stays SPECIFIED** (restated, not proven) — see `PROOF_LEDGER_UPDATE.md` gate (D).

## 4. New channels discovered

**NONE.** T-N10 attempted six re-entry paths (paymaster `withdrawStake`/`unlockStake`/`withdrawFromEntryPoint`/`withdrawNative`, direct EntryPoint `withdrawStake`, second paymaster) and found no path beyond them. T-N5b's exhaustive reader grep found no hidden `policyOf` reader. No new channel ID is created in this phase.

## 5. Coordination note: parallel 8.5.6 team's convergent claims (verified by coordinator grep)

The parallel 8.5.6 team ran its **own** T-N10 variant (3 tests, canonical EntryPoint etched and codehash-pinned; `PHASE_8_5_6_VALUE_OUT.md` OUT-2, `PHASE_8_5_6_THEOREM_B2.md` S856-T5, `PHASE_8_5_6_CHANNEL_INVENTORY.md` CH-41) and asserts its **own** T-N5b outcome (`PHASE_8_5_6_CHANNEL_INVENTORY.md:57,104,371`, `PHASE_8_5_6_THEOREM_B2.md:91,146`). Both converge in direction with the 8.5.7 evidence (NOT EXPLOITABLE / no-op). Two independent executions agreeing strengthens the results. The authoritative 8.5.7 evidence remains the runs recorded in `T_N10_EVIDENCE.md` (6/6, six variants) and `T_N5B_EVIDENCE.md` (4/4, with sensitivity control).

Two inconsistencies **inside 8.5.6's own drafts** were verified by the coordinator and are flagged for the 8.5.6 coordinator to reconcile (not adopted here):

1. **Ledger vs inventory contradiction:** `PHASE_8_5_6_PROOF_LEDGER.md:312–313` still lists N-B29-1 and N-B29-2 as SPECIFIED "not yet run", while its CHANNEL_INVENTORY / THEOREM / VALUE_OUT documents claim T-N10/T-N5b ran "this phase". The ledger was not updated to match the team's own test claims.
2. **Combined-row dual status (S3-N7 class):** `PHASE_8_5_6_PROOF_LEDGER.md:230` carries the combined row B2-8 (CH-3 / CH-7) as CONDITIONAL PASS while its own note states "CH-3 itself REFUTED as stated (Annex A)". A combined row mixing two different verdicts for two different channels is the dual-status defect the re-audit flagged (S3-N7). With T-N5b now PROVEN, the CH-3 half should be DELETE / PROVEN-vacuous and the row split — the CH-7 half (`setRegistry` auto-authorise) keeps its own conditional status.

No 8.5.6 claim was adopted into the 8.5.7 ledger rows; the 8.5.7 verdicts rest solely on the 8.5.7 runs recorded in this phase's evidence files.
