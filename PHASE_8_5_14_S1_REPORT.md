# GasPass Phase 8.5.14 — Closer 13 — Sergeant 1 Report
## CH-48 stipends + gas (independent adversarial re-audit)

- **Auditor:** Sergeant 1 (subagent, depth 2/2), reporting to the Phase 8.5.14 parent orchestrator.
- **Audited commit:** `6632520419d2a19d315f280a1e1d8bbe3c248a02` (`6632520`, "Phase 8.5.13: fix Closer 12 findings"), branch `master`, repo `~/workspace/pharos-gaspass/`, working tree clean at audit time (one untracked file present, `PHASE_8_5_14_S3_REPORT.md`, belonging to a sibling sergeant — not touched, not mine).
- **Mode:** READ-ONLY audit. No repo file was modified. All probes ran in a disposable copy at `/tmp/s1-audit-8514/` (rsync of the repo, excluding `out`, `cache`, `.git`, `sdk`, `node_modules`); all stipend mutants were applied ONLY in that copy and restored to shipped values afterwards. Local Foundry execution only. No deployment, no transactions, no PHRS, no Mainnet, no private keys, no paid services. $0 budget.
- **Toolchain:** forge 1.10.1, solc 0.8.24, `optimizer_runs = 200`, `evm_version = "cancun"` (from `foundry.toml`).
- **Date:** 2026-12-08.
- **Claim status key:** PROVEN = measured by the auditor on the audited commit; CONDITIONAL = consistent with the measurements but with a stated untested dependency; NOT PROVEN = claimed but not established by any measurement here; REFUTED = contradicted by a measurement here.

## Overall verdict from this scope: FAIL

The 8.5.13 CH-48 stipend design is sound for **non-window** policies, but **broken as shipped for any policy with `windowSeconds > 0`**: the first op of a new window epoch loses TWO settlement records (not one) and validation itself breaches the 300k floor. The 700k floor question is ruled below (not required — the failure is stipend-bound, not floor-bound). The defender margins are better than claimed (~3–4k, not ~1–1.2k). The validate floor holds for non-window policies (Method A refuted as a meter). The paymaster sits 19 bytes under the EIP-170 ceiling and a single one-line addition already breaks deployment.

## Verdicts on the 7 scope items

