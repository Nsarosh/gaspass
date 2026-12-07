# Phase 8.5.8 — Proof Ledger Update

**Base:** Phase 8.5.6 reconciled ledger — baseline **29 / 33 / 15 / 8 / 4 = 89 rows**; extended **32 / 34 / 20 / 14 / 28 + 2 DISCHARGED = 130 rows**. Closer 9 remains PARTIALLY DONE (the 8.5.5 master table is 85 rows, not 89; the 87-row updated ledger is 2 short of 89, shortfall unexplained — **never quote the 39/36/9/7/8 headline**).

**Method:** reclassification ONLY on test evidence. A fix is PROVEN only if its test asserts the invariant and passes in the real EntryPoint path (or, where stated, in the specified harness). A design proposal is NOT proof. A test specification is NOT a test result. A passing unit test is NOT an integration proof. This update records DELTAS against the 8.5.6 ledger; a full 130-row recount is a re-audit task (closer 12).

**Statuses:** PROVEN · CONDITIONAL PASS · NOT PROVEN · REFUTED · SPECIFIED · DISCHARGED · OPEN · DELETED.

## 1. Reclassifications on test evidence (8.5.8)

| ID | Item | Old (8.5.6) | New (8.5.8) | Evidence |
|---|---|---|---|---|
| O-E1 | Real-`handleOps` `postOp`-revert trigger for B-DRAIN v2 | NOT PROVEN | **CONDITIONAL PASS** | §9b stateless validation-time gap check implemented (`_checkFundingLedger`, prefund-aware) and PROVEN to engage in real `handleOps` (Phase858Sergeant1 10/10: drift ≤ 11,000 gas, cross-bundle halt at 0.0638 ether > H_halt + recovery, same-bundle prefund abort at op 3). The A1-reachable trigger itself is still NOT PROVEN — the demonstrated trigger class (mid-flight stream cancel) remains owner-gated (A5). Closer (b) adopted: float rule restated + B-DRAIN v2 as defence-in-depth. Full PROVEN requires an A1-reachable trigger or a re-audit accepting closer (b) as the property. |
| U-7 | Complete B-FUND closure | NOT PROVEN | **CONDITIONAL PASS** | §7 treatment implemented (two-sided check, ledger-based min gate, 1:1, structural custody, rebaseline semantics) and tested: U7FundingLedger 21/21 + U7RealEntryPoint 5/5 (direct `depositTo`, 25×0.0004 dust-splitting, reconcile blocking, masking bound, all funding/withdrawal transitions, shared-deposit double-count, GATE-HOT inflation by exactly X). Full closure NOT PROVEN: CH-32 defender path, R-23, F-S1-1, change 8 remain (see §2). |
| B2-9 | Channel enumeration completeness | REFUTED | **NOT PROVEN** | Inventory extended to CH-1–CH-41 (Channels 16/16 PASS); N1/N2 demonstrated (T-N1 9/9); N3/N5/N6 closed where implementable (see below). Completeness NOT PROVEN: manual enumeration; dynamic-call paths, ERC-1155 callbacks, off-chain actors, EntryPoint trust, future wiring unresolved (8.5.6 §6). B-2″ stays SPECIFIED. |
| B-CONFIGURE | Configuration schema vs shipped Solidity | FAIL | **CONDITIONAL PASS** | Validation rebuilt from shipped Solidity + funding gate; Phase858ConfigGate 34/34 PASS (derivation WORST/W′/H/C_p/T_p measured; FG-7 generalised; FG-6 floor). Conditions: D-6 FEE_CEILING sizing pending (value unset, 1 gwei in tests); gate not auto-wired into `setPolicyAllowed`; legacy `depositToEntryPoint` ungated until a unit is configured. |
| D-3 (T1) | Corrected bound `X_rev ≤ H_halt + maxSpendPerTx + D_dep + E_mask` | SPECIFIED (8.5.6 Thm T1) | **CONDITIONAL PASS** | Implemented in code (prefund-aware two-sided check + exact-charge reconstruction) and exercised by S1 10/10 + S2 26/26. The mathematical re-derivation from the new E_p definition is a re-audit task (closer 12). D-4's 0.00403-ether margin must NOT be used. |
| N1 | Shared deposit | CLOSED-BY-ASSUMPTION | **DEMONSTRATED** | T-N1 9/9 PASS — two full Option B units; per-policy deposits isolated under B-1:1 + registry enforcement. FAIL under the shipped singleton (unchanged). |
| N2 | Shared breaker | CLOSED-BY-ASSUMPTION | **DEMONSTRATED** | T-N1 9/9 PASS (same evidence as N1). FAIL under the shipped singleton (unchanged). |
| N3 | Shared reserver | FAIL | **CLOSED per-unit / FAIL shared** | Closed structurally per-unit (T-N1); FAIL under a shared reservation (CH-17 test). Same-key reserver across units is an operator choice code cannot prevent. |
| N5 | Global entitlement-token swap | FAIL | **CLOSED per-policy / OPEN legacy** | Per-policy `entitlementToken` pointer (nonzero = only token read; change is loosening, PAUSED first). Legacy (`address(0)`) policies remain exposed to the global swap. |
| N6 | NFT global pause | FAIL | **CLOSED by deletion** | Global `pause()`/`unpause()` + `Pausable` DELETED; per-token `pauseToken`/`unpauseToken`. Pause ≠ revocation demonstrated. All-halt now needs N calls (by design). |
| N10 | `withdrawStake` reentrancy | REFUTED (exploitability, 8.5.7) | **CLOSED** | `nonReentrant` + structural custody; TN10 rebuilt 6/6 PASS against the REAL canonical EntryPoint v0.7.0 (propagate/catch/looped re-entry all withdraw exactly 1 ether once; cross-function `withdrawFromEntryPoint(0)` from inside `withdrawStake` now reverts `ReentrancyGuardReentrantCall`). Guard-missing half PROVEN (unchanged — the fix IS the guard). |
| T-N10 | `withdrawStake` reentrancy test | PASS 6/6 (8.5.7) | **PASS 6/6 (rebuilt, real EntryPoint)** | Phase858TN10 6/6 PASS. |
| T-N5b | `setTokenPolicy` no-op test | PASS 4/4 (8.5.7) | **PASS 4/4 (rebuilt)** | Phase858TN5b 4/4 PASS (rebind step removed — function deleted). |
| CH-3 | `policyOf` / `setTokenPolicy` channel | REFUTED as stated → DELETED (8.5.7) | **CLOSED by deletion** | `setTokenPolicy` + `tokenPolicy` + `policyOf` + `TokenPolicySet` deleted from `GasPassNFT.sol` (8.5.6 change 19). |
| CH-32 | Unbounded `recordSpend` → global halt | PROVEN by test, OPEN | **PROVEN by test, OPEN (unchanged)** | M-A rewire NOT implemented (defender constructor change). Top open item for closer 12. |
| B-DRAIN v2 (delivered) | Stored-`SHORT_p` halt design | REFUTED | **REFUTED (unchanged)** | Unimplementable as specified (stored `SHORT_p` unwritable; `resetCap()` cannot clear; D-3 as stated REFUTED). Replaced by the §9b redesign. |
| B-DRAIN §9b | Stateless validation-time gap check | CONDITIONAL PASS (8.5.6) | **CONDITIONAL PASS (implemented + tested)** | Implemented as `_checkFundingLedger()`; S1 10/10 + S2 26/26 in real `handleOps`. ~244× reduction in per-epoch exposure at R1 (8.5.6). Full PROVEN needs closer 12. |
| F-U7-3 | 1:1 binding "bound once, forever" | SPECIFIED | **DEMONSTRATED** | `paymasterPolicy` record NEVER cleared (not on revoke, not on re-point); `PolicyRebound` unreachable via registry ops. Verified in code + T-N1. |
| Change 1 | Binding never cleared | SPECIFIED | **IMPLEMENTED** | Registry `revokePolicy`/`updatePolicy` no longer clear the binding (S2). |
| Change 6 | `getPolicyOfPaymaster` | SPECIFIED | **IMPLEMENTED** | View added (S2). |
| Change 9 | `DepositRecorded` | SPECIFIED | **IMPLEMENTED** | Emitted in `depositToEntryPoint` + `fundPolicy` (S2). |
| Changes 10/11/12 | No-`to` withdrawals | SPECIFIED | **IMPLEMENTED** | Recipient is `custodyRecipient()` by construction; `withdrawStake` gained `nonReentrant` (S2). |
| Change 13 | Allowlist freeze split | SPECIFIED | **IMPLEMENTED** | `false → true` frozen while bound AND funded; `true → false` always allowed; initial binding never frozen (S2). |
| Change 14 | Rebaseline as funding event | SPECIFIED | **IMPLEMENTED** | Re-runs funding gate + two-sided check before re-anchoring (S2). See also F-S1-1 (§2). |
| Change 15 | `SpendRecordFailed` | SPECIFIED | **IMPLEMENTED (already satisfied)** | PostOp `recordSpend` try/catch already emits `SpendRecordFailed` (S2). |
| Change 2 (FG-7) | Cap-removal guard | SPECIFIED | **IMPLEMENTED** | Generalised to ALL spending/count caps; applies even when PAUSED (S3). |
| Change 7 | Funding gate | SPECIFIED | **IMPLEMENTED** | Conditional gate in `depositToEntryPoint` + `fundPolicy()` + `checkFundingGate()` (S1/S3). |
| Change 19 | NFT `setTokenPolicy` delete + per-token pause | SPECIFIED | **IMPLEMENTED** | `setTokenPolicy` deleted; `pauseToken`/`unpauseToken` added (S3). |
| Change 21 | Deploy script | SPECIFIED | **IMPLEMENTED** | `scripts/DeployPerPolicyUnit.s.sol` (S3) — new script instead of rewriting `DeployGasPass.s.sol` (divergence, §3). |
| Change 5 (N8) | Monitor visibility | SPECIFIED | **IMPLEMENTED** | Satisfied as `SpendRecordFailed` (postOp catch emits it; swallow remains by design) (S3). |
| Change 18 | (already satisfied) | SPECIFIED | **IMPLEMENTED (verified satisfied, no code change)** | (S3). |

