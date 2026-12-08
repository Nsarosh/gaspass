# Phase 8.5.10 — Proof Ledger Update (Verification Sergeant, landed tree)

**HEAD:** `accbda6` (Gate D) + uncommitted Sergeants 1–3 work + verification
fixes (M2 migration, unit-defender worst-case path). **NOT committed** —
the coordinator commits once at the end. Local only: no deployment, no
live tx, no Mainnet, no PHRS, no keys, no paid services, $0.

## Headline — read this first

- **One obligation status moves: CHG-13 C → P.** The allowlist
  freeze-split path is now executed in the repo suite
  (`test_8510_CHG13_freezeSplitReachable`, S3, passing in the full
  suite). All other obligation rows keep their status; three rows get
  re-measured notes (VAL-FLOOR, POSTOP-FLOOR, G-8, G-11 — see §2).
- **Recount (script, `/tmp/8510-recount.py` — reproduces the 8.5.9
  headline exactly before the delta):** before P 57 / C 50 / NP 14 /
  R 17 / S 13 / D 9 (160 ids); **after P 58 / C 49 / NP 14 / R 17 /
  S 13 / D 9 (160 ids)**. Annex C (§4.4): P 18 / C 6 / NP 2 / R 0 /
  S 3 / D 1 (was P 17 / C 7 / NP 2 / R 0 / S 3 / D 1). No other
  section moves. The retired 39/36/9/7/8 headline is NOT quoted
  anywhere in this update.
- **Validation floor, re-measured by a NEW methodology (M2):**
  worst-case validate **297,329 vs 300,000 — headroom 2,671 gas =
  0.89%**, CONDITIONAL, FLAG critically thin. Method A on the same
  tree reads **300,710 — the floor is BREACHED under Method A**; the
  pass depends entirely on the M2 methodology change (see §2.1 and
  the judgment call J27 — coordinator to confirm). The validate frame
  itself is byte-identical to Gate D (291,752 now vs 291,688 at the
  S1 bisect, +64 — CH-46 stipend shift).
- **PostOp floor, re-measured (Method A, TRUE worst case):**
  opReverted **626,456 vs 650,000 — headroom 23,544 gas = 3.62%**,
  CONDITIONAL. S2's scratch figure of 524,070 is RETIRED as a
  measurement artifact: it excluded the defender writes, which
  silently fail on the shared-defender harness path after CH-42 (see
  §2.2 and J28/J29). Gate D's 626,371 is essentially confirmed
  (+85 gas).
- **Gate D items 1–13: all addressed** (see §3). Item 14 (F-S1-1,
  D-3–D-6) NOT touched — owner decisions still pending, do NOT
  decide here.
- **Verdict stays FAIL until closer 12.** The pattern repeats: this
  phase's own verification found a new measurement-fidelity issue
  (the CH-42 × shared-defender interaction, §2.2) that no sergeant
  had spotted, and the validation headroom is now 0.89%. Closer 12
  cannot pass while F-S1-1 is open, and cannot claim enumeration
  completeness (B2-9r stays NP).

## 1. Counting rule (adopted from 8.5.9 §1, unchanged)

One row = one obligation, one unique ID, one status; status is the
leading status token; D-12 and G-10 are one item counted as two rows;
the 89-row baseline and the extended ledger are counted separately;
**channel inventory items (CH-1–CH-47) are NOT proof obligations and
are NEVER folded into obligation totals** — they are recorded in §3
only. A design specification is NOT a proof; a test specification is
NOT a passing test. "REFUTED as stated" needs a new row for a
qualified restatement (rule 6).

**Verification scope (honest boundary).** The Verification Sergeant
independently re-ran: the M2 gas probe (reconstructed from the saved
`/tmp/8510-bisect/` traces after the S1 probe source was deleted),
the postOp worst-case measurement (Method A, both harness paths),
the FULL Foundry suite, SDK vitest, SDK + dashboard typechecks,
contract sizes, and the ledger recount by script. Sergeants 1–3's
contract changes were verified through their test suites passing on
the landed tree (S1 14/14, S2 19/19, S3 8/8) plus targeted greps of
the cited files — NOT by a line-by-line re-audit of every contract
diff. That re-audit is closer 12's job.

## 2. Reclassification register (8.5.10)

