# Phase 8.5.16 — Closer 14 Coordinator Report (Fresh Independent Adversarial Re-Audit)

**Coordinator:** Closer 14 coordinator. **Audited commit:** `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b`
(Phase 8.5.15 fix phase), branch `master`, repo `~/workspace/pharos-gaspass/`.
**Date:** 2026-12-08. **Mode:** READ-ONLY audit. No contract, test, SDK, script, or document
was modified by this audit except the seven Closer 14 deliverables themselves. Local only,
$0 spent, no deployment, transactions, PHRS, Mainnet, private keys, or paid services.
**Toolchain:** forge 1.10.1 (`~/.foundry/bin`), solc 0.8.24, optimizer on, runs 200,
evm Cancun (per `foundry.toml`); Node v24.22.1, npm 10.9.4.

**Verdict: CONDITIONAL PASS** — see `PHASE_8_5_16_FINAL_VERDICT.md` for the verdict,
its conditions, and why it is not a full PASS and not a FAIL. The project verdict stays
**FAIL** until Closer 15 also passes cleanly.

## Step 0 — Audit baseline (coordinator, verified first)

- HEAD `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b`, branch `master`, working tree clean
  (`git status --short` empty) at audit start.
- Phase 8.5.15 deliverables present and committed: `PHASE_8_5_15_FIX_REPORT.md`,
  `PHASE_8_5_15_PROOF_LEDGER_UPDATE.md`, `PHASE_8_5_15_S3_DRAFT_LEDGER.md`,
  `PHASE_8_5_15_S3_REPORT.md`, `PHASE_8_5_15_TEST_RESULTS.md`.
- Contract baseline `a6f0741..9bc8e97`: 3 files, 110 insertions, 33 deletions
  (`GasPassPaymaster.sol` 5 lines, `GasPassPaymasterLib.sol` 67, `GasPassRegistry.sol` 71).
- No untracked files at start; no concurrent agent work was overwritten. Three sergeant
  reports landed as the only untracked files; all sergeant harnesses were removed from
  `tests/` by their owners (verified by `git status --short` after each re-run).

## Step 4 — Coordinator independent verification

### 4.1 Critical harnesses re-run by the coordinator (not by the sergeants)

All harnesses were copied from the durable backups (`~/workspace/8516-backup/s1| s2| s3/`)
into `tests/regression/` temporarily, run, then deleted; `git status --short` confirmed
clean afterwards in each case.

| Harness | Command | Result (coordinator) |
|---|---|---|
| S1 (`Phase8516Sergeant1.t.sol`, 8 tests) | `forge test --match-contract "Phase8516Sergeant1Test\|Phase8516Sergeant1RealEPTest" -vv` | **8/8 PASS.** CH-49 delta 9 (382,459 vs 382,468); window M2 284,416; plain M2 278,846; forge-direct window postOp 671,048 records lost; forge-direct window+burning-defender 688,393 records lost; real-EP W1' + W3 + W4 all PASS (records land). |
| S2 CH-50 (`Phase8516Sergeant2CH50.t.sol`, 19 tests) | `forge test --match-contract Phase8516Sergeant2CH50Test` | **19/19 PASS** (part of the 26/26 run below). |
| S2 Masking (`Phase8516Sergeant2Masking.t.sol`, 7 tests) | `forge test --match-contract Phase8516Sergeant2MaskingTest` | **7/7 PASS**, incl. C3 interleave and C4 exact-zero attempt. Combined S2: **26/26 PASS, 0 failed.** |
| S3 recount (`recount.py`) | `python3 recount.py` (in `~/workspace/8516-backup/s3/`) | **Exact match:** FINAL 169 ids P57/C50/NP14/R17/S13/D18; every intermediate headline reproduces. |
| Full forge suite | `forge test` | **816 passed / 0 failed / 2 skipped, 59 suites** (392.66 s wall). Exact match with the 8.5.15 claim. The 2 skips are the live-gate tests (prohibited here). |
| SDK vitest | `cd sdk && npx vitest run` | **142 passed / 142, 11 files.** Exact match. |

### 4.2 Source citations verified by the coordinator (direct read, not report trust)

- **CH-49 stipend:** `GasPassPaymaster.sol:3244` —
  `try streamController.isStreamCancelled{gas: VALIDATION_STREAM_CALL_GAS}(streamId)`.
  Present, value 50,000 (`GasPassPaymaster.sol:534`), matching the lib twin.
  Citation variance resolved: S1's `:3244` is exact (confirmed by `grep -n`); S2's
  `:3241` is off by 3 lines (points at the comment block above the call). Trivial;
  the call itself is undisputed.
