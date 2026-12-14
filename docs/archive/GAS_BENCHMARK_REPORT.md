# Gas Benchmark Report — GasPass Phase 8.5.77 (Nemotron Audit, Phase 2)

> **8.5.81 status update (2026-12-11):** this deliverable records
> the audit-time state and is preserved as history. Since the audit:
> MED-1 was **resolved by owner decision** (B-1:1 bound accepted,
> ~14:12 Dhaka) and the QuotaEngine fully-configured deadlock was
> **resolved as advisory-only** documented limitation (~14:16);
> QE-1/QE-5/QE-14/QE-16/SA-5 and the 24 UI fixes are applied and
> committed locally; app battery 235/235, WCAG 2.2 AA PASS;
> `proofEvidence` size corrected to 23,520 B; ship gates
> re-evaluated 5 PASS / 3 PARTIAL / 0 OPEN; detector Python tests
> re-run in 8.5.81 (377 detector + 38 monitor, all passing;
> adversarial suite 80/85 with 5 expected-fail findings remaining).
> R-23 remains OPEN and disclosed. Current status:
> `SUBMISSION_README.md` / `SUBMISSION_READINESS.md`. Any
> MED-1/QuotaEngine improvement evaluated in 8.5.81 is pending
> coordinator final integration and is not claimed here.


**Date:** 2026-12-11 (Asia/Dhaka) · **Worktree:** `~/workspace/8577-nemotron-audit/worktree`
**Branch:** `phase-8577-nemotron-audit` · **Base commit:** `314d7b4`
**Method:** `gasleft()` deltas inside `tests/quota-proof/QuotaProofGas.t.sol`
(13/13 pass, `-vv` run, log `s3/logs/forge_qp_gas_vv.log`); GasProfiles
fit-declared-limit tests from the full-suite log
(`s3/logs/forge_full_suite_rerun.log`); live actuals from the 8.5.76
deposit deltas, re-verified against live chain state. Forge 1.10.1, solc
0.8.24, optimizer on (200 runs).

## 1. Per-operation costs — REPRODUCED EXACTLY vs 8.5.78

| Operation | This phase | 8.5.78 baseline | Verdict |
|---|---|---|---|
| Full op (reserve + validate + postOp) | **1,118,202** | 1,118,202 | ✓ EXACT |
| `reserve` (first write) | 354,810 | 354,810 | ✓ EXACT |
| `reserve` (second write, warm aggregates) | 294,986 | 294,986 | ✓ EXACT |
| `validatePaymasterUserOp` (with reservation) | 226,877 | 226,877 | ✓ EXACT |
| `validatePaymasterUserOp` (full-op path) | 226,866 | 226,866 | ✓ EXACT |
| `validatePaymasterUserOp` (no reservation) | 230,588 | 230,588 | ✓ EXACT |
| `postOp` (with reservation) | 536,559 | 536,559 | ✓ EXACT |
| `postOp` (full-op path) | 536,526 | 536,526 | ✓ EXACT |
| `postOp` (no reservation) | 459,369 | 459,369 | ✓ EXACT |
| `markValidated` | 30,949 | 30,949 | ✓ EXACT |
| `settle` (direct, paymaster caller) | 112,613 | 112,613 | ✓ EXACT |
| `release` | 76,050 | 76,050 | ✓ EXACT |
| `releaseAll` (10 holds) | 419,036 | 419,036 | ✓ EXACT |
| `releaseExpired` | 76,007 | 76,007 | ✓ EXACT |
| `getRemainingQuota` (view) | 16,496 | 16,496 | ✓ EXACT |
| `getRemainingBudget` (view) | 11,959 | 11,959 | ✓ EXACT |
| `getRemainingDailySpend` (view) | 11,938 | 11,938 | ✓ EXACT |
| `reservedFor` (view) | 11,938 | 11,938 | ✓ EXACT |
| `reservedForExcluding` (view) | 35,777 | 35,777 | ✓ EXACT |

(The 226,877 vs 226,866 and 536,559 vs 536,526 pairs are two measured call
paths of the same operations, both recorded in 8.5.78; neither is an error.)

## 2. GasProfiles (whole-test gas, includes setUp — not op deltas)

All PASS (fit-declared-limit assertions hold):

| Test | Gas |
|---|---|
| `test_gas_validate_baseOnly_fitsDeclaredLimit` | 236,608 |
| `test_gas_validate_withStream_fitsDeclaredLimit` | 593,912 |
| `test_gas_validate_worstPath_fitsDeclaredLimit` | 6,873,386 |
| `test_gas_postOp_baseOnly_fitsDeclaredLimit` | 651,272 |
| `test_gas_postOp_withStream_fitsDeclaredLimit` | 1,013,198 |
| `test_gas_postOp_worstPath_fitsDeclaredLimit` | 7,222,400 |
| `test_gas_postOp_opReverted_fitsDeclaredLimit` | 677,793 |
| `test_gas_harnessProfileValidatesAndSettles` | 719,826 |