## 2. New items (8.5.8)

| ID | Item | Status | Evidence |
|---|---|---|---|
| F-S1-1 | Out-of-band gaps UNRECOVERABLE — permanent brick + donation griefing | **PROVEN by test, OPEN** | S1 test 8 (sticky halt on +5 ether direct deposit; `rebaselineDeposit()` REVERTS `UnaccountedSurplus`) + test 9 (in-band +0.0005 ether adopted — boundary is exactly δ). ANY permissionless direct deposit above δ (0.001 ether) permanently bricks the paymaster for that policy. Decision (a) intended fail-closed vs (b) owner override required; re-audit must adjudicate. |
| F-858-1 | Paymaster exceeds EIP-170 contract-size limit — deployment blocker | **PROVEN by measurement + test, OPEN** | `forge build --sizes`: runtime 33,693 B vs limit 24,576 B (over by 9,117 B); at HEAD `63899ca`: 24,151 B (margin +425). SDK anvil suite fails `CreateContractSizeLimit` (7/11 files). Introduced by 8.5.8 (+1,380 lines, +9,542 B). Atlantic enforcement UNVERIFIED. |
| H_halt deviation | `FUNDING_HALT_BOUND = 0.06` ether (code) vs 0.03941 ether (8.5.4 R1 design) | **FLAGGED, needs adjudication** | 0.06 is load-bearing for S2's design (0.0591 ether interleave bound fits just under it). Not reclassified. |
| Validation floor | 300k floor headroom | **CONDITIONAL PASS** | Worst-case valid path 295,431 vs 300k — 1.5% headroom (4,569 gas) on the fixed tree (S2, Method A). One validation-path addition away from breaking. |
| PostOp floor | 650k floor headroom | **CONDITIONAL PASS** | Worst-case opReverted (binding) 626,208 vs 650k — 3.7% headroom (23,792 gas) on the fixed tree (S2). 700k floor retained. |