- **CH-50 legs:** Lib `:630` (legacy-funding reject, leg b), Lib `:794` (rebaseline
  reject, leg c), Lib `:1420` (`ZeroMaxSpendPerTx` binding gate), Lib `:1635`
  (`_derive` reason `"maxSpendPerTx-zero"`), Registry `:1245`
  (`CapRemovedWhileFunded`, `deposit != 0` exactly). All present as claimed.
- **CH-51 getters:** Registry `:824` `getRemainingQuota`, `:841` `getRemainingBudget`,
  `:858` `getRemainingDailySpend`, `:871` `getRemainingDailyTx`, `:887`
  `getRemainingWindowTx`, `:1180` `getWindowTxCount`. All six present and slimmed.
- **Contract sizes (coordinator, from `out/` artifacts):** paymaster **24,562 B**,
  lib **20,846 B**, registry **16,937 B**, defender **10,893 B** — all exact matches
  with S1/S2/S3. (GasPassEntitlement / GasPassStreamController / GasPassPolicy have no
  separate artifacts under those names; S3's `forge build --sizes` table covers all 8
  contracts and matches.)

### 4.3 Proof ledger recalculation (coordinator)

- Re-ran S3's fresh `recount.py`: **169 ids, P57/C50/NP14/R17/S13/D18 — exact match**
  with the claimed 8.5.15 headline, and every intermediate headline (8.5.10/8.5.12/
  8.5.13/Closer 13/8.5.15) reproduces.
- Independent cross-check of the base (my own naive parser): §4.3 = 7 rows and §4.4 = 30
  rows match exactly; §4.1 = 57 data rows expanding to 89 ids and §4.2 = 32 rows to 34
  ids. My first naive expansion gave 124 for §4.1 — traced to my own parser bug
  (it read `B2-3` as range 2..3); correcting the B2 cells (3+1+1+1+1+1 = 8, not 36)
  gives 49 grouped + 40 single = **89, exact**. The section header itself says
  "Baseline-89". Three-way agreement (header, S3 script, corrected manual count).
- **No letter moves in this closer.** D-13 stays C, N-CFG-3 stays NP, B2-9r stays NP
  (count 1 of 2 recorded as a flag, not a letter move), F-S1-1 stays P flagged
  ACCEPTED (a), R-23 stays OPEN. See `PHASE_8_5_16_PROOF_LEDGER.md`.

### 4.4 Cross-checks and contradictions between the three reports — adjudicated

| # | Apparent contradiction | Coordinator adjudication |
|---|---|---|
| 1 | S1 CH-49 line `:3244` vs S2 `:3241`. | **Resolved (trivial):** `grep -n` confirms the `try` is at `:3244`. S2 cited the comment block. No substance. |
| 2 | S1 "worst case postOp 688,393" (forge-direct window+burning-defender) vs S3/8.5.15 "worst case 649,123" (burning-defender). | **Not a contradiction — different shapes.** 649,123 is the worst case among *plain-shape* pointer tests; 688,393 is the forge-direct *window-shape* worst. S1 states this explicitly. The 8.5.15 fix report's table invites reading 649,123 as the global worst — that reading is wrong; the coordinator records 688,393 as the true forge-direct worst and notes both are cold-access artifacts (production evidence W3/W4 bounds the window shape inside 650k declared). |
| 3 | S2 corrects S3 (Closer 13) max tail 0.0305 → **0.0193714** ether at e = 0.06. | **S2's correction stands.** Verified by code read: check 10c requires `worstCaseCost ≤ E_p − R − H`, so the tail is capped at e − H as well as (e + δ)/2; min((0.06+0.001)/2, 0.06−0.0406286) = min(0.0305, 0.0193714) = **0.0193714**. Recorded in the ledger as a correction to the Closer 13 S3 §8.3 figure. Does not change D-13/N-CFG-3 status (residue e still unproven). |
| 4 | S1 "six single-slot reads" wording vs S3 "six getters slimmed to single-slot reads". | **S1's wording correction stands and applies to both:** `getRemainingWindowTx` reads **two** policy slots (`maxTxPerWindow` + `windowSeconds`); five read one. No behavioural impact. The phrase "six single-slot reads" must not be repeated as stated. |
| 5 | S3 R-23 "griefing loses money is fee-conditional" vs S2 C3 "net ≤ H_halt holds". | **Consistent — different aspects.** S2's C3 bounds the *net drain per interleave* (≈ H_halt, measured 0.0601054432 over 476 cycles, formula holds). S3 bounds the *absolute profitability* of the grief bundle: it flips when `fee_op / price_tx > ~1.37` (522,413/382,607), a realistic 37% fee gap. Both agree: R-23 OPEN; per-episode drain bounded by H_halt; absolute "loses money" is fee-conditional. |
| 6 | S2 "live masking path is pause, not cancel" vs prior R-23 framing (cancel). | **New asymmetry, accepted.** S2 proves: cancel-before-validation settles from base (re-validation re-pins); an op cannot target the stream controller (`TargetNotAllowed` at validation); the cancel cannot land between on-chain validation and postOp of the same op from outside. The end-to-end masking primitive on shipped code is **pause** (validation does not check paused; C1 measured 0.000424904 ether/op masked, execution rolled back). The only in-tx cancel path would be an allowlisted helper contract — a sponsor-trust-boundary decision. Recorded; does not close R-23 (pause is the same channel). |
| 7 | S1 full suite 835/0/2 (60 suites) vs S2 842/0/2 (61) vs coordinator/S3 816/0/2 (59). | **Reconciled.** Differences are exactly the concurrently-present untracked sergeant harnesses (S1: +19 S2 tests; S2: +26 own tests). Clean-tree counts all agree: **816/0/2, 59 suites**. |
| 8 | S3 "lib 20,846 B exact" vs 8.5.10 claim 20,467 B. | **Not a mismatch.** The library grew 20,467 → 20,846 B across 8.5.13/8.5.15 (CH-50 legs + CH-49/CH-51 work moved code into the lib). 8.5.15 claims 20,846 B; coordinator/S1/S2/S3 all measure 20,846 B. |