| # | Item | Verdict |
|---|------|---------|
| 1 | Stipend coverage on all postOp external calls | **FAIL** — all 13 stipends exist and sum to 565,500 (PROVEN), no unstipended postOp call found (PROVEN), but `recordSpend` (196k) is 16,077 short of its window first-op need (212,077) and `recordStreamDailySpend` (30k) OOGs in the window shape (PROVEN). One doc arithmetic error found (see §1). |
| 2 | PostOp floor vs adversarial pointers, window, 63/64 | **FAIL as shipped for window policies; PASS for non-window.** 650k binds the honest non-window worst case (626,543) and the worst burning-pointer case (649,123, headroom 877). Window first-op needs 671,115 as shipped and fails settlement. **700k ruling: NOT REQUIRED** (§2.4) — the window failure is stipend-bound, proven by the 700k-cap test still losing `recordSpend`. |
| 3 | Validate floor (M2 vs Method A) | **PASS for non-window; FAIL for window.** M2 297,329 and Method A 300,710 both reproduced; real-EntryPoint AA36 proves the floor holds (300,000 succeeds, 297,329 fails on the paymaster's own floor check) — Method A REFUTED as a meter. Window validation M2 304,594–304,624 breaches the floor by ~4,600 (PROVEN). |
| 4 | `spendFromStream` refund tension | **RESOLVED, non-threatening.** True need ≤ 43,000 (passes at the v1 43,000 stipend); shipped 48,000 gives ≥ 5,000 margin. The "gross = net + 4,800" reading is REFUTED for this call. |
| 5 | Defender stipend margins (~1,000–1,200 claimed) | **Claim REFUTED as understated; margins PROVEN larger.** Measured margins are [3,027, 4,000) gas on all three calls (mutant ladder, §5). Adequate under adversarial conditions, but only just above the ±2.5k frame noise. |
| 6 | 19 B EIP-170 margin | **CRITICALLY FRAGILE (PROVEN).** One extra custom error + one-line check: 24,557 → 24,589 B (+32), OVER the limit by 13 B; forge itself refuses the build. `optimizer_runs` 200 → 1000: 26,909 B (+2,352). The 200-run setting is load-bearing. |
| 7 | Re-run 8.5.13 CH-48 tests | **PASS — reproduced exactly.** Full suite 794/0/2 (52 suites); CH-48 suite 8/8; P84 13/13, all numbers reproduced (§7). |

---

## 1. Stipend coverage (item 1)

### 1.1 Inventory — PROVEN

All 13 `{gas:}` constants confirmed in `contracts/GasPassPaymasterLib.sol` (lines 304–316), each applied to the call it claims to bound (verified by reading `settlePostOpLedgers`, ~lines 830–1070, and by trace — every postOp external call in the trace carries its stipend as the forwarded limit):

| Call | Stipend | Trace-measured cost, postOp state | Margin |
|---|---|---|---|
| `stream.isStreamCancelled` | 28,000 | 2,095 warm (26,095 cold, validation only) | 25,905 warm / 1,905 cold |
| `stream.accruedQuota` | 6,000 | 2,152 | 3,848 |
| `stream.spendFromStream` | 48,000 | 40,808 trace; ≤ 43,000 measured (§4) | ≥ 5,000 |
| `registry.recordSpend` | 196,000 | 187,493 (no window); **212,077 (window first-op)** | 8,507 / **−16,077** |
| `registry.recordStreamDailySpend` | 30,000 | 7,899 warm update; 27,799 first-write (LOW-10); **> 30,000 OOG (window first-op)** | 2,201 / **SHORT** |
| `reservation.hasReservation` | 3,500 | 2,577 | 923 |
| `reservation.settle` | 85,000 | 81,627 | 3,373 |
| `defender.recordSpend` | 60,000 | 53,979 trace; true need ∈ (56,000, 56,779] (§5) | [3,221, 4,000) |
| `defender.recordAttempt` | 47,000 | 41,084 trace; true need ∈ (43,000, 43,884] | [3,116, 4,000) |
| `defender.recordFailure` | 35,000 | 29,173 trace; true need ∈ (31,000, 31,973] | [3,027, 4,000) |
| `registry.isPolicyActiveStored` | 3,000 | 748 warm (4,748 cold) | 2,252 warm |
| `registry.getAuthorization` | 6,000 | 5,011 | 989 |
| `registry.checkEntitlement` | 18,000 | 16,320 | 1,680 |

Sum verified independently (awk over the constants): **565,500** — PROVEN. No other external call exists on the postOp path: `_evalAddrs` (paymaster:2202) makes no calls; `recordFundingLedger` is a view with no calls; `_reconstructSettledCharge` is pure; `postOp` itself only DELEGATECALLs the lib (`decodeContext`, `settlePostOpLedgers`, `recordFundingLedger`). Nested calls inside stipended callees are bounded by the outer stipend, not separately stipended (`spendFromStream` → `registry.getPolicyPaymaster`; defender `recordAttempt` → `registry.getPolicy`; `checkEntitlement` → NFT contract; reservation `settle` → `stream.isStreamCancelled`) — PROVEN by trace.

### 1.2 Doc arithmetic error — PROVEN

`contracts/GasPassPaymasterLib.sol` lines 296–297 (KNOWN GAPS comment) state the stipend sum as **550,500** and the all-pointers-burning aggregate as **~681,990** (base ~131,490 + 550,500). Both are wrong by exactly 15,000: the correct sum is **565,500** (line 280 states this correctly) and the correct aggregate is **~696,990**. Cosmetic, but the comment is a load-bearing reference for auditors — fix it. Severity: Low.

### 1.3 Too-small stipends — PROVEN (window shape)

- `recordSpend` window first-op need is **212,077** (trace bracket, §2.2), 16,077 over the 196,000 stipend. It OOGs and the spend goes unrecorded (`SpendRecordFailed`, `userTxCount` stays 0).
- `recordStreamDailySpend` OOGs at its 30,000 stipend in the same window shape (trace: `[30000]` followed by `[OutOfGas]`, `StreamDailySpendRecordFailed` emitted). Its first-write cost in the LOW-10 shape is 27,799 (fits), but in the window shape it exceeds 30,000. Mechanism: CONDITIONAL — the failed `recordSpend` reverts, and a reverted subcall's access-list warming is rolled back, so the policy struct is cold when `recordStreamDailySpend` runs; the ~20-slot `SponsorshipPolicy` load then pushes it over 30,000. The exact cold-case need is NOT PROVEN (bounded below by 30,000; structural estimate from the struct layout is ~48,000–68,000 if fully cold — but validation warming should prevent the fully-cold case, which is exactly the unexplained part: see the P-C counterpoint in §2.3). Consequence is PROVEN regardless: in the window first-op shape the CURRENT code loses TWO records, not one.

---

## 2. PostOp floor (item 2)

### 2.1 Capped postOp (exact gas cap, shipped stipends) — PROVEN

Method: disposable probe (`S1CappedForward` wrapper) calling `postOp` through a pranked low-level call with an exact gas cap; fresh fixture per case. Gas-used figures include ~2–7k of test-frame overhead (CALL opcode + ABI encoding inside the measured window) and are NOT directly comparable to uncapped figures; compare within the same measurement style only.

| Case | Cap | Result | gasUsed (test-frame) | Records |
|---|---|---|---|---|
| Honest worst-case | 650,000 | ok | 625,234 | all land |
| Honest worst-case | 700,000 | ok | 627,731 | all land |
| Burning defender | 650,000 | ok | 650,314 | registry lands; defender 0 (`DefenderReportFailed`=1, expected) |
| Burning registry | 650,000 | ok | 650,860 | `SpendRecordFailed`=1; stream lands |
| Window first-op | 650,000 | ok | 657,413 | only `recordSpend` fails; every other report lands |
| Window first-op | 700,000 | ok | 672,236 | same single `recordSpend` failure |

Key point: **raising the floor alone does NOT fix the window `recordSpend` failure** — the 196k stipend is the binding constraint, and the 63/64 haircut does not break the honest path at exactly 650k.

### 2.2 Window first-op, uncapped (shipped stipends) — PROVEN

Fixture: `windowSeconds=60`, `maxTxPerWindow=5`, epoch rolled over via `registry.rolloverWindow`, low stream rate (1e12 wei/s).

- Validate M2 op1: 304,594–304,624 (see §3).
- PostOp gas: **671,115** — **21,115 over the 650k floor**.
- `SpendRecordFailed`=1, `userTxCount`=0, `remainingWindowTx` unchanged (5), `userSpent`=0. The 196,000 `recordSpend` stipend does not cover the extra `_windowTxCount` first-write SSTORE. The 8.5.13 windowSeconds gap is a live failure, not a note.
- `recordStreamDailySpend` ALSO OOGs in this shape (§1.3) — two records lost.

### 2.3 Fixed-stipend mutant (does the window shape fit 650k once stipends are fixed?) — PROVEN

Mutant W1 in the /tmp copy only: `recordSpend` 196,000 → 220,000; `recordStreamDailySpend` 30,000 → 50,000. Everything else shipped.

- Window first-op postOp: **648,882** (gasleft) / **642,595** (trace bracket — the EP-metered figure; the 6,287 delta is caller-side CALL/encoding overhead the EP does not charge to the postOp limit).
- `recordSpend` trace bracket: **212,077** (vs P84's 187,493: +24,584 = first-write `_windowTxCount` cold set 22,100 + ~2,484 of window-branch reads). `recordStreamDailySpend`: 7,899 (warm update once `recordSpend` succeeds).
- All records land: `SpendRecordFailed`=0, `userTxCount`=1, `remainingWindowTx`=4, `userSpent`=0.0506 ether.
- Capped 650k window test: PASS — gasUsed 650,008 (test-frame), `registrySpentDelta` 0.0506 ether, `SpendRecordFailed`=0, `StreamDailyFailed`=0. Capped 700k: PASS, gasUsed 650,003, same records.
- EP-metered headroom for the fixed window shape: 650,000 − 642,595 = **7,405**.

Unresolved discrepancy (CONDITIONAL mechanism, one unexplained data point): in the earlier capped-650k run with SHIPPED stipends, `recordStreamDailySpend` LANDED at 30k despite `recordSpend` failing, while in the uncapped P-B run it OOG'd. The two fixtures differ in ways not fully decomposed (candidate: `vm.snapshot`/`revertTo` use resetting the access list between validation and postOp in one fixture but not the other). The window-shape daily OOG itself is PROVEN by trace; the cascade mechanism is CONDITIONAL; the exact cold-case need is NOT PROVEN.

### 2.4 Ruling on the 700k floor question — NOT REQUIRED

- Worst honest shape with fixed stipends (window first-op): 642,595 EP-metered — fits 650k with 7,405 headroom.
- Worst adversarial shape (burning defender): 649,123 — fits 650k with 877 headroom.
- No measured shape requires 700k. The shipped window failure is stipend-bound, proven by the 700k-cap test still losing `recordSpend` (§2.1).
- **Ruling: keep the 650k floor; fix the stipends** (`recordSpend` ≥ ~213k — recommend 220,000, margin ~7,923 over the measured 212,077; `recordStreamDailySpend` 50,000 as belt-and-braces for the cold case). 700k remains an optional defense-in-depth that would retire the thin 877-gas burning-defender headroom (see risk R3), but it is not required by any number measured here, and raising it alone fixes nothing.

### 2.5 Real-EntryPoint postOp cap enforcement — PROVEN

Fake paymaster (burn loop, returns non-empty context) through the real etched EntryPoint v0.7.0: the EP **skips postOp entirely for an EMPTY context** (discovered: `postOpDone`=0 for 600k and 700k burns until the fake returned a non-empty context). With non-empty context: burn 600,000 with 650,000 declared → `postOpDone`=1 (completes); burn 660,000 → 0; burn 700,000 → 0; `handleOps` returns ok in all cases (postOp failure is swallowed into postOpReverted mode). **Conclusion: the EntryPoint enforces the declared `pmPostOpGasLimit` at runtime** — postOp gas beyond it does not complete. A window-first-op postOp needing ~671k with 650k declared would therefore FAIL postOp in production (spend unrecorded, deposit still charged for gas consumed), not merely cost extra. (Forward-cap vs meter-check mechanism not distinguished; outcome is the same.)

---

## 3. Validate floor (item 3)

### 3.1 M2 vs Method A — PROVEN, Method A REFUTED as a meter

- Validate M2 reproduced: **297,329** (P84 fixture) / 294,973 (S1 fixture). The 2,356 gap is test-frame memory-expansion noise (same phenomenon as the 307,065 outlier below).
- Method A reproduced: **300,710**.
- Trace brackets (P84 validate): 291,752 vs M2 gasleft 297,329 (delta 5,577 = caller-side STATICCALL/encoding overhead); postOp trace 617,823 vs gasleft 626,543 (delta 8,720). The trace-vs-gasleft deltas are explained by caller overhead, NOT by refunds — the trace brackets are the frames' gross execution costs for non-refund calls (see §5 for the defender exception).
- Real-EntryPoint AA36 (etched canonical EntryPoint v0.7.0, fixture codehash pinned, worst-case op through `handleOps`, probe account with `executeBatch`):
  - `pmVerificationGasLimit` 297,329 → `handleOps` FAILS, `FailedOp(0, "AA33 reverted")` — the paymaster's own `PmVerificationGasTooLow` floor check, NOT AA36.
  - `pmVerificationGasLimit` **300,000 → `handleOps` SUCCEEDS**. Real AA36 meter for worst-case non-window validation is ≤ 300,000. **Floor HOLDS for non-window policies; Method A (300,710) is REFUTED as a meter.**
  - 300,710 → succeeds (control).

### 3.2 Window validation breaches the floor — PROVEN

Validate M2, A/B on the same worst-case fixture: `windowSeconds=0` → 294,973; `=60` → **304,594**; `=3600` → **304,624**. The window path adds ~9,621–9,651 gas. Readings across repeats: 304,564–307,065 (the 307,065 reading is suspected test-frame memory-expansion noise, ~+2,501 — NOT PROVEN, unresolved). Even the lowest reading breaches the 300k floor by 4,564. **The 300k validation floor is NOT safe for `windowSeconds > 0` policies.** This is the same gap 8.5.13 noted; it is now measured precisely.

### 3.3 Settlement actually lands after real-EP success — PROVEN (new probe)

Disposable probe `ZZZ_S1_8514_AA36.t.sol` (real etched EP, simple op, stream attached, `pmVerificationGasLimit` 300,000 / `pmPostOpGasLimit` 650,000):

| Test | Result |
|---|---|
| `test_s1_aa36_settleConfirm_300k` | PASS. `handleOps` succeeds. `userTxCount`=1; `userSpent`=`policySpent`=`defender totalSpent`=**957,968,000,000,000 wei**; `streamSpent`=0; EP deposit 9,999,333,902,000,000,000 (started 10 ether → charged 666,098,000,000,000 wei). |
| `test_s1_aa36_streamCoversAfterCheckpoint` | PASS. After warp +1 day + `checkpointStream`: `streamSpent`=**958,016,000,000,000**; `userSpent`=0; `userTxCount`=1. |
| `test_s1_aa36_boundary_297329` | PASS (expected revert — below the 300k floor). |

This confirms the earlier `userSpent`=0 observation from both directions: when the stream has accrued, it covers the whole settled cost and the base portion is 0; when it has not accrued (created in the same block — accrual checkpoints from creation, not from the backdated start), the whole settled cost is base. The split works as designed. (Fixture notes, learned the hard way: `setStream`/`setPolicyAllowed` must precede funding — CH-44 `PointersFrozenWhileFunded` — and `validUntil=0` reverts `InvalidPaymasterData`, selector `0x25d8dfa4`.)

### 3.4 Observation: recorded spend exceeds the EP charge — CONDITIONAL mechanism

Recorded settled cost (957,968 gas-equivalent at 1 gwei) exceeds the EP's metered charge to the deposit (666,098 gas-equivalent) by **291,870 gas-equivalent**. Likely mechanism: the paymaster's `_reconstructSettledCharge` is limit-based (worst-case cost = max of the EP's `maxCost` and the paymaster's own computation including declared verification/postOp gas — header decision 3 / U-7), so it charges the full declared 300,000 verification limit while the EP meters only the gas actually consumed. By design and conservative for sponsor budgets; sponsors are charged ~44% more than the EP actually took in this probe. Not a floor threat; noted for the record. The mechanism is inferred from the code comment, not proven by a dedicated experiment — CONDITIONAL.

---

## 4. `spendFromStream` refund tension (item 4) — RESOLVED, non-threatening

Mutant B in the /tmp copy only: the four nonReentrant callees set to their v1 (net-sized) values — `spendFromStream` 43,000, defender `recordSpend` 56,000, `recordAttempt` 43,000, `recordFailure` 31,000; all other stipends shipped. Oracle tests: CH-48 honest FAIL (failureRate 0 ≠ 1), P84 worst-case opReverted FAIL (same), P84 base-only PASS, LOW-10 PASS, checkpoint PASS. Trace of the failing run: all three defender calls OOG (`ReentrancySentryOOG`, `ReentrancySentryOOG`, `OutOfGas`) — but **`spendFromStream` SUCCEEDED at 43,000** (postOp completed; the stream leg landed).

- True need for `spendFromStream` ≤ 43,000; shipped 48,000 → margin ≥ 5,000. PROVEN.
- The "gross = net + 4,800 = 45,608" reading is REFUTED for this call (43,000 < 45,608 passes). Whatever makes the defender calls need more than their trace brackets does NOT apply to `spendFromStream` (its trace bracket 40,808 is, to within measurement, its true need). The tension does not threaten any floor. The asymmetry's mechanism is NOT PROVEN (see §5).

---

## 5. Defender stipend margins (item 5) — claim REFUTED as understated

Mutant ladder (joint mutants in the /tmp copy only; oracle tests = CH-48 honest + P84 worst-case opReverted; both assert `failureRate==1` and the defender totals):

| Mutant | recordSpend / recordAttempt / recordFailure | Result |
|---|---|---|
| B (v1 net-sized) | 56,000 / 43,000 / 31,000 | **FAIL** — all three OOG (`ReentrancySentryOOG` ×2, `OutOfGas` ×1; `DefenderReportFailed` emitted for each) |
| M1 (gross − 1,000) | 57,779 / 44,884 / 32,973 | **PASS** both oracles |
| M2 (gross − 2,000) | 56,779 / 43,884 / 31,973 | **PASS** both oracles |
| Shipped | 60,000 / 47,000 / 35,000 | PASS (baseline) |

True needs are bracketed (monotonicity + the M2 pass / B fail):

- `recordSpend` ∈ (56,000, 56,779] → shipped margin **[3,221, 4,000)**.
- `recordAttempt` ∈ (43,000, 43,884] → shipped margin **[3,116, 4,000)**.
- `recordFailure` ∈ (31,000, 31,973] → shipped margin **[3,027, 4,000)**.

The claimed "~1,000–1,200" margins are REFUTED — the true margins are at least ~3,000 gas on all three calls. The exact "+4,800 refund" (gross = net + 4,800) theory is also REFUTED as exact: the true overhead above the trace bracket is (2,021, 2,800] for `recordSpend` (need − 53,979), not 4,800 — M2 (gross − 2,000) passes, so the need is below gross − 2,000. The direction is confirmed (the trace brackets 53,979 / 41,084 / 29,173 UNDERSTATE the true need by ~2–2.8k), but the mechanism is NOT PROVEN (candidate: the guard-unlock SSTORE's refund accounting in the tracer vs the EVM's live gas check; the spendFromStream asymmetry in §4 shows it is not a uniform +4,800).

Adequacy: the ~3–4k margins exceed the ±2.5k frame noise seen elsewhere in this audit, but only narrowly. Adequate under adversarial conditions as measured (burning-defender postOp 649,123 fits the floor), not comfortable. Any future change to the defender's guard or SSTORE pattern must re-measure these three numbers.

---

## 6. EIP-170 19 B margin (item 6) — CRITICALLY FRAGILE (PROVEN)

Repo `forge build --sizes`: **GasPassPaymaster 24,557 B** (margin 19 B under 24,576). For reference: `GasPassPaymasterLib` 20,563 B; `GasPassRegistry` 19,976 B.

Mutants (in the /tmp copy only):

| Change | Resulting size | Delta | Verdict |
|---|---|---|---|
| One extra custom error + one-line check in `postOp` (`if (actualGasCost == 0) revert S1ProbeExtraCheck();`) | **24,589 B** | +32 B | **OVER by 13 B** — forge errors: `some contracts exceed the runtime size limit (EIP-170: 24576 bytes)` |
| `optimizer_runs` 200 → 1000 | **26,909 B** | +2,352 B | OVER by 2,333 B |
| `optimizer_runs` 200 → 50 | **24,316 B** | −241 B | Under, margin 260 B |

A single one-line fix already breaks deployment. The 200-run optimizer setting is load-bearing (higher runs inflate the paymaster, contrary to the usual intuition). Compiler-version sensitivity was NOT tested (no alternate solc available in this environment) — NOT PROVEN, but the optimizer result shows the margin is sensitive to toolchain settings, not just source changes. Note: raising a stipend constant does NOT change code size (constants are immediates), so the §2 stipend fix itself is size-neutral; any LOGIC fix is not.

---

## 7. Suite re-runs (item 7) — PASS, reproduced exactly

Commands: `forge test` (full suite, in the repo); `forge test --match-contract Phase8513Sergeant1CH48Test` (CH-48 suite); `forge test --match-contract GasProfilesPhase84Test` (P84).

- Full Foundry suite: **794 passed / 0 failed / 2 skipped (796 total, 52 suites)**, ~339 s. Matches the 8.5.13 coordinator count exactly. (An earlier 804/806 count in this audit included deleted scratch files; the clean tree is 794.)
- CH-48 suite `tests/regression/Phase8513Sergeant1CH48.t.sol`: **8/8 passed**, numbers reproduced exactly: honest postOp 626,543; burning registry 647,172; burning defender 649,123; burning reservation 544,607; burning stream 112,931 (reverts fail-closed); burning reg+res+def 585,081; honest validate M2 294,973; unstipended burning `recordSpend` consumed 233,527 vs stipended 196,636.
- P84 `tests/gas/GasProfilesPhase84.t.sol`: **13/13 passed**. Validate M2 297,329; postOp opReverted 626,543; opSucceeded worst 596,948; revoke-tripwire 604,375; settle-revert 516,845.
- SDK check: `sdk/src/config.ts` declares exactly the floors — `PAYMASTER_POST_OP_GAS_FLOOR = 650_000n` (line 74), verification fallback 300,000 (lines 149–151, 228–230), with below-floor declarations rejected (lines 333–338). Defaults use the bundler estimate clamped UP to the floor. Consequence: a window policy at SDK defaults declares 650,000 postOp and still fails settlement as shipped (§2) — the SDK does not warn about window policies.

---

## 8. Methodology notes

- **Invalidated approach — do not cite:** the P-A "capped-forward wrapper" binary searches for per-call minimum gas are INVALID and were abandoned. A forwarding wrapper changes `msg.sender`, so every sender-gated call (`record*`, `spendFromStream`, `settle` — all require `msg.sender == paymaster`) reverts regardless of cap. The wrapper reported "MIN = 120,000" for all three defender/stream calls, which is an artifact of the sender gate, not a measurement. All per-call minimums in this report come instead from the joint-mutant ladder (stipend constants edited in the /tmp copy) and from trace brackets, which are sender-correct.
- **Frame noise:** gasleft()-measured figures vary ±~2.5k between fixtures for the same logical operation (P84 M2 297,329 vs S1-fixture 294,973; the 307,065 window-validate outlier). Trace brackets and capped/EP-metered figures are the more stable comparators; wherever a verdict depends on a margin smaller than ~2.5k (burning-defender 877; window gasleft headroom 1,118), this report says so explicitly and leans on the trace/EP-metered figure instead.
- **`/tmp` wipe:** the disposable audit copy was wiped once mid-audit (tmpfs cleared between turns) and re-created by rsync; the original probe file (`ZZZ_S1_8514_Probes.t.sol`, P-A/P-B/P-C/P-D tests) was lost in the wipe. All numbers cited from it are from tool outputs recorded in this session before the wipe; the AA36 probe was re-written fresh afterwards. The repo itself was never modified and is unaffected.
- **Unresolved from the previous session, carried here:** the op2 validation revert (`UnaccountedSurplus`, selector `0x0b708235`) in the window test is a harness artifact, not a window finding: the direct postOp advanced `settledSpent` without debiting the mock EntryPoint deposit, so `SHORT_obs` went hugely negative (below −δ) and the funding gate halted the next validation. In the real EP flow the deposit falls with each settle, so this should not occur live. CONDITIONAL (assessed cause, not independently proven by a second experiment).

---

## 9. Remaining risks (severity-ordered)

- **R1 — HIGH — Window policies broken as shipped.** First op of a new epoch loses `recordSpend` AND `recordStreamDailySpend` (two records); validation breaches the 300k floor by ~4,600. Any `windowSeconds > 0` policy cannot settle its first-op-of-epoch and cannot validate it. Fix: raise `recordSpend` stipend to 220,000 (measured need 212,077) and `recordStreamDailySpend` to 50,000 (cold-case belt-and-braces); separately address window validation (raise the floor for window policies, cut validation cost, or disallow `windowSeconds > 0` until fixed). The stipend fix is size-neutral (§6).
- **R2 — HIGH — `recordStreamDailySpend` cascade.** Its 30k stipend is insufficient for a cold-policy first-write (PROVEN OOG in the window shape) and depends on `recordSpend` succeeding first. If `recordSpend` ever fails for another reason, the daily record fails too. The exact cold-case need is NOT PROVEN (bounded below by 30,000); 50,000 is a conservative recommendation, not a measured minimum.
- **R3 — MEDIUM — Burning-defender postOp headroom 877 gas at the 650k floor** (649,123 measured). Within the ±2.5k frame noise; the real-EP meter could exceed 650k for this adversarial shape. Consequence is a failed postOp (records lost, spend charged), not a revert. Raising the floor to 700k would retire this; otherwise accept it explicitly.
- **R4 — CRITICAL (maintainability) — EIP-170 ceiling.** 19 B margin; any one-line addition (+32 B measured) or optimizer change (+2,352 B at 1000 runs) breaks deployment. The codebase is at a hard size ceiling; future fixes need size budget first (e.g. moving code to the lib, which has 4,013 B of headroom to 24,576 — the lib is 20,563 B).
- **R5 — LOW — Doc arithmetic error** in `GasPassPaymasterLib.sol` lines 296–297 (550,500 / ~681,990 vs correct 565,500 / ~696,990). Fix the comment.
- **R6 — LOW — Defender margins (~3–4k) rest on an unexplained ~2–2.8k gap** between trace brackets and true needs (§5). Re-measure after any defender/guard change; do not size future defender stipends from trace brackets alone.
- **R7 — INFO — Limit-based over-recording** (§3.4): settled cost recorded exceeds the EP's metered charge by 291,870 gas-equivalent at 1 gwei in the probe. By design (worst-case cost); sponsors are charged conservatively. Not a floor issue.
- **R8 — NOT PROVEN — Compiler-version sensitivity of the 19 B margin** (untested); **the 307,065 validate outlier** (suspected frame noise, unresolved); **the exact cold-case need of `recordStreamDailySpend`** (bounded below only); **the P-B vs P-C daily-landing discrepancy** (§2.3).

## 10. Commands run (selection; all in the repo unless noted `/tmp`)

- `forge test` (repo, full suite) → 794/0/2, 52 suites.
- `forge test --match-test test_8513_CH48_honestPostOpUnchanged|test_p84_postOp_worstCase_opReverted|...` (mutants B/M1/M2/W1/W2, /tmp copy) → pass/fail per §4–§5, §2.3.
- `forge test --match-test test_p84_postOp_worstCase_opReverted -vvvv` (repo) → trace brackets §1/§3.
- `forge test --match-test test_s1_window_firstOpVsSecondOp -vvvv` (/tmp copy) → 671,115; `recordSpend` 212,077 (W1); daily OOG (shipped).
- `forge test --match-test test_s1_capped650_windowFirstOp|test_s1_capped700_windowFirstOp` (/tmp copy) → §2.1/§2.3.
- `forge test --match-contract S1AA36SettleTest -vv` (/tmp copy) → §3.3.
- `forge build --sizes` (repo) → 24,557 B; (mutants, /tmp copy) → 24,589 B / 26,909 B / 24,316 B.
- `grep -rn PAYMASTER_POST_OP_GAS_FLOOR sdk/src/config.ts` → 650,000n; verification fallback 300,000.
- `cast keccak` for selectors `0x25d8dfa4` (= `InvalidPaymasterData()`), `0x0b708235` (= `UnaccountedSurplus(int256,uint256)`).

*End of report. No fix phase begun. No repo file modified.*
