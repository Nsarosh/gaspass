# Phase 8.5.17 — Closer 15 Coordinator Report (Fresh Independent Adversarial Re-Audit)

**Coordinator:** Closer 15 coordinator. **Mode:** READ-ONLY audit. No contract,
test, SDK, script, or document in the repo was modified by this coordinator
except the four coordinator deliverables (this report, the proof ledger, the
regression results, and the final verdict). No deployment, transactions, PHRS,
Mainnet, private keys, or paid services. Local only, $0.

**Audited commit:** `110c7b9ad1e5e45f88c64f124afb2682085aca17` (Phase 8.5.16
Closer 14, verdict CONDITIONAL PASS), branch `master`, repo
`~/workspace/pharos-gaspass/`. Verified with `git rev-parse HEAD` at audit
start and again at commit time. Working tree was clean at audit start except
the three untracked sergeant reports (created during this audit).

**Toolchain:** forge 1.10.1 (`~/.foundry/bin`), solc 0.8.24, optimizer runs
200, evm Cancun (per `foundry.toml`). Node v24.22.1, npm 10.9.4.

**Method:** the three sergeant reports were treated as CLAIMS, not proof.
Every material number below was re-measured by the coordinator independently:
full forge suite on the clean tree, SDK vitest, contract sizes by two methods,
both sergeant harnesses re-run from their durable copies, targeted gas
measurements with `-vv`/`-vvvv` traces, a fresh ledger recount from a script
written from scratch, source-citation checks by direct read/grep, and two
worktree probes (220k/50k stipend raise). Where a sergeant's claim could not
be re-run it is marked as such; nothing material rests on an un-re-run claim.

**Process note:** Sergeant 2 and Sergeant 3 were killed mid-run by a runtime
restart drain ("restart drain in progress; rejecting new submission") — an
infrastructure interruption, not a task failure. Both were re-dispatched with
their full original briefs and completed. Sergeant 1 was unaffected. No work
was lost; the re-dispatched sergeants produced fresh reports from scratch.

---

## Step 0 — Baseline (coordinator's own verification)

- HEAD `110c7b9`, branch `master`, working tree clean, no remote, local
  commits only.
- All 7 Phase 8.5.16 deliverables present and committed
  (`PHASE_8_5_16_{S1,S2,S3,COORDINATOR,PROOF_LEDGER,REGRESSION_RESULTS,FINAL_VERDICT}.md`).
- `git diff --stat 9bc8e97..110c7b9` = 7 report `.md` files, 2,158
  insertions; `git diff --name-only 9bc8e97..110c7b9 -- '*.sol'` = **0
  files**. The contracts at HEAD are byte-identical to the code Closer 14
  audited at `9bc8e97`. This closer is a re-confirmation on the same code.