### 4.5 Claims rejected or not independently re-derived (honest gaps)

- **Rejected: none.** No sergeant claim was refuted. No claim depended on a missing
  `/tmp` file — all harnesses survive durably under `~/workspace/8516-backup/s1| s2| s3/`
  (S1/S2 scratch worktrees in `/tmp` were removed after use, but the durable copies
  are outside the repo and were re-run by the coordinator).
- **Not independently re-derived by the coordinator (flagged, not assumed):**
  - The 212,077 gross `recordSpend` figure from the lib comment (S1 confirmed the OOG
    signature by trace — `recordSpend` consumes the full 196,000 stipend cold — but
    did not re-derive the gross number; neither did the coordinator).
  - The pre-fix CH-48 worst M2 of 297,329 (the 0.89% baseline; S1 reproduced the
    bracketing old window/plain numbers 304,564 / 294,973 exactly on `a6f0741`).
  - S2's C3/C4 exact wei figures (gross 0.1553054432, net 0.0601054432, best remainder
    0.001783651994628895) — corroborated by the coordinator re-running the Masking
    suite (7/7 PASS, assertions hold), not by re-measuring the arithmetic by hand.
  - S3's R-23 victim-charge re-measurement (382,607) — corroborated by the passing
    R-23 measurement test in the coordinator's full-suite run, not re-run standalone
    by the coordinator.

### 4.6 Implementation matches the audited design — verified

- The `a6f0741..9bc8e97` contract diff contains exactly the three claimed fixes and
  nothing else in `contracts/`: CH-49 one-line stipend (Paymaster, 5 lines changed),
  CH-50 four legs (Lib 67 lines, Registry part of 71), CH-51 six getters (Registry).
  No stipend constant changed (196k/30k stand); no floor changed (300k/650k stand);
  no size-affecting change beyond CH-49 (+5 B paymaster, 24,557 → 24,562).
- The 220k/50k stipend raise was re-tested by S1 in a scratch worktree and correctly
  rejected at exactly 691,027 (coordinator did not re-run that scratch worktree; the
  rejection is corroborated by the CH-48 burning-registry bound 647,172 + 44,000
  stipend increase = 691,172 ≈ 691,027 measured — the 145-gas difference is the
  second-record stipend interaction, recorded, not assumed).

## Margins review (coordinator, explicit as required)