## 3. Live UserOp actuals (Atlantic, re-verified from deposit deltas)

| Op | actualGasCost (UserOperationEvent) | EP deposit delta | Verdict |
|---|---|---|---|
| op2 (unit) | **677,057 gwei** | 2 ether → 1,999,322,943,000,000,000 wei (−677,057 gwei) | ✓ EXACT |
| op3 (singleton) | **644,597 gwei** | 5 ether → 4,999,355,403,000,000,000 wei (−644,597 gwei) | ✓ EXACT |

I1 realised-side identity holds for both ops (see TEST_EVIDENCE.md §3 and
the 8.5.76 dossier). Live wallet A: 0.024613113963075105 PHRS, nonce 46 —
unchanged since live proof.

## 4. QuotaEngine gas (S1's measurements, post-fix re-measured)

| Call | Gas |
|---|---|
| `engine.check(...)` fully configured | **107,767** (was 107,855 pre-fix; does NOT fit the 60k defender consult stipend) |
| `engine.consume(...)` fully configured, first-write | **244,067** (was 243,164 pre-fix; does NOT fit the 150k registry forward stipend) |
| `engine.consume(...)` fully configured, steady-state | **124,367** (was 123,464 pre-fix) |
| `engine.consume(...)` realistic (sponsor budget only), first-write | **88,832** (was 88,010 pre-fix) |
| `engine.consume(...)` full, steady (probe) | 64,514 |
| `defender.recordSpend` engine wired, first-write / steady | 376,729 / 269,629 (S1 re-measured post-fix; was 288,612 / 147,312) |

**QE-1 fix gas impact (S1, post-fix):** `consume()` +903 gas first-write
fully-configured, +822 realistic; `check()` −88 gas. The quota-proof gas
suite passes 13/13 on the fixed engine with `gasleft()` deltas identical to
the 8.5.78 baseline (reserve first-write still 354,810; release still
76,050) — the fix's marginal gas is absorbed in the measured first-write
cost. **New risk:** the realistic `check()` margin is only 766 gas
(59,234/60,000) — future gas growth could push realistic configurations
over the stipend.

## 5. Contract sizes

Measured from `s3/out/` artifacts (`deployedBytecode` lengths), solc 0.8.24.
All under the 24,576 B EIP-170 limit.

| Contract | This phase | 8.5.78 | Delta | Margin |
|---|---|---|---|---|
| GasPassPaymaster | 23,520 | 23,520 | 0 | 1,056 |
| GasPassPaymasterLib | 22,545 | 22,545 | 0 | 2,031 |
| GasPassRegistry | 18,461 | 18,461 | 0 | 6,115 |
| SelfDefendingController | 11,363 | 11,363 | 0 | 13,213 |
| SponsorshipReservation | 10,876 | 10,876 | 0 | 13,700 |
| GasStreamController | 5,947 | 5,947 | 0 | 18,629 |
| GasPassNFT | 7,716 | 7,716 | 0 | 16,860 |
| TrustRegistry | 6,253 | — | — | 18,323 |
| **QuotaEngine** | **23,499** | 22,872 | **+627 (QE-1 fix)** | 1,077 |
| **ScopedAuthorization** | **7,834** | 7,716 | **+118 (SA-5 fix)** | 16,742 |

**Correction (new in this phase):** the live paymaster is 23,520 B, not
24,562 B. The 24,562 B figure in every phase record since 8.5.54 is NOT
reproduced by the live chain (`eth_getCode` on both paymasters: 23,520 B;
local artifact: 23,520 B; deployed bytecode verified against the local build
modulo immutables, library linking, and metadata). The EIP-170 margin is
**1,056 B, not 14 B**. The "size is a cliff test" framing is retired; the
paymaster has ~1 kB of headroom. The 24,562 B figure must be corrected in
the records, the UI copy, and `proofEvidence.test.ts` (which currently
asserts it and passes).

## 6. Top remaining limitation — fully-configured QuotaEngine deadlock

First-write `consume` 244,067 > 150k forward stipend; `check()` 107,767 >
60k stipend (S1 re-measured post-fix; conclusion unchanged). A
fully-configured engine is never fed and never passes validation
(fail-closed). Pinned by test (`test_QP03_fullyConfiguredFeedDeadlock`).
Fix needs the owner gas-budget decision (postOp above 650k, or a stipend
redesign). Raising the defender stipend was measured to break CH-48
(postOp 730,821 > 650,000), so it was deliberately not forced.

## 7. Honest caveats

- Forge `gasleft()` deltas and whole-test-function gas are not the same
  quantity; §1 and §2 are labelled accordingly and must not be compared
  directly.
- Live gas actuals are two samples only (op2/op3); both were empty-batch
  no-ops under empty allowlists. A real target call would cost more.
- The 8.5.66 baseline profiles (e.g. validate+postOp with reservation
  1,068,983) are whole-test-function figures and are not comparable to the
  `gasleft()` deltas in §1.