## 3. NOT reclassified (still open / not proven)

- **O-E1 full property** — CONDITIONAL PASS only (§1); A1-reachable trigger NOT PROVEN.
- **U-7 full closure** — CONDITIONAL PASS only (§1); CH-32 defender path, R-23, F-S1-1, change 8 remain.
- **B2-9 completeness** — NOT PROVEN (§1); B-2″ stays SPECIFIED (clause (1) still NOT PROVEN under B / FAIL under S except N1/N2 demonstrated; clause (3) reentrancy now also guarded by `nonReentrant` post-fix).
- **FRAME ≤ 5,000** — REFUTED (unchanged; constant 6,569 per 8.5.6, not re-measured standalone in this phase).
- **R-23 (pause-drain)** — Critical OPEN (unchanged; custody bounds withdrawals, not charges).
- **CH-1 / CH-20 / CH-32** — OPEN (M-A rewire pending).
- **CH-26/27/28/29/30/33/34/36** — OPEN (pointer re-points, sponsor powers, stream spender authorisation, registry auto-spender; CH-27 preserved BY DESIGN in the two-leg settle gate).
- **Change 8 (pointer setters deleted)** — NOT IMPLEMENTED, documented deviation (S2 + S3 agree: `setReservation` deletion unimplementable as specified — circular dependency; freeze alternative breaks the same tests). N7 re-pointing open to the owner.
- **Changes 3, 4, 16, 17, 18, 20, 22** — not implemented in this phase (change 4: `setEntitlementToken` kept as legacy fallback; change 16: defender `setRegistry` deletion + M-A rewire; change 17: stream `setRegistry` deletion; change 20: TrustRegistry exclusion; change 22: SDK no change). Change 18 verified already satisfied.
- **D-3–D-6** — PENDING (defaults adopted; see FIX_REPORT §6). D-3 equivalence shown (S2 draft §1.2); re-derivation of D-1/GATE-HOT/D-13 is a re-audit task.
- **N1/N2 under the shipped singleton** — FAIL (unchanged; closed only under B-1:1 + enforcement).
- **N3 under a shared reservation** — FAIL (unchanged). **N5 legacy policies** — OPEN (exposed to the global swap).

