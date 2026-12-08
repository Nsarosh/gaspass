# Phase 8.5.14 — Regression Results (Closer 13)

**Coordinator:** Phase 8.5.14 coordinator (independent verification).
**Audited commit:** `6632520419d2a19d315f280a1e1d8bbe3c248a02` (`6632520`).
**Date:** 2026-12-08.
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document was modified
by the audit. All coordinator test runs in the disposable copy at `/tmp/cl14-coord/`
used the repo's own test files plus two coordinator/sergeant harness files preserved
outside the repo; nothing was added to the repo itself.
**Toolchain:** forge 1.10.1, solc 0.8.24, Node v24.22.1.

## 1. Full suite — coordinator re-run (repo)

| Command | Result |
|---|---|
| `forge test` (repo, `~/workspace/pharos-gaspass`) | **794 passed / 0 failed / 2 skipped (796 total), 52 suites, 162 s** |
| `npx vitest run` (`sdk/`) | **142 passed / 142, 11 files, 11.7 s** |

Both match the claimed counts exactly (794/0/2; 142/142).

## 2. Contract sizes — coordinator re-measured (repo, `forge build --sizes`)

| Contract | Size | EIP-170 margin |
|---|---|---|
| GasPassPaymaster | **24,557 B** | **19 B under 24,576** |
| GasPassPaymasterLib | 20,563 B | 4,013 B |
| GasPassRegistry | 19,976 B | 4,600 B |
| SelfDefendingController | 10,893 B | 13,683 B |
| SponsorshipReservation | 11,154 B | 13,422 B |
| GasStreamController | 5,694 B | 18,882 B |
| GasPassNFT | 7,716 B | — |
| TrustRegistry | 6,253 B | — (dormant) |

All eight match Sergeant 3's table exactly.

## 3. Sergeant 2 harnesses — coordinator re-run (disposable copy)

Harnesses preserved at `~/workspace/cl13-audit-harnesses/`, run unmodified in
`/tmp/cl14-coord/` against the audited commit. **10/10 pass, numbers exact.**

### 3.1 `Closer13Sergeant2EntryPointTest` (real etched EntryPoint v0.7) — 5/5

| Test | Result | Key numbers (coordinator-measured) |
|---|---|---|
| `test_cl13_ch10_sliverEndToEnd` | PASS | True charge **0.307068 ether**, recorded 0.306222, err 1,692 gas — exact match to S2 |
| `test_cl13_ch10_controlOriginalCapBlocks` | PASS | Same op blocked under the original 0.01-ether cap (`MaxSpendPerTxExceeded`) |
| `test_cl13_c1201_prefundCheckBlocksOverDepositOp` | PASS | D 0.0401899 ether, SHORT 0.0598101, `FailedOp(0, "AA31 paymaster deposit too low")`, D unchanged — exact match |
| `test_cl13_d3_telescopingVariant` | PASS | `SHORT == Σerr − D_dep` exactly in wei (7 gwei, 8 ops, D_dep 0.0007 ether) |
| `test_cl13_haltBoundaryJustBelowThenAbove` | PASS | SHORT 0.05582276 admits; 0.063491332 rejects with exact `UnaccountedShortfall` — exact match |

### 3.2 `Closer13Sergeant2Test` (MockEntryPoint) — 5/5

| Test | Result |
|---|---|
| `test_cl13_ch10_sliverUpdateWhileUnfunded` | PASS (bound + ACTIVE + funded zero-cap state reached; `checkFundingGate` returns `(false, "maxSpendPerTx-zero")` but nothing re-runs it; legacy `depositToEntryPoint` succeeds) |
| `test_cl13_ch43_proxyPointerPassesAllChecks` | PASS (EIP-1167 proxy passes setter + attestation) |
| `test_cl13_ch43_selfConsistentFakeSetBindsAttestsAndFunds` | PASS (full fake set binds, attests, funds; real registry never sees the policy) |
| `test_cl13_ch43_setterAcceptsWrongInterfacePointer` | PASS (setter accepts; fails closed downstream) |
| `test_cl13_t13_rebindPreservesLedgerNotAttribution` | PASS (`E_p`/SHORT/`fundedTotal` unchanged; `custodyRecipient()` moves to sponsor2) |