- Bytecode baseline (build artifacts, coordinator's read): paymaster
  24,562 B, lib 20,846 B, registry 16,937 B, defender 10,893 B.

---

## 1. Sergeant reports received

| Sergeant | Scope | Report | Lines | Verdict summary |
|---|---|---|---|---|
| S1 | CH-49/CH-50/CH-51 + gas, 688,393, sizes, warming | `PHASE_8_5_17_S1_REPORT.md` | 800 | All three closures VERIFIED; 650k floor ADEQUATE UNDER CONDITIONS C1–C5; 700k NOT REQUIRED (3rd confirmation); sizes exact; warming structural + unpinned, acceptable residual |
| S2 | D-13/N-CFG-3 + R-23 + F-S1-1 + floor | `PHASE_8_5_17_S2_REPORT.md` | 291 | D-13 stays C, N-CFG-3 stays NP (do not promote); R-23 stays OPEN (Critical), fee-conditional, pause is the live primitive; F-S1-1 (a) correctly bounded as a DEFAULT; 650k adequate, 700k NOT REQUIRED (3rd ruling) |
| S3 | B2-9r re-enumeration + ledger + sizes | `PHASE_8_5_17_S3_REPORT.md` | 913 | B2-9r CLEAN — count 2 of 2, PROVEN (subject to coordinator verification); ledger recount EXACT; forge/SDK/sizes exact |

Harness durable copies (not committed; preserved outside the repo):
`~/workspace/8517-backup/s1/Phase8517Sergeant1.t.sol` (14 tests),
`~/workspace/8517-backup/s2/Phase8517Sergeant2.t.sol` (11 tests).
My recount script: `/tmp/c17_recount/recount8517_coordinator.py`
(`/tmp` is ephemeral; the method is fully described in §5 so it is
reproducible).

---

## 2. Coordinator independent verification — re-runs and results

### 2.1 Full forge suite (clean committed tree, no sergeant files)

Command: `forge test` (background, 139.75 s, exit 0).

```
Ran 59 test suites in 139.75s (214.67s CPU time):
816 tests passed, 0 failed, 2 skipped (818 total tests)
```

**EXACT match** with the claimed 816/0/2. The 2 skips are the live-gate
skips in `NetworkSafetyGateRpc.t.sol` (live tests prohibited in this
phase) — correct, not failures.

### 2.2 SDK vitest (coordinator's own run)

Command: `cd sdk && npx vitest run` → **Test Files 11 passed (11) /
Tests 142 passed (142)**, 21.87 s, exit 0. **EXACT match.**

### 2.3 Contract sizes (coordinator's own runs, two methods)

`forge build --sizes` and deployed-bytecode length from `out/*.json`
agree on all 8 contracts:

| Contract | Runtime size | EIP-170 margin |
|---|---|---|
| GasPassPaymaster | **24,562 B** | **14 B** |
| GasPassPaymasterLib | 20,846 B | 3,730 B |
| GasPassRegistry | 16,937 B | 7,639 B |
| SelfDefendingController | 10,893 B | 13,683 B |
| GasStreamController | 5,694 B | 18,882 B |
| SponsorshipReservation | 11,154 B | 13,422 B |
| GasPassNFT | 7,716 B | 16,860 B |
| TrustRegistry | 6,253 B | 18,323 B |

**EXACT match** on every figure. The 14 B paymaster margin is the
thinnest recorded (66 B at 8.5.9 → 19 B at 8.5.13 → 14 B now).

### 2.4 Sergeant harnesses re-run from durable copies

Copied both harnesses into `tests/regression/`, ran, deleted afterwards;
`git status` clean except the three sergeant reports.

```
forge test --match-contract "Phase8517Sergeant1Test|Phase8517Sergeant1RealEPTest|Phase8517Sergeant1CH50RealEPTest|Phase8517Sergeant2Test|Phase8517Sergeant2RealEPTest"
Ran 5 test suites: 25 tests passed, 0 failed, 0 skipped (25 total tests)
```

**25/25 PASS** (S1 14 + S2 11). Harness files deleted after the run.

### 2.5 Targeted gas measurements (coordinator's own `-vv`/`-vvvv` runs)

| Measurement | Coordinator's run | Claimed | Verdict |
|---|---|---|---|
| CH-49 burn delta, window unit (150k vs 700k) | 388,029 / 388,038 → **delta 9** | delta 9 | ✓ EXACT |
| Window validate M2 | **284,416** | 284,416 | ✓ EXACT |
| Plain validate M2 | **278,846** | 278,846 | ✓ EXACT |
| Forge-direct window postOp, honest | **671,024**, records lost (userTxCount 0) | 671,024 | ✓ EXACT |
| Forge-direct window + burning defender postOp | **688,393**, records lost | 688,393 | ✓ EXACT |
| CH-48 honest postOp | **626,543** | 626,543 | ✓ EXACT |
| CH-48 burning registry postOp | **647,172** | 647,172 | ✓ EXACT |
| CH-48 burning defender postOp | **649,123** | 649,123 | ✓ EXACT |
| R-23 victim / tx / net | **382,607 / 522,413 / −139,806 gwei** | same | ✓ EXACT (7th identical measurement) |
| Brick detector | **6/6 PASS** | 6/6 | ✓ EXACT |
| Real-EP W1 window postOp (trace) | **447,473**; recordSpend 160,077; recordStreamDailySpend 7,899; defender 53,979; `SpendSettled` emitted; userTxCount 1 | 447,473 / 160,077 / 7,899 | ✓ EXACT (measured in two test contracts, identical) |
| S2 recordSpend stipend probe | cold 239,275; after validation 228,675; second 119,575; after getPolicy warm-up 231,189; W1-exact 222,187; stipend 196,000 | same | ✓ EXACT |

### 2.6 Worktree probe — 220k/50k stipend raise (coordinator's own)

Method: `git worktree add /tmp/c17-head 9bc8e97`, changed only the two
lib constants (`POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS` 196,000 →
220,000; `POSTOP_REGISTRY_RECORD_STREAM_DAILY_CALL_GAS` 30,000 →
50,000), re-ran the CH-48 burning-registry test, removed the worktree.

```
[FAIL: burning-registry postOp must fit the 650k floor: 691027 >= 650000]
```

**691,027 — exactly as claimed.** The raise is correctly rejected.
Worktree removed; main repo untouched.

### 2.7 Source citations verified by direct read/grep

- CH-49 stipend: `GasPassPaymaster.sol:3244`,
  `try streamController.isStreamCancelled{gas: VALIDATION_STREAM_CALL_GAS}(streamId)`;
  `VALIDATION_STREAM_CALL_GAS = 50_000` at `:534`. ✓
- CH-50 leg (a): `GasPassRegistry.sol:656-657`, DRAFT zeroing calls
  `_requirePaymasterDepositZero` (defined `:1238`, called `:657`/`:660`).
  (S1 cited `:1245` for the helper; the definition is at `:1238` — a
  trivial citation imprecision, substance verified.) ✓
- CH-50 leg (b): `GasPassPaymasterLib.sol:629-630`,
  `FundingGateRejected(boundPolicy, "maxSpendPerTx-zero")`. ✓
- CH-50 leg (c): `GasPassPaymasterLib.sol:793-794`, same reject. ✓
- CH-50 `_derive`: `GasPassPaymasterLib.sol:1634`,
  `if (policy.maxSpendPerTx == 0)` (S3 cited `:1635` — off by one line,
  substance verified). ✓
- CH-50 binding gate: `GasPassPaymasterLib.sol:1420`,
  `if (policy.maxSpendPerTx == 0) revert ZeroMaxSpendPerTx(policyId)`. ✓
- Warming load-bearing step: full-struct `registry.getPolicy{gas:
  VALIDATION_REGISTRY_CALL_GAS}` in `_checkPolicyAndAuthorization`
  (`GasPassPaymaster.sol:2610`), inside validation check 3–5. ✓
- Constants: `FUNDING_DELTA = 0.001 ether` (`:608`),
  `FUNDING_HALT_BOUND = 0.06 ether` (`:619`),
  `FUNDING_FLOAT_TARGET = 0.0406286 ether` (`:627`). ✓
- Stream-first postOp order: `settlePostOpLedgers` calls `debitStream`
  first (`GasPassPaymasterLib.sol:971`); `StreamDebitFailed` reverts at
  `:902`/`:912`. ✓ (This is what makes the ~696,990 all-pointers
  aggregate unreachable.)
- Stipend sum: the 13 `POSTOP_*_CALL_GAS` constants sum to exactly
  **565,500**; 565,500 + 131,490 = **696,990**. ✓
- D-13r / P13-01': **zero matches** in `contracts/`, `scripts/`,
  `sdk/src/` — the restatement is adopted nowhere. ✓
- F-S1-1 files untouched since commit `6632520` (8.5.13 §8 drift
  correction). ✓
- `renounceOwnership` live: OZ `Ownable.sol:76`, not overridden by
  `Ownable2Step`. ✓ (CH-9 class, owner-only self-harm, not a channel.)

### 2.8 Entry-point counts (coordinator's own parser, comment-stripped, brace-matched)

- GasPassPaymaster: **37** external/public (Closer 14's header said 36;
  its own list enumerated 37 — S3's correction confirmed).
- TrustRegistry: **15** external/public (Closer 14's header said 13;
  its own list enumerated 15 — S3's correction confirmed).
- GasPassRegistry: **37** functions. ✓

### 2.9 Value-primitive inventory (coordinator's own grep)

- Exactly **one** low-level `.call{value:}` in all of `contracts/`:
  `GasPassPaymaster.sol:1897`, inside owner-only `nonReentrant`
  `withdrawNative`, recipient `custodyRecipient()` only. ✓
- **Zero** `delegatecall`. **Zero** `selfdestruct` in code (one comment
  mention only, as a value-inflow vector). **Zero** `tx.origin`. ✓
- Payable implementation entry points: only `receive()` (`:1352`) and
  `addStake` (`:1845`, onlyOwner). ✓
- Validation region (`GasPassPaymaster.sol:2259-2738`): no unstipended
  external call — the only matches are internal `abi.encode` /
  `abi.decode`. ✓ (Confirms S3's hot-path sweep for the validation
  region; the postOp 13-stipend count was verified by S3 and is
  consistent with the CH-48 measurements re-run by me.)

### 2.10 D-13 / N-CFG-3 arithmetic (coordinator's own derivation)

- Tail bound: `min((e+δ)/2, e−H)` at e = 0.06: (0.06+0.001)/2 = **0.0305**,
  0.06 − 0.0406286 = **0.0193714**; min = **0.0193714 ether**. Closer 14's
  correction VERIFIED arithmetically and from the code (check 10c caps
  the tail at `e − H`).
- Factorings (sympy, coordinator's run): Closer 14's remainder
  1,783,651,994,628,895 = **5 · 2099 · 180949 · 939229**; divisors in
  [100k, 1.17M] = **[180949, 904745, 939229]** (exactly 3). S2's
  remainder 1,022,250,000,000,000 = **2^10 · 3 · 5^12 · 29 · 47**;
  **127** divisors in [100k, 1.17M]. Both factorings VERIFIED exactly.
- R-23 flip threshold: 522,413 / 382,607 = **1.36540** → griefing
  profits above **~36.5% (≈37%)** fee asymmetry. VERIFIED.

---

## 3. Ledger recount (coordinator's own fresh script)

Script: `/tmp/c17_recount/recount8517_coordinator.py`, written from
scratch for this closer. It parses ONLY
`PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §§4.1–4.4 (expanding grouped ID
cells and `W-1…W-5`-style ranges, taking the leading status token),
then applies the deltas from each later phase's own ledger file,
asserting the old status at every step and the intermediate headline
after every phase. It does NOT read `scripts/recount_ledger.py` or any
prior recount script.

Two parser bugs were found and fixed in MY OWN script during the run
(not ledger errors): the status regex matched only one letter (so "NP"
read as "N"), and the headline key list contained "N" instead of "NP".
After the fixes the recount reproduces everything without further
adjustment — the same discipline S3 reported for its own script, which
is independent evidence the scripts were written separately.

```
BASE 8.5.9:    160 ids  P57 / C50 / NP14 / R17 / S13 / D9
Section subtotals (4.1/4.2/4.3/4.4): (89, 34, 7, 30)
8.5.10:        160 ids  P58 / C49 / NP14 / R17 / S13 / D9   (CHG-13 C→P)
8.5.11:        160 ids  P58 / C49 / NP14 / R17 / S13 / D9   (no letter moves)
8.5.12:        166 ids  P64 / C49 / NP14 / R17 / S13 / D9   (+6 C12 rows, P)
8.5.13:        166 ids  P58 / C50 / NP13 / R17 / S13 / D15  (N-CFG-3 NP→C; C12-01…06 P→D)
Closer 13:     169 ids  P61 / C50 / NP14 / R17 / S13 / D14  (N-CFG-3 C→NP; D-13 P→C; C12-05 D→P; +3 C14 rows, P)
8.5.15 FINAL:  169 ids  P57 / C50 / NP14 / R17 / S13 / D18  (C12-05, C14-01/02/03 P→D)
Spot checks: D-13=C, N-CFG-3=NP, F-S1-1=P, F-858-1=D, B2-9r=NP,
             CHG-13=P, C12-05=D, C14-01/02/03=D, N-U7-5/6=S, CHG-7=C, B2-9=R — ALL PASS
```

**RECOUNT EXACT: 169 ids — P57/C50/NP14/R17/S13/D18.** Every
intermediate headline matches the phase file's own stated headline.
No duplicate ids, no missing id, no status mismatch. The retired
8.5.5 headline (39+36+9+7+8=99≠89) is not quoted anywhere.

**B2-9r letter move recorded by this closer:** B2-9r NP→P (see §4).
New headline: **169 ids — P58 / C50 / NP13 / R17 / S13 / D18.**

---

## 4. B2-9r — PROVEN (count 2 of 2)

S3's fresh re-enumeration is CLEAN: no CH-52, no missing channel, no
duplicate channel, no vacuous claim. The coordinator verified the
enumeration's load-bearing pillars independently:

- Zero `.sol` diff 9bc8e97..110c7b9 — the enumeration re-derives from the
  same shipped code Closer 14 audited (§2.9 counts, §2.8, §2.7).
- Entry-point counts: paymaster 37, TrustRegistry 15, registry 37
  (§2.8). S3's count corrections (paymaster 37 not 36; TrustRegistry 15
  not 13; `tokenExpiry` is the NFT's getter, not the registry's; the
  registry and NFT are SHARED across units by design per the
  `deployUnit` docstring) are all confirmed by the coordinator and are
  wording/arithmetic corrections, not channels.
- Value-primitive inventory: one low-level call, zero delegatecall /
  selfdestruct / tx.origin (§2.9).
- Hot-path sweep: validation region has no unstipended external call
  (§2.9); the postOp 13-stipend count is consistent with the CH-48
  measurements I re-ran (§2.5).
- The 13 near-misses S3 examined and rejected (§3.5 of the S3 report)
  were reviewed by the coordinator; none is a channel. The strongest
  near-miss — burning-stream validation M2 388,029 > 300k floor — is
  correctly scoped: the CH-49 claim was always the DELTA (9 gas,
  verified by me in §2.5), the absolute floor was never claimed under
  burning pointers, and a burning pointer is owner-deployed pre-binding
  (CH-43 domain) and fails closed.

**B2-9r is therefore PROVEN by the two-count rule (Closer 14 count 1 +
Closer 15 count 2), subject to this coordinator's verification, which
is given here.** Letter move B2-9r NP→P recorded in the proof ledger;
new headline 169 ids — P58/C50/NP13/R17/S13/D18.

---

## 5. Cross-checks between the three sergeant reports — contradictions found and resolved

1. **S1's full-suite reconciliation (+3 listing-count artifact).**
   S1 reported 840/0/2 over 64 suites and could not reconcile 842
   executions against 839 counted test functions; its "814 test
   functions + 2 skipped = 816" is also muddled against the actual
   816 passed + 2 skipped = 818 total. **Resolved by the coordinator's
   clean-tree run (§2.1): exactly 816 passed / 0 failed / 2 skipped,
   59 suites.** Minor counting imprecision in S1's reconciliation;
   zero failures is unambiguous and the baseline is confirmed. S3's
   explanation of the line-grep overcount (invariant tests print one
   `[PASS]` line per invariant, +12; two realEP tests run in two
   suites, +2) is consistent with the observed counts.
2. **S3's 2 failures in its full run.** Both were in S1's untracked
   file, saved mid-edit (11:57:08 UTC) while S3's run was compiling.
   Corroborated three ways: the failing assertion string does not
   exist in the on-disk file; S1's own report records the mid-edit
   history; the current file re-runs 14/14 standalone (S3) and 25/25
   with S2's file (coordinator, §2.4). **Stale-compile artifact, not a
   committed-tree failure. Committed tree: 816/0/2.**
3. **"Production margin" — S1 ≥38,393 vs S2 202,527.** Different
   quantities, both correct. 202,527 gas is the direct measurement
   (real-EP W1 window postOp 447,473 vs the 650k floor — verified by me
   in §2.5). 38,393 is the lower bound from the forge-direct-to-floor
   gap (688,393 forge-direct vs fitting inside the 650k declaration).
   **Reconciled:** the production margin on the heaviest measured shape
   is 202,527 gas. The 877-gas figure is the cold forge-direct
   plain-shape burning-defender margin and must always be quoted with
   that qualifier — never as "the margin".
4. **Citation imprecisions (trivial, substance verified).** S1 cited
   Registry `:1245` for `_requirePaymasterDepositZero` (definition at
   `:1238`); S3 cited Lib `:1635` for the `_derive` zero-cap check
   (actual `:1634`). Noted, not findings.
5. **S1's load-bearing-step figure (~198,000).** The claim that losing
   the full-struct `getPolicy` read would push `recordSpend` to
   ~160,077 + ~38,000 ≈ 198,000 (over the 196,000 stipend) is
   **arithmetic inference, not a directly measured counterfactual**:
   the ~41k cold full-struct read is directly measured (cold
   `recordAttempt` nested `getPolicy` OOG at 41,090), but no test
   removes the `getPolicy` read and measures `recordSpend` at ~198k.
   The inference is sound and the step is correctly identified; the
   exact figure is derived, not measured. Recorded as such.
6. **S2's probe nuance (sharpens C1).** A standalone validation does
   NOT warm `recordSpend` (228,675 after validation vs 239,275 cold —
   only ~10k; verified by me in §2.5). The warming that matters is the
   SHARED `handleOps` transaction: validation and postOp share one
   EIP-2929 access list. Cross-call warming does not exist. This
   sharpens S1's condition C1 — the governing fact is the single
   transaction, not validation in the abstract.

**No unresolved contradiction remains between the three reports.**

---

## 6. Coordinator rulings

### 6.1 CH-49 / CH-50 / CH-51 — stay CLOSED (re-verified)

All three Closer 13 closures survive a third independent
re-measurement with different parameters throughout (S1's harness used
window 180 s / 2, warp +200, burn 150k vs 700k, defender burn 300k,
3 gwei; the coordinator re-ran the same harness and the old-code /
raise worktrees). CH-49 delta 9; CH-50 19/19 + 0.307-ether scenario +
new variants; CH-51 validation M2 exact + postOp artifact proven at
trace level in both directions. **No finding re-opened.**

### 6.2 The 688,393 worst case and the 650k floor — CORRECTED + ADEQUATE UNDER CONDITIONS

The 688,393 figure reproduces exactly (coordinator, §2.5). **649,123
is the worst case only among plain-shape pointer tests** — it must never
again be quoted as a global worst case. The 650k floor is ADEQUATE
under S1's conditions C1–C5, adopted by the coordinator:

- (C1) Validation runs in the same transaction before postOp
  (guaranteed by `handleOps`; sharpened per §5.6 — it is the shared
  transaction, not validation alone, that warms).
- (C2) Validation performs the full-struct `getPolicy` read in check
  3–5 (the load-bearing warming step).
- (C3) PostOp call order keeps `recordSpend` before
  `recordStreamDailySpend`.
- (C4) The Foundry Cancun gas schedule approximates Pharos Atlantic's
  actual schedule (assumption A5, unverified since Phase 1).
- (C5) No postOp-affecting change without re-running the real-EP
  window tests (W1/W2/W1'/W3/W4 and successors).

The governing measurement basis is the real-EntryPoint `handleOps`
measurement, not the forge-direct measurement: production executes
validation, execution, and postOp in one transaction with one EIP-2929
access list (ERC-4337 `handleOps` semantics, enforced by the
EntryPoint). The forge-direct harness splits them into separate
top-level calls with fresh access lists — a shape that cannot occur in
production. The forge-direct numbers (671,024 / 688,393) measure
failed settlements in a cold frame, not production postOp costs.

### 6.3 700k floor — NOT REQUIRED (third ruling)

Three independent confirmations now agree. The window failure was
never a floor problem (it is a cold-access / stipend-structure issue);
production fits at 650k on every shape constructed in three audits
(heaviest measured: 447,473 gas, 202,527 margin); the all-pointers
aggregate (~696,990) is unreachable because `debitStream` runs first
and a burning stream reverts `StreamDebitFailed` before any
registry/defender/reservation reporting call runs (verified by code
read, §2.7). The 220k/50k stipend raise was measured and rejected at
exactly 691,027 (coordinator's worktree probe, §2.6). **Floor stays
650k.**

### 6.4 D-13 / N-CFG-3 — DO NOT PROMOTE (stay C / NP)

S2's re-derivation is verified by the coordinator (§2.10): the tail
bound `min((e+δ)/2, e−H)` = 0.0193714 ether at e = 0.06; the factorings
are exact; exact-zero was impossible from Closer 14's reached
remainder via either gas configuration; S2's independent residue
attempt also failed to reach exact zero. But general impossibility is
NOT proven — a different path could reach a different remainder — and
D-13r / P13-01' is adopted nowhere in code. **Promotion is not
justified. D-13 stays C, N-CFG-3 stays NP.**

### 6.5 R-23 — STAYS OPEN (Critical); bounded-residual framing sound per-episode only

Re-measured by the coordinator (§2.5): victim 382,607 gas, tx 522,413
gas, net −139,806 gwei at equal fees — the 7th identical measurement.
The flip threshold is re-derived: **1.36540, i.e. griefing profits
above ~36.5% (≈37%) fee asymmetry**. "Griefing loses money" is
FEE-CONDITIONAL and must never be quoted without the equal-fees
condition. The pause-vs-cancel asymmetry is verified: pause masks in
BOTH orderings (validation never reads the paused flag; postOp reverts
`StreamDebitFailed`), cancel only in-bundle (pre-validation cancel
settles base-only). The per-episode bound (≈H_halt + one op) is sound
and fee-independent; cumulative loss across rebaselines is NOT bounded.

**Coordinator's ruling:** R-23 is acceptable ONLY as a DISCLOSED
residual for a TESTNET deployment, and only if (i) the §9b halt +
detector monitoring + redeploy runbook are live, (ii) the
stream-controller owner key is separated from the
bundler-beneficiary key, and (iii) the fee-conditional economics are
recorded with the deployment. Before any MAINNET or value-bearing
deployment it MUST be fixed (pause treated like cancel at validation —
needs a new `isStreamPaused` getter; the paymaster's 14 B margin makes
any paymaster change a tight fit) or explicitly accepted by the owner
on the record. The cancel half has NO on-chain fix consistent with
R-1's fail-closed design.

### 6.6 F-S1-1 (a) — CORRECTLY BOUNDED as a DEFAULT

S2's verification is confirmed by the coordinator's citation checks
(§2.7) and the 6/6 brick-detector re-run (§2.5): brick condition,
detector thresholds (exact mirror, δ/H read from the paymaster),
no-false-Healthy, recovery min-gate, and runbook 1:1 preservation all
check out against the shipped code. **The acceptance remains a DEFAULT
under "Sob pass kor", not an explicit owner choice** — recorded as
such, revisitable by the owner, and not to be re-litigated as if it
were an explicit choice.

### 6.7 Warming dependency — STRUCTURAL + UNPINNED, acceptable residual

The dependency is structural (ERC-4337 single-transaction semantics
plus one identified code step) and unpinned (no test pins "validation
warms `recordSpend`'s slots" as an invariant; the real-EP window tests
are the pin, indirectly). S1's refinement stands: the load-bearing
step is singular — the full-struct `getPolicy` read in validation
check 3–5 (verified present at `:2610`); non-load-bearing warming loss
is ~2.1k/slot, inside the 35,923 margin of the 196k stipend. **The
exact re-run rule is recorded:** any change removing, narrowing, or
gas-capping-down the `getPolicy` read; changing the postOp call order;
changing any postOp stipend constant, the registry slot layout, the
defender logic, or the stream-leg order; or changing the validation
gas caps — must re-run the real-EP window tests. **Not blocking,**
provided the rule is recorded and followed.

**Honest residual added by S2 (adopted by the coordinator):** the
196k `recordSpend` stipend is tight for a first-op window settlement
— it fits in production ONLY via `handleOps` warming (cold 239,275;
after standalone validation 228,675; in handleOps 160,077 — all
verified by me in §2.5). If a future change adds cold slots to
`recordSpend`'s path, first-op window settlements could fail closed
(`SpendRecordFailed`, CH-14/CH-15 class — funding ledger still
written, only quota ledgers miss one op, bounded by one
`maxSpendPerTx` per failed record). If that ever bites, the fix is
the `recordSpend` stipend, not the 650k floor.

### 6.8 Size test — adequate as a hard gate, inadequate as early warning; not blocking

The size test (`Phase859SizeLimit.t.sol`, green) asserts the exact
EIP-170 quantity on deployed runtime code — a hard gate, and the
failure mode of the 14 B gap is a loud red suite (or a
consensus-rejected deployment), not a silent unsafe deployment.
No tripwire exists, and with 14 B of margin no meaningful warning band
can be added without blocking ordinary work. **Not blocking.**
Recommendation (not a change): a margin-reporting assertion or
comment-pinned budget, and re-measure size on any solc or optimizer
change before merging (optimizer 200 → 1000 gives 26,909 B, over the
limit).

---

## 7. Remaining risks (coordinator's consolidated list)

| # | Item | Severity | Status |
|---|---|---|---|
| 1 | R-23 pause-drain | **Critical, OPEN** | Per-episode bound sound; cumulative loss unbounded across rebaselines; economics flip above ~36.5% fee asymmetry; pause is the live primitive in both orderings. Testnet-only disclosed residual; mainnet needs fix or explicit owner acceptance. |
| 2 | Paymaster size margin 14 B | High (fragility) | Thinnest recorded; any paymaster addition re-opens F-858-1; size test is the guard; Atlantic EIP-170 enforcement unverified. |
| 3 | D-13 (C) / N-CFG-3 (NP) | Open | Residue e unproven in general; restated P13-01' missing; D-13r adopted nowhere. |
| 4 | F-S1-1 (a) | Accepted residual, DEFAULT | Brick remains possible by construction; default under "Sob pass kor", not an explicit owner choice; override path to (b) requires fresh review + closer re-run. |
| 5 | PostOp cold headroom 877 gas (plain burning-defender, forge-direct) | Low–Medium | Production margin is 202,527 gas on the heaviest measured shape; the 877 figure must always carry its qualifier. |
| 6 | Warming dependency unpinned | Low–Medium | Load-bearing step identified (full-struct `getPolicy`, check 3–5); re-run rule recorded in §6.7. |
| 7 | `recordSpend` 196k stipend tight (first-op window) | Low–Medium | Fits in production only via handleOps warming; fix the stipend, not the floor, if it ever bites. |
| 8 | Pharos gas schedule unverified (A5) | Medium | All gas floors measured on Foundry's Cancun schedule; a differently-priced opcode could shrink margins. |
| 9 | CH-38 residual: defender↔policy 1:1 procedure-only | Low | Read side unbound; requires deliberate mis-wiring against procedure. |
| 10 | CH-43 residual: singleton deploy path unattested | Medium | `DeployGasPass`/`ConfigureGasPass` do not call `VerifyWiring`; setter checks still cover it. |
| 11 | CH-27 residual: one reservation can serve two units | Low | Procedure-only fix (per-unit reservations). |
| 12 | CH-30/CH-33 open by design; CH-13/14/15/16/17/18/22/23/35 open | Various | As recorded in the ledger; no change this closer. |
| 13 | Burning-stream validation M2 388,029 > 300k | Low (liveness only) | Delta-bounded (9 gas); absolute floor never claimed under burning pointers; owner-deployed pointer; fail-closed. |
| 14 | Cold-case `recordAttempt` feed loss | Low | Best-effort feed loss only; in production the call is warm. Monitor the events, not the feed. |

## 8. What this closer does NOT do

- It does not authorise deployment or submission. Deployment
  additionally needs the competition link, testnet-only deployer
  wallet, PHRS funding, alternate Atlantic RPC / Debug-API key, git
  remote URL, and the user's explicit approval + screenshot review.
- It does not close R-23, D-13, or N-CFG-3, and does not convert
  F-S1-1 (a) from a default into an explicit owner choice.
- It does not begin Phase 8.5.18 or modify implementation. The audit
  stops here.

## 9. Files and commit

Deliverables (repo root): `PHASE_8_5_17_S1_REPORT.md`,
`PHASE_8_5_17_S2_REPORT.md`, `PHASE_8_5_17_S3_REPORT.md`,
`PHASE_8_5_17_COORDINATOR_REPORT.md` (this file),
`PHASE_8_5_17_PROOF_LEDGER.md`, `PHASE_8_5_17_REGRESSION_RESULTS.md`,
`PHASE_8_5_17_FINAL_VERDICT.md`. Committed by the coordinator at the
end of the phase, local only, no push (no remote exists).