## 4. Ledger counts (delta summary)

8.5.6 extended ledger: 32 PROVEN / 34 CONDITIONAL / 20 NOT PROVEN / 14 REFUTED / 28 SPECIFIED + 2 DISCHARGED = 130 rows. This update moves, on evidence: O-E1 NOT PROVEN → CONDITIONAL PASS; U-7 NOT PROVEN → CONDITIONAL PASS; B2-9 REFUTED → NOT PROVEN; B-CONFIGURE (FAIL) → CONDITIONAL PASS; D-3 (T1) SPECIFIED → CONDITIONAL PASS; N1/N2 CLOSED-BY-ASSUMPTION → DEMONSTRATED (counted under PROVEN for those two items); N3/N5/N6 FAIL → CLOSED (per-unit / per-policy / by-deletion, with the stated exceptions); N10 REFUTED → CLOSED; CH-3 DELETED → CLOSED by deletion; F-U7-3 + changes 1/2/5/6/7/9/10/11/12/13/14/15/18/19/21 SPECIFIED → IMPLEMENTED (counted as PROVEN for the implemented mechanism, CONDITIONAL where a condition is stated); F-S1-1 + F-858-1 added as PROVEN-by-test OPEN items; H_halt deviation + validation/postOp floor headroom added as CONDITIONAL items. **A full recount of the 130 rows was NOT performed in this phase** — the counts above are deltas only; the re-audit (closer 12) must recount and reconcile.