## 4. CH-49 — coordinator's own fresh test (disposable copy)

New test written by the coordinator (`tests/regression/Cl14CoordCH49.t.sol` in the
disposable copy only), inheriting the repo's own `Phase8513Sergeant1CH48Test`
fixture and its `GasBurningPostOpStream` wrapper (burn 20,000 gas per
`isStreamCancelled` call). S3's harness was lost to a `/tmp` wipe; this is an
independent reproduction, not a re-run.

| Arm | Validation M2 (gas) |
|---|---|
| A — honest, real stream pointer | **294,973** (exact match to S3 and to S1's fixture figure) |
| B — wrapper pointer, burn OFF | 304,340 (S3: 304,501; wrapper forwarding overhead, within 161 gas) |
| C — wrapper pointer, burn ON | **435,362** (S3: 373,762) |

Assertions passed: C > 300,000 (breach proven); A < 300,000 (control fits);
A + 20,000 = 314,973 > 300,000 (the unstipended site's nominal burn alone
exceeds honest headroom of 5,027 gas). Burn effect B→C: 131,022 gas (S3:
69,261 — difference explained: the repo wrapper burns on all three stream
selectors, S3's custom wrapper only on `isStreamCancelled`; validation also reads
`accruedQuota` through the stipended checkSpending path).

The full file ran **9/9 PASS** (8 inherited CH-48 tests + the new CH-49 test).

## 5. Sergeant 1 and Sergeant 3 results (as reported; harnesses lost to /tmp wipe)

`/tmp` was wiped twice during this closer, destroying S1's (`/tmp/s1-audit-8514/`)
and S3's (`/tmp/s3-sliver/`) disposable harnesses. Their results below are taken
from their reports, with the coordinator's corroboration status noted. See the
coordinator report §7 for the full evidence-limits table.

### 5.1 Sergeant 1 (CH-48 stipends + gas) — as reported

- Full suite 794/0/2 (52 suites); CH-48 suite 8/8; P84 13/13 — all reproduced
  exactly by the coordinator's own full-suite run (§1).
- Honest postOp 626,543; burning registry 647,172; burning defender **649,123**;
  burning reservation 544,607; burning stream 112,931 (reverts fail-closed).
- Window first-op (shipped stipends): postOp **671,115** (21,115 over the 650k
  floor); `recordSpend` need **212,077** vs 196,000 stipend; `recordStreamDailySpend`
  OOGs at 30,000; validation M2 **304,594–304,624** (breaches 300k by ~4,600).
  Fixed-stipend mutant (220k/50k): window first-op postOp **642,595** EP-metered
  (7,405 headroom); all records land.
- 700k-cap test still loses `recordSpend` (failure is stipend-bound, not
  floor-bound).
- Real-EntryPoint AA36: 297,329 fails (paymaster's own floor check), **300,000
  succeeds**, 300,710 succeeds — Method A REFUTED as a meter.
- Defender true needs bracketed (mutant ladder): recordSpend (56,000, 56,779];
  recordAttempt (43,000, 43,884]; recordFailure (31,000, 31,973] — shipped
  margins [3,027, 4,000).
- `spendFromStream` true need ≤ 43,000 (passes at v1 43,000 stipend); shipped
  48,000 → margin ≥ 5,000. Refund tension RESOLVED.
- EIP-170 fragility: one extra error + one-line check → **24,589 B** (+32, OVER by
  13 B, forge refuses the build); `optimizer_runs` 200→1000 → **26,909 B** (+2,352).
- Coordinator corroboration: window mechanism corroborated by S3's independent
  +24,584 delta (see §5.2); S1's exact window totals are arithmetically
  consistent with it (626,543 + 24,584 + ~20,000 ≈ 671,127 vs measured 671,115,
  within 12 gas). Defender-margin brackets are SERGEANT-ONLY (apparatus
  corroborated by S3 reproducing S1's CH-48 numbers within 27 gas).

### 5.2 Sergeant 3 (B2-9r + ledger + sizes) — as reported

- Full suite 794/0/2 (52 suites); SDK 142/142 — both reproduced exactly by the
  coordinator (§1). Sizes reproduced exactly (§2).
- CH-49 test: honest 294,973; wrapper burn-off 304,501; burn-on **373,762** —
  coordinator's independent reproduction gives 435,362 (stronger; see §4).
- CH-50 test: DRAFT zeroing on a pre-funded 10-ether unit; op costing 0.0117
  ether validates; control reverts `MaxSpendPerTxExceeded`.
- Window direct measurement: recordSpend 180,006 (no window) vs **204,590**
  (windowSeconds=3600), delta **+24,584** — independently corroborates S1's
  window mechanism (same delta by a different method).
- R-23 re-measurement: victim **398,734** / bundle 538,540 / net **−139,806 gwei**
  at equal fees (claimed 398,726 / 538,531 / −139,805; deltas immaterial).
- Ledger recount (S3's fresh script): 166 ids P58/C50/NP13/R17/S13/D15, no
  duplicates — coordinator's own fresh script reproduces this exactly
  (coordinator report §1.5).

## 6. Falsification tests (passing = proof of the vulnerability)

| Test | What it proves | Proven by |
|---|---|---|
| `test_cl13_ch10_sliverEndToEnd` | Funded zero-cap policy spends 0.307 ether in one op (30× the original cap) | S2 + coordinator re-run (exact) |
| `test_s3_CH10_sliver_draftZeroingOnPrefundedUnit` | Same end state on a pre-funded unit; funding state irrelevant | S3 (harness wiped; S2's proof covers the same hole) |
| `test_cl14_ch49_unstipendedBoundStreamIdBurnsValidation` | 20k burn per `isStreamCancelled` pushes validation to 435,362 | Coordinator (own test) + S3 (373,762) |
| `test_s1_window_firstOpVsSecondOp` | Window first-op postOp 671,115; two records lost; validation 304,594 | S1 (harness wiped; mechanism corroborated by S3's +24,584 delta) |
| `test_cl13_ch43_selfConsistentFakeSetBindsAttestsAndFunds` | Fake component set binds, attests, funds | S2 + coordinator re-run |
| `test_cl13_ch43_proxyPointerPassesAllChecks` | EIP-1167 proxy passes setter + attestation | S2 + coordinator re-run |

## 7. Tests NOT re-run by the coordinator (and why)

| Item | Reason | Treatment |
|---|---|---|
| S1 mutant-ladder suites (defender margins, spendFromStream, window W1/W2, capped 650k/700k) | Harness in wiped `/tmp/s1-audit-8514/` | SERGEANT-ONLY; apparatus corroborated (S3 reproduced S1's CH-48 numbers within 27 gas); window mechanism corroborated by S3's independent delta |
| S3 sliver suite (21 tests: CH-49, CH-50, window, exact-650k) | Harness in wiped `/tmp/s3-sliver/` | CH-49 re-proven by coordinator's own test; CH-50 covered by S2's re-run proof of the same hole; window mechanism corroborated; exact-650k covered by S1's CH-48 suite (reproduced in the full run) |
| S3 ledger recount script | Deliberately not reused (independence) | Coordinator wrote a fresh script; same result |

## 8. No regressions introduced by the audit

The audit modified no contract, test, SDK, script, or document. The full suite
(794/0/2) and SDK (142/142) counts are identical before and after the audit;
the only repo changes are the seven new deliverable files in the repo root
(untracked until the coordinator's commit).

*End of regression results.*