| Margin | Value | Judgment |
|---|---|---|
| EIP-170 paymaster size | **24,562 / 24,576 B — 14 B** | **Critically fragile, thinnest yet** (66 B at 8.5.9 → 19 B at 8.5.13 → 14 B now). Any paymaster addition > 14 B re-opens F-858-1. Realistic paths over: any paymaster addition; a solc/optimizer change (optimizer 200 → 1000 gives 26,909 B). Size test (`Phase859SizeLimit.t.sol`) is adequate as a hard gate (measures deployed runtime, lib, EIP-3860, codehash link) but inadequate as early warning — a cliff test with no margin tripwire. Atlantic EIP-170 enforcement remains UNVERIFIED. |
| Validation headroom (M2) | Window **284,416** (15,584 = **5.19%**), plain **278,846** (21,154 = 7.05%) vs 300k floor | **Flag cleared.** The 0.89% regime is genuinely gone (reproduced exactly by S1 on an independent fixture and by the coordinator). |
| PostOp headroom | Burning-defender **649,123** (**877 gas**, 0.13%) vs 650k; burning-registry 647,172 (2,828); honest 626,543 (23,457) | **Adequate as a cold-case bound, not comfortable.** Production margin is larger (W3/W4 fit inside 650k declared with records landing; forge-direct→production gap ≥ 38,393 on the window+burning-defender shape). Rests on the **unverified Pharos gas schedule (A5)** — if Atlantic prices any postOp-path opcode higher, 877 evaporates. Must be re-measured on any postOp-affecting change. |
| Forge-direct 671k artifact | Forge-direct window postOp **671,048** (honest) / **688,393** (burning-defender), records lost | **Verified as a measurement artifact, at trace level (S1).** Cold access lists in forge-direct top-level calls: `recordSpend` consumes its full 196,000 stipend OOG cold vs 160,077 warm inside `handleOps` (52,000 saved by validation warming exactly the slots postOp writes); `recordStreamDailySpend` 30,000 OOG cold vs 7,899 warm. Real-EP W1'/W3/W4 (all at shipped 300k/650k floors, both records landing) prove the shipped stipends suffice in production. **Caveat (honest residual):** the warming dependency is structural, not pinned as an invariant — no test asserts "validation warms recordSpend's slots". A future validation-path change that drops a getter call could silently turn the artifact into a production failure. Any validation-path change must re-run the real-EP window tests, not just the forge-direct suite. The 700k floor is NOT required (S1, verified): production fits at 650k on every shape constructed; the only arithmetic favouring 700k covers the unreachable all-pointers-burning aggregate (~696,990 < 700k, margin 3,010) which cannot complete because the stream leg is fail-closed and runs first. |

## Sergeant verdicts (as delivered, coordinator-checked)

- **S1 (CH-49/CH-51 gas):** (a) VERIFIED; (b) VERIFIED with wording correction;
  (c) VERIFIED (trace-level artifact proof); (d) VERIFIED with reservations;
  (e) VERIFIED (size; test adequate as gate, not early warning); (f) 700k NOT required
  VERIFIED. CH-49/CH-50/CH-51 stay closed.
- **S2 (CH-50/D-13):** (a) VERIFIED FIXED (19/19 attacks + exact 0.307-ether real-EP
  repro); (b) NO REGRESSION; (c) DO NOT PROMOTE — D-13 stays C, N-CFG-3 stays NP;
  (d) C12-05 CLOSED genuinely; (e) CH-10 CLOSED, CH-46 CLOSED.
- **S3 (B2-9r/ledger/sizes):** B2-9r **CLEAN count 1 of 2** (no CH-52); ledger **exact
  match** 169 ids; forge 816/0/2 and SDK 142/142 exact; sizes exact; R-23 OPEN with
  the fee-conditional refinement; F-S1-1 adds no new channel.

## Remaining risks (coordinator consolidated)

1. **R-23 pause-drain — Critical, OPEN.** No on-chain fix. Per-episode drain bounded by
   H_halt (≈ 0.06 + one op charge; S2 C3 measured net 0.0601054432). Absolute
   "griefing loses money" is fee-conditional (flips at ~37% fee gap — S3). Repeatable
   across rebaselines (sponsor absorbs the loss per episode). Live primitive is pause,
   not cancel (S2). Mitigations remain §9b halt + key separation.
2. **B2-9r — NOT PROVEN.** Count is 1 of 2; Closer 15 must also be clean or the count
   resets to 0.
3. **D-13 (C) / N-CFG-3 (NP) — promotion NOT justified.** Interleave bound (P13-03)
   re-measured and holds (S2 C3); residue e in the zero-cap state still unproven
   (S2 C4: exact-zero not achieved, best remainder 0.001783651994628895); restated
   D-13r / P13-01' sound as statements but **not adopted** anywhere. Max tail at
   e = 0.06 corrected to 0.0193714 ether (check 10c), not 0.0305.
4. **F-S1-1 (a) — accepted residual, but a DEFAULT** under "Sob pass kor", not an
   explicit owner choice of (a) over (b). Brick remains possible by construction.
5. **14 B EIP-170 margin / 877 gas postOp headroom** — both critically thin; either can
   be consumed by one ordinary future change. Unpinned warming dependency (§(c) caveat).
6. **Pharos gas schedule unverified (A5)** — qualifies every gas floor in the project.
7. **CH-38 residual** (defender↔policy 1:1 procedure-only; read side unbound) and
   **CH-43 singleton-path residual** (DeployGasPass/ConfigureGasPass do not call
   VerifyWiring) — both already recorded, procedure-gated, no new channel.
8. **Failure-feed loss under a burning defender is silent by design** (S1 W4:
   `failureRate == 0` while three `DefenderReportFailed` events fire). Monitoring
   must watch the events, not the feed.

## Next step

Closer 15 — the second consecutive clean re-enumeration B2-9r requires. Do NOT begin
Phase 8.5.17 or modify implementation. The project verdict stays FAIL until Closer 15
passes; deployment/submission remain unauthorized.