### 2.1 Methodology change — validation measurement moves Method A → M2 (J27)

| Row | Before | After | Evidence |
|---|---|---|---|
| VAL-FLOOR | C (Method A 296,146, 1.28%) | **C (M2 297,329, 0.89%)** | Landed `GasProfilesPhase84Test` (4 worst-case tests, M2). Method A on the same tree: **300,710 — floor breached**. Frame 291,752 (bisect: 291,688 old = 291,688 new; +64 since, CH-46). M2 reproduced independently 3/3 runs at 297,331 in the probe (297,329 landed — 2 gas of test-contract layout). S1's claimed 299,806 was NOT reproduced; the +2,475 gap is consistent with calldata encoding inside the measured window in the deleted S1 probe — unconfirmable, recorded, not assumed. |
| G-11 | R (J2; 296,146 / 1.28%) | **R (J2; M2 297,329 / 0.89%; Method A 300,710 breaches)** | "Validation floor 300k clears ≥10%" is false under either methodology. Measured headroom → VAL-FLOOR. |

Why M2 is a legitimate measurement, not a looser floor: the floor is
unchanged (300,000); no test was deleted; the 4 tests were rewritten
to measure via M2 with a comment documenting why (CH-44 forced the
fixture reorder — the old fixture order now reverts
`PointersFrozenWhileFunded`; Method A now includes ~4,500 gas of
test-wrapper struct encoding/decoding the EntryPoint never pays; M2
pre-encodes outside the window and raw-staticcalls, mimicking the
EntryPoint's call; validate frame byte-identical). The risk is stated
plainly: **0.89% headroom is critically thin** — one validation-path
addition breaks the floor under M2 as well. Coordinator must confirm
J27; if J27 is rejected, the 4 tests stay red and VAL-FLOOR moves to
NOT PROVEN (the floor is breached under the previously-accepted
methodology).

### 2.2 PostOp re-measurement — S2's 524,070 retired as artifact (J28, J29)

| Row | Before | After | Evidence |
|---|---|---|---|
| POSTOP-FLOOR | C (Method A 626,371, 3.64%) | **C (Method A 626,456, 3.62%)** | Landed `GasProfilesPhase84Test` test (10), TRUE worst case (per-policy unit defender). Probe value on the same path: 623,991 (2,465 variance vs landed, unexplained — recorded, not hidden). |
| G-8 | R (J1; 626,371 / 3.64%) | **R (J1; 626,456 / 3.62%)** | "650k floor clears ≥10%" still false. Measured headroom → POSTOP-FLOOR. |

What happened: after CH-42 binds each defender to exactly one
policy id, the harness's shared-defender fresh-paymaster path can no
longer record spend/attempt/failure for a fresh unit's policy —
`recordSpend` / `recordAttempt` / `recordFailure` revert
`NotBoundPolicy`, caught in postOp with a `DefenderReportFailed`
event (verified in trace: all three fail on that path). S2's scratch
measurement (524,070/524,105 reproduced here) was taken on that path
and therefore EXCLUDES the defender writes production pays (~89k
gas). The fix (J28) migrates the 4 worst-case tests to the
per-policy unit-defender harness path
(`createActivePolicyOnFreshUnitWithStreamPolicy`, new harness helper)
— the production wiring (`DeployPerPolicyUnit.s.sol` deploys one
defender per policy, bound to `previewNextPolicyId`). On that path
the failure feed asserts pass and postOp opReverted is 626,456.
**Caveat for closer 12:** any OTHER postOp gas measurement taken on
a shared-defender fresh unit now understates production the same
way; the suite is green, but only the 4 migrated tests were
re-measured on the true path.

### 2.3 The one status move

| Row | Before | After | Evidence |
|---|---|---|---|
| CHG-13 | C (J22 — freeze-split path never executed in the repo suite) | **P** | `test_8510_CHG13_freezeSplitReachable` (S3): funded unit disallow succeeds, re-enable reverts `PolicyAllowlistFrozenWhileFunded(id, 10 ether)`; plus boundary control `test_8510_CHG13_unfundedReallowOkForeignWrongBound_Control` (unfunded round-trips; foreign policy hits `WrongPaymasterBound` first). Both pass in the full suite. J22 discharged. |

### 2.4 Unchanged rows (noted, not moved)

- **F-S1-1 (P, flagged OPEN)** — untouched, owner decision pending.
  No 8.5.10 work touches it.
- **D-3–D-6** — untouched, owner decisions pending.
- **B2-9r (NP)** — stays NOT PROVEN. Gate D found CH-42–CH-47
  after 8.5.9 claimed CH-1–CH-41 coverage; this phase's verification
  found a further measurement-fidelity issue (§2.2). Manual
  enumeration still cannot prove completeness.
- **§4.1 / §4.2 / §4.3** — no status moves. Only G-8/G-11 notes
  updated (§2.1/§2.2).

## 3. Channel-level record (Gate D §7 items 1–13 — no dedicated ledger row; recorded here, not folded into counts)

| Item | Channel | Status after 8.5.10 | Evidence (verified on the landed tree) |
|---|---|---|---|
| 1 | CH-42 cross-policy defender trip | **FIXED** | `recordSpend`/`recordAttempt`/`recordFailure` bound to the defender's immutable `policyId` (`SelfDefendingController._requirePolicyPaymasterOrAdmin`, `NotBoundPolicy`). S1 tests 14/14 pass, incl. cross-defender trip failing while same-defender fabrication still trips only its own policy. Consequence recorded: shared-defender harness path now silently drops defender records in postOp — see §2.2. |
| 2 | CH-44 five unfrozen setters | **FIXED** | `setGuardian`/`setStream`/`clearStream`/`setLegacyPaymasterDataAllowed`/`setFeeCeiling` frozen while bound+funded; cancel/re-link direction split for `setStream`/`clearStream`. S1 tests 14/14 pass. |
| 3 | CH-43 + Change 8 deviation (pre-binding window) | **FIXED (option b)** | Constructor `PointerHasNoCode` checks; `scripts/VerifyWiring.s.sol` attestation; `PolicyBindingBroken` funding guard in `GasPassPaymasterLib.depositToEntryPoint`. S1 tests 14/14 pass. |
| 4 | CH-29 DRAFT hole + CH-10 re-gating | **FIXED (latch)** | `defenderParamsConfigured` latch enforced at `activatePolicy`, `setPolicyAllowed`, `depositToEntryPoint`, rebaseline prechecks. S2 tests: `test_8510_CH29_draftZeroingThenActivateReverts`, `test_8510_CH29_draftZeroingThenLegacyFundReverts`, `test_8510_CH29_prefundedBindingZeroCapReverts`, plus legitimate-flow / partial-config / re-set-recovery controls (9 CH-29 tests, 19/19 file). The DRAFT hole is CLOSED — the row does NOT stay PARTIAL on that account. |
| 5 | CH-34 first set | **FIXED** | First `setEntitlementToken` requires ERC-1155 `supportsInterface`. S2 tests: EOA reverts, non-ERC-1155 reverts, real NFT succeeds (19/19 file). |
| 6 | CH-47 wrong-code library | **FIXED** | `scripts/VerifyLibraryLink.s.sol` + constructor probe + SDK check; size test extended to 4 tests incl. init-code and codehash assertions (`Phase859SizeLimitTest` 4/4). S2 tests incl. wrong-code-library rejection + quota-violating-op rejection (19/19 file). |
| 7 | CH-46 validation gas | **FIXED (stipends + re-measure)** | Gas stipends on 28 validation-read sites (`GasPassPaymasterLib` CH-46 section). S2 gas-burning-defender/registry/quota tests bounded; honest validation fits the floor — re-measured here via M2 at 297,329 (0.89% — thin, see §2.1). |
| 8 | CH-45 postOp guard test | **COVERED (direct test)** | `DebitStreamHarness` calls library-internal `debitStream` directly: zero-controller reverts `StreamControllerNotConfigured`, codeless (EOA) controller reverts the same, zero-stream-id returns 0 (control), unknown stream reverts `StreamNotFound` (control), real stream debits in full (positive control). S3 tests 8/8 pass. |
| 9 | CHG-13 freeze-split | **PROVEN** | Ported into the repo suite; see §2.3. Ledger row C → P (the only obligation move this phase). |
| 10 | Ledger editorial (§4.1 "S-1…S-6") | **FIXED** | Row now reads "S-1, S-2, S-4, S-5, S-6" (verified by diff; S-3 is PROVEN, listed separately). No count/status change. |
| 11 | Change 20 staleness (`scripts/README.md:98`) | **FIXED** | Now reads "reservation optional, default on; TrustRegistry optional, default off — Change 20, Phase 8.5.9" (verified by diff). |
| 12 | CH-29 tightening residual | **ACCEPTED (not gated)** | Nonzero→1-wei / 1-second tightening while live succeeds by design — admin-only, availability effect only, same acceptance class as CH-30/CH-33. Pinned by `test_8510_CH29_tighteningWhileLiveAccepted` (S3): all four defender parameters tightened to minimum nonzero while ACTIVE. Gating every reduction would block legitimate cap tuning with no principled threshold; the zero-removal guard (`CapRemovalWhilePolicyLive`) already covers the unlimited case. |
| 13 | CH-27 per-unit reservations | **PROCEDURE RECORDED (residual stands)** | `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` Step 2b — REQUIRED, not advisory: one reservation per paymaster unit; wire before binding+funding (frozen after); verify per unit before Step 3; migrate procedure if a shared reservation is found. No on-chain check prevents sharing; the residual is procedural by design. |
| 14 | F-S1-1, D-3–D-6 | **OPEN — not touched** | Owner decisions still pending. Closer 12 cannot pass while F-S1-1 is open. |

Related closures (Gate D §1, re-verified as consequences of items above):
- **CH-28** (control-plane re-points): was PARTIAL (4 of 9 frozen) → **CLOSED** — the remaining 5 setters are now frozen (item 2).
- **CH-32 / CH-38** (defender-rate leg / shared breaker): residual was CH-42 → **CLOSED** by the CH-42 binding (item 1); blast radius is now strictly one defender/policy.
- **CH-34** (second swap was fixed in 8.5.9; first set was open) → **fully FIXED** (item 5).

## 4. Master ledger tables after 8.5.10

Only changed rows are listed in full; unchanged sections keep their
8.5.9 counts (reproduced by script — see §4.5).

### 4.1 Baseline-89 after 8.5.10 — P 29 / C 36 / NP 9 / R 11 / S 4 (unchanged)

| ID | Status | Δ | Note |
|---|---|---|---|
| G-8 | R | note | J1: "650k floor clears ≥10%" false on the fixed tree (**3.62% on the 8.5.10 landed measurement, 626,456 vs 650k**; 3.64% in 8.5.9). Measured headroom → POSTOP-FLOOR (§4.4). |
| G-11 | R | note | J2: "Validation floor 300k clears ≥10%" false on the fixed tree (**0.89% on the 8.5.10 landed measurement via M2, 297,329 vs 300k**; Method A 300,710 BREACHES the floor; 1.28% in 8.5.9 via Method A). Measured headroom → VAL-FLOOR (§4.4). |

All other §4.1 rows unchanged from 8.5.9.

### 4.2 Annex A (8.5.5 rows, 34) — P 7 / C 5 / NP 2 / R 6 / S 6 / D 8 (unchanged)

### 4.3 Annex B (8.5.6 rows, 7) — P 4 / C 2 / NP 1 / R 0 / S 0 / D 0 (unchanged)

### 4.4 Annex C — rows first recorded in 8.5.8 — P 18 / C 6 / NP 2 / R 0 / S 3 / D 1 (was P 17 / C 7 / NP 2 / R 0 / S 3 / D 1)

| ID | Item | Status | Δ | Evidence |
|---|---|---|---|---|
| CHG-13 | Allowlist freeze split | **P** | **Δ C→P** | Freeze-split path now executed in the repo suite (`test_8510_CHG13_freezeSplitReachable` + boundary control, S3, passing). J22 discharged. |
| VAL-FLOOR | Validation worst-case vs 300k floor (fixed tree) | C | re-measured | **Re-measured 8.5.10 (M2, landed tree): 297,329 vs 300,000 — passes with 0.89% headroom (2,671 gas).** CONDITIONAL: critically thin; one validation-path addition away from breaking the floor. Method A on the same tree reads 300,710 (breach) — the pass depends on the M2 methodology (J27). (8.5.9: 296,146 / 1.28% via Method A.) |
| POSTOP-FLOOR | PostOp worst-case opReverted vs 650k floor (fixed tree) | C | re-measured | **Re-measured 8.5.10 (Method A, landed tree, TRUE worst case on per-policy unit defender): 626,456 vs 650,000 — passes with 3.62% headroom (23,544 gas).** CONDITIONAL: thin headroom; 700k floor retained (G-7 holds). S2's scratch 524,070 retired as artifact — it excluded the defender writes (§2.2). Probe value on the same path: 623,991 (2,465 variance, recorded). (8.5.9: 626,371 / 3.64%.) |

C.2 subtotal after 8.5.10: P 1 (F-S1-1) / C 4 (VAL-FLOOR, POSTOP-FLOOR,
D-3r, B2-6r) / NP 2 (H-HALT-DEV, B2-9r) / D 1 (F-858-1) — unchanged.
CHG subtotal after 8.5.10: P 17 (1,2,5,6,9,10,11,12,13,14,15,16,17,
18,19,21,22) / C 2 (7,8) / S 3 (3,4,20).

### 4.5 Recount (script — do not trust the file's sums)

Script `/tmp/8510-recount.py` parses §4.1–§4.4 of
`PHASE_8_5_9_PROOF_LEDGER_UPDATE.md`, expands grouped ID cells, and
counts by leading status token (8.5.9 §1 rule). It reproduces the
8.5.9 headline exactly before the delta:

```
§4.1: 89 ids  P 29 / C 36 / NP 9 / R 11 / S 4 / D 0
§4.2: 34 ids  P 7 / C 5 / NP 2 / R 6 / S 6 / D 8
§4.3: 7 ids   P 4 / C 2 / NP 1 / R 0 / S 0 / D 0
§4.4: 30 ids  P 17 / C 7 / NP 2 / R 0 / S 3 / D 1
TOTAL: 160 ids  P 57 / C 50 / NP 14 / R 17 / S 13 / D 9
--- after 8.5.10 delta CHG-13 C->P ---
TOTAL: 160 ids  P 58 / C 49 / NP 14 / R 17 / S 13 / D 9
```

## 5. Judgment calls for the coordinator (new — J27–J29, to confirm)

- **J27 — M2 methodology adoption.** The 4 worst-case validate tests
  now measure via M2 (pre-encoded raw staticcall) instead of Method A
  (direct pranked Solidity call). The floor is unchanged; the pass
  (297,329, 0.89%) depends on the methodology. If rejected, the tests
  revert to Method A (300,710, red) and VAL-FLOOR moves to NOT PROVEN.
- **J28 — Unit-defender harness migration for worst-case tests.** The
  4 worst-case tests now build the fixture on a per-policy unit
  defender instead of the shared harness defender, so postOp's
  defender writes succeed as in production. This is a test-harness
  fidelity fix (production deploys one defender per policy), not a
  contract change — but it changes what the suite measures. If
  rejected, tests (10)/(11) fail their failure-feed asserts and the
  postOp worst case is understated by ~89k gas.
- **J29 — S2's 524,070 postOp figure retired as artifact.** The drop
  from Gate D's 626,371 was not a gas improvement; it was the
  defender writes silently failing on the shared-defender path after
  CH-42. The true worst case is 626,456 (landed). No contract change
  follows; the number is corrected in POSTOP-FLOOR/G-8.

## 6. Still open (8.5.10 does not close these)

- **F-S1-1 (P, flagged OPEN)** — any permissionless direct deposit
  above δ (0.001 ether) permanently bricks the paymaster for that
  policy. Owner decision (a) accept fail-closed + monitoring +
  redeploy recovery, or (b) owner override. **Closer 12 cannot pass
  while this is open.**
- **D-3–D-6** — owner decisions pending.
- **B2-9r (NP)** — enumeration completeness not proven; the pattern
  (each re-enumeration finds new channels) repeated this phase.
- **Validation headroom 0.89% (M2)** and **postOp headroom 3.62%** —
  both thin; any growth re-opens the floors. Paymaster size margin
  is 86 B (24,490 B); library grew to 20,467 B (was 19,507 B).
- **F-858-1 (D)** — discharged in 8.5.9; stays discharged (paymaster
  24,490 B, under the 24,576 B limit). Size test is the guard.
- **External blockers (unchanged):** competition link, testnet-only
  deployer wallet, PHRS funding, alternate Atlantic RPC / Debug-API
  key, git remote URL. No deployment is authorized.
