# Phase 8.5.17 — Closer 15, Sergeant 2 Report

**Fresh independent adversarial re-audit (READ-ONLY).**

- **Audited commit:** `110c7b9ad1e5e45f88c64f124afb2682085aca17` (Phase 8.5.16 Closer 14, HEAD at audit start), branch `master`, repo `~/workspace/pharos-gaspass/`. Working tree was clean at audit start except the untracked sibling file `tests/regression/Phase8517Sergeant1.t.sol` (not touched). No remote; local commits only.
- **Auditor:** Sergeant 2 (Closer 15). **READ-ONLY audit.** No contract, test, SDK, script, or document in the repo was modified except this report. No deployment, transaction, PHRS, mainnet, private key, or paid service was used. $0 budget. Nothing was committed.
- **Toolchain:** forge 1.10.1 (`~/.foundry/bin`). Real canonical EntryPoint v0.7.0 bytecode etched from `tests/fixtures/entrypoint-v07-runtime.hex`, codehash pinned `0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58`.
- **Method:** prior-phase reports were treated as CLAIMS, not proof. I read the code (`GasPassPaymaster.sol`, `GasPassPaymasterLib.sol`, `GasPassRegistry.sol`, `GasStreamController.sol`, `scripts/DetectBrickedPaymaster.s.sol`, `docs/F_S1_1_ACCEPTANCE.md`, `docs/F_S1_1_REDEPLOY_RECOVERY.md`) and built my own harness. All numbers below are measured live in my tests or re-derived by me from the code; nothing is carried from earlier phases except where explicitly marked as a re-run of an existing suite.
- **Harness (durable copy):** `~/workspace/8517-backup/s2/Phase8517Sergeant2.t.sol` (11 tests: 9 mock-EntryPoint + 2 real-EntryPoint). It was run from `tests/regression/` temporarily and **deleted afterwards**; `git status --short` after cleanup shows only the pre-existing untracked S1 file plus this report.
- **Constants used throughout:** δ (`FUNDING_DELTA`) = 0.001 ether; `FUNDING_HALT_BOUND` (H_halt) = 0.06 ether; `FUNDING_FLOAT_TARGET` (H) = 0.0406286 ether. Standard op shape: 1,170,000 declared gas (100k call + 100k verification + 20k preVerification + 300k pmVerification + 650k pmPostOp).

## Verdicts at a glance

| Item | Verdict |
|---|---|
| (a) D-13 (C) / N-CFG-3 (NP) promotion | **DO NOT PROMOTE — D-13 stays C, N-CFG-3 stays NP.** Tail bound re-derived from code; Closer 14's 0.0193714-ether correction VERIFIED. My independent residue attempt (different op shape, different remainder) also fails to reach exact zero, and factoring PROVES exact-zero was impossible from Closer 14's reached remainder via either of its gas configurations. D-13r / P13-01' still not adopted anywhere. |
| (b) R-23 (Critical, OPEN) | **STAYS OPEN. Bounded-residual framing is sound ONLY per-episode; the "griefing loses money" claim is FEE-CONDITIONAL (flips above ~36.5% fee asymmetry — re-derived by me). Pause-vs-cancel asymmetry VERIFIED in code and by unit test: pause is the live primitive in BOTH orderings, cancel only in-bundle. Firm recommendation in §(b).** |
| (c) F-S1-1 (a) acceptance | **CORRECTLY BOUNDED as a DEFAULT (not an explicit owner choice).** Brick condition, detector thresholds, no-false-Healthy, recovery, and runbook all verified against the code; brick-detector tests re-run 6/6 PASS. |
| (d) postOp floor 650k vs 700k (third ruling) | **650k is ADEQUATE; 700k is NOT REQUIRED.** The binding production measurement (real-EP window postOp: 447,473 gas, records land) has 202,527 gas of margin. The 877-gas forge-direct margin and the 671k/688k forge-direct window numbers are cold-measurement artifacts measuring FAILED settlements, not production paths. One honest residual: the 196k `recordSpend` stipend is tight for a first-op window settlement (fits in production ONLY via handleOps warming). |

---

## (a) D-13 / N-CFG-3 — DO NOT PROMOTE

### A1. The tail bound, re-derived from the code (not from reports)

The zero-cap tail scenario: a bound+ACTIVE+zero-cap policy with residual ledger backing `e = E_p` and live deposit settled to `D_live = 0`, a direct deposit `d`, and an op with worst-case cost `w` (check 8 is skipped because cap 0 means unlimited).

Two checks bind `w`:

- **Check 10c** (`GasPassPaymasterLib.checkSpending`, the attributable-float cap): `avail = E_p − R − H`, and `worstCaseCost > avail` reverts `InsufficientAttributableFloat`. In the zero-cap state `R = 0`, so **`w ≤ e − H`**.
- **Check 2b** (`GasPassPaymaster._checkFundingLedger`): reverts `UnaccountedSurplus` unless `SHORT_obs = E_p − D_live − prefund ≥ −δ`. Per the code's own model (`shortObservedAtValidation`: the live `D` already reflects the prefund deduction), `SHORT_obs = e − d`, so **`d ≤ e + δ`**; and the prefund must be covered by the deposit, **`w ≤ d`**. Hence `w ≤ e + δ`. (Under the alternative reading where the prefund is counted separately, the two constraints combine to `w ≤ (e + δ)/2`. Either way the binding term is the check-10c one below.)

So the max tail is **`min((e + δ)/2, e − H)`**. At `e = 0.06`:

- `(e + δ)/2 = (0.06 + 0.001)/2 = 0.0305` ether (S3's §8.3 figure).
- `e − H = 0.06 − 0.0406286 = 0.0193714` ether.
- **min = 0.0193714 ether.**

**Closer 14's correction is VERIFIED** — arithmetically and from the code (check 10c caps the tail at `e − H`). Note also that `e ≤ H_halt = 0.06` follows from check 2b itself: at the zero-cap activation point `SHORT_obs = e ≤ H_halt`.

### A2. My independent residue attempt (real EntryPoint, different shape)

`test_8517_S2_residueSettleDrain` (real EntryPoint v0.7.0, pinned codehash). Shape differs from Closer 14's C4: fund 0.1 ether, masked drain with 1-foo batch ops at 1 gwei, withdraw, settle-drain with 1-foo ops at 1 gwei.

| Measurement | Value |
|---|---|
| Masked ops / drain V | **131 ops / 0.055001206 ether** |
| `SHORT_obs` after drain | 0.055001206 ether |
| Withdrawal | `D_live` lands **exactly on H = 0.0406286 ether** (asserted); `E_p` after withdraw 0.095629806 ether |
| Settle ops / final remainder r | **79 ops / r = 1,022,250,000,000,000 wei = 0.00102225 ether** |
| `E_p` at remainder | 0.056047454 ether (`SHORT_obs` 0.055025204) |

**Exact zero NOT reached** (asserted: `r > 0`, `r < 0.0012 ether` — below one prefund, so no further op can even prefund).

### A3. Factoring: exact-zero was impossible from BOTH reached remainders

Exact-zero needs one op with `gas × price = r`, i.e. a divisor of `r` lying on the reachable gas progression at an integer price. I measured the reachable progression independently (`test_8517_S2_settleGasProgression`, settling ops with k = 1..8 foo calls at 1 gwei, deposit deltas):

| k | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| charge (gas) | 655,274* | 504,519 | 509,447 | 514,374 | 519,303 | 524,232 | 529,160 | 534,090 |

\* k=1 carries the first-op effect (+1,693 nonce-0 + cold access); steady state step is **≈ 4,929 gas/foo** (diffs 4928, 4927, 4929, 4929, 4928, 4930).

**My remainder** `r = 1,022,250,000,000,000 = 2^10 · 3 · 5^12 · 29 · 47` (127 divisors in [100k, 1.17M] gas):
- None of the measured gas values (k=2..8) divides `r`.
- No divisor of `r` in [490k, 600k] lies on the progression (checked for step 4928 and 4929).
- The 1-gwei candidate k=107 gives gas 1,022,064 (step 4929) / 1,021,959 (step 4928) vs the needed 1,022,250 — off by 186 / 291 gas. And k=107 is unreachable under the fixture's policy caps anyway (max k ≈ 20 at the declared 100k call gas; ≈ 101 at the policy maxCallGasLimit of 500k). Caveat: the k=107 extrapolation carries step-drift error, so I do NOT claim it is ruled out in general — only that no exact hit was found and it is outside the standard op shape.

**Closer 14's remainder** `r = 1,783,651,994,628,895 = 5 · 2099 · 180949 · 939229` (only 3 divisors in [100k, 1.17M]: 180,949; 904,745; 939,229):
- 180,949 is below the minimum realistic op gas (≈ 382,607, the measured victim-op gas) — unreachable as a total op gas.
- 904,745 and 939,229 are OFF both of C4's progressions: residues 80 / 154 (config g0=514,833, step 222) and 38 / 57 (config g0=486,833, step 113) — none is 0.
- **Exact-zero was therefore IMPOSSIBLE from C4's remainder via either gas configuration at any integer price.** (Divisors above 1.17M would need non-standard declarations violating the fixture's policy gas caps; not pursued.)

This strengthens "not achieved" to "impossible from the reached remainder" for C4, and adds an independent failed attempt with a different remainder — but it does NOT prove exact-zero is impossible in general. A different path could reach a different remainder. The residue `e` is therefore **still unproven — neither demonstrated reachable nor proven negligible**.

### A4. D-13r / P13-01' adoption — none

- Grep over the repo: `D-13r` / `P13-01'` appear only in old reports (8.5.15) and in the ledger's "still missing" notes. No code or ledger change adopts them.
- Verified by code read: `Registry.activatePolicy` (Registry:510–535) checks status / expiry / defender-params only — **no `maxSpendPerTx == 0` check**. The only zero-cap gates remain the binding gate (`ZeroMaxSpendPerTx`), the FG-7 DRAFT leg (Registry:656), and the funding-gate legs — exactly as in 8.5.15.
- The P13-03 interleave re-measurement from Closer 14 stands (not re-run here; my residue attempt is a different measurement and does not replace it).

**Judgment (a): D-13 stays C, N-CFG-3 stays NP. Do not promote either.** Promotion still needs (i) a residue bound in the zero-cap state — two independent attempts (different shapes, different remainders) failed to reach exact zero, and factoring proves it was impossible from Closer 14's remainder, but impossibility in general is NOT proven — and (ii) adoption of the restated row — which does not exist.

---

## (b) R-23 — STAYS OPEN (Critical)

### B1. Fee-conditional refinement, re-derived from my own re-run

Re-ran the R-23 measurement test standalone (`forge test --match-test test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney -vv`):

| Measurement | Value (my run) |
|---|---|
| Victim actualGasCost | **382,607 gas** (382,607,000,000,000 wei @ 1 gwei) |
| Bundle tx gas | **522,413 gas** |
| Operator net @ 1 gwei | **−139,806 gwei** |

Exact reproduction of the Closer 13/14 numbers (sixth consecutive measurement, net −139,804…−139,806 gwei). The test's assertions all hold (deposit delta equals the charge; no `SpendSettled`; exactly one `PostOpRevertReason`; `settled` false; `settledSpent` unmoved; `SHORT_obs` rises by exactly the charge; beneficiary receives both ops' charges).

**Flip threshold, re-derived:** operator profit = `victimGas × fee_op − txGas × price_tx`. It flips sign when `fee_op / price_tx > txGas / victimGas = 522,413 / 382,607 = 1.36539…`, i.e. **when the victim op's fee exceeds the bundle tx's gas price by more than ~36.5% (≈ 37%)**. The victim op's fee is fixed by the victim at signing (`maxFeePerGas` / priority fee); the bundle tx's gas price is chosen by the bundler at submission; nothing in the EntryPoint or GasPass forces them equal. A victim op signed with fee headroom whose inclusion happens after the basefee falls can carry an op fee several times the bundle tx's price. **"Griefing loses money" is therefore FEE-CONDITIONAL and must never be quoted without the equal-fees condition.** (The per-op charge is still capped in wei by `maxSpendPerTx` — check 8 — so the profit per op is bounded.)

### B2. Pause-vs-cancel asymmetry — VERIFIED in code and by unit test

My unit tests (`Phase8517Sergeant2Test`, mock EntryPoint, 5/5 PASS):

| Test | Result |
|---|---|
| Pause BEFORE validation | Validation SUCCEEDS, context pins the stream (streamId ≠ 0); postOp reverts `StreamDebitFailed` (exact reason asserted: `StreamDebitFailed(sid, portion)`); `settledSpent` stays 0 — **masks** |
| Cancel BEFORE validation | Validation SUCCEEDS, context pins streamId = 0; postOp SUCCEEDS, `settledSpent` increases — **settles base-only** |
| Validate THEN pause | PostOp reverts (pinned-Ok context) |
| Validate THEN cancel | PostOp reverts `StreamDebitFailed` (the R-1 primitive at unit level) |

Code (verified by read):
- `_streamWiringStatus` (Lib:1925) reads `isStreamCancelled`, `authorizedSpenders`, `accruedQuota` — **it never reads the paused flag**. Validation is blind to pause.
- `_boundStreamId` (Paymaster:3235) returns `bytes32(0)` when the stream is cancelled at validation — so a pre-validation cancel pins an empty stream and postOp settles base-only (`debitStream` returns 0 for streamId 0).
- `spendFromStream` (StreamController:492) reverts `StreamIsPaused` if paused, `StreamIsCancelled` if cancelled; `debitStream` (Lib:888) converts either into `StreamDebitFailed`, which reverts postOp — the charge lands unrecorded.
- The R-23 bundle test proves the in-bundle ordering end-to-end: all validations precede all executions in this EntryPoint, so a cancel in op 1 lands between the victim op's validation and its postOp.

**So pause is strictly the stronger primitive: it masks in BOTH orderings (paused before `handleOps`, or paused inside the bundle), while cancel masks ONLY in-bundle** (cancel-before-validation is caught by re-validation and settles base-only). The adversary model is the operator (stream-controller owner, who recovers the gas as bundler beneficiary); a mere user cannot pause/cancel (`onlyOwner`) and cannot target the stream controller (`_isAllowedTarget` hard-denies it).

### B3. Bounded-residual framing — sound per-episode only

- **Sound (measured):** every griefed op raises `SHORT_obs` by exactly its charge, and the §9b halt trips validation once `SHORT_obs > H_halt` (0.06 ether). Maximum drain per halt-episode is therefore ≈ `H_halt` + one op charge. This bound does NOT depend on fees.
- **Not sound as a lifetime bound:** after the halt trips, the owner rebaselines (adopting the shortfall into `E_p` — the sponsor absorbs the loss) and sponsorship resumes, so the episode can repeat. The sponsor's loss per episode is bounded; the number of episodes is not.
- **Not sound as an absolute "loses money" bound:** §B1 — the flip at ~36.5% fee asymmetry.

### B4. Firm recommendation

**R-23 stays OPEN (Critical). It is NOT acceptable as a silent residual. It is acceptable as a DISCLOSED residual for a TESTNET deployment only if all three hold:** (i) the §9b halt + detector monitoring + redeploy runbook are live; (ii) the stream-controller owner key is separated from the bundler-beneficiary key, so no single key can both pause/cancel and collect; (iii) the fee-conditional economics are recorded with the deployment (never quote "griefing loses money" without the equal-fees condition). **Before any MAINNET or value-bearing deployment it MUST be fixed or explicitly accepted by the owner on the record:** the pause half is fixable on-chain by treating a paused stream like a cancelled one at validation (base-only settle) — note no `isStreamPaused` getter exists on the stream controller today, so that fix needs a new getter + interface + paymaster change, and the paymaster's 14-byte EIP-170 margin makes any paymaster change a tight fit (size test must pass). The cancel half has NO on-chain fix consistent with R-1's fail-closed design (postOp must revert rather than silently absorb), so it remains key-separation + monitoring even after a pause fix.

---

## (c) F-S1-1 (a) — CORRECTLY BOUNDED as a DEFAULT

### C1. Brick condition — verified in code

- Validation check 2b (`GasPassPaymaster._checkFundingLedger`, Paymaster:2136–2142): reverts `UnaccountedSurplus(shortObs, δ)` iff `shortObs < -int256(FUNDING_DELTA)`, where `shortObs = E_p − D_live − prefund`. A single 0.002-ether direct deposit bricks; so do cumulative sub-δ deposits (the check is on the cumulative gap).
- Rebaseline (`rebaselineDeposit`, Paymaster:2083–2110): calls `checkFundingLedgerValue(expectedBefore, depositLive, 0)` — prefund 0 — **the same thresholds**; only a gap inside `[−δ, H_halt]` reaches the re-anchor. A surplus above δ is therefore never adoptable.
- `withdrawFromEntryPoint` debits `withdrawnTotal` equally with `D_live`, so `SHORT_obs` is invariant under every ledger-tracked flow — the gap cannot be closed in place. The brick is permanent for that policy unit; funds are not lost, only availability (attributed float remains withdrawable, surplus locked).

### C2. Detector thresholds equal the contract's effective thresholds

`scripts/DetectBrickedPaymaster.s.sol`, `BrickDetector.classify`: `shortObs < -δ → BrickedSurplus; shortObs > H_halt → HaltedShortfall; else Healthy` — strict inequalities on both sides, band edges healthy, exactly mirroring `_checkFundingLedger` at prefund 0 (the rebaseline-time quantity, which is the brick question). It classifies `shortObserved()` — the exact validation quantity read from the paymaster itself — and reads `FUNDING_DELTA()` / `FUNDING_HALT_BOUND()` from the paymaster, never hard-coded, so its band cannot drift from the shipped check's band. The script is `external view`, moves no value, writes no state.

### C3. No false Healthy possible — verified (with one documented limit)

1. **Semantics are the brick question, not the op question.** A unit the detector calls Healthy has `SHORT_obs ∈ [−δ, H_halt]`, i.e. `rebaselineDeposit()` CAN adopt the gap. An in-band unit can still reject a large-prefund op at validation (validation subtracts the prefund) — that is the prefund-masking rule working as designed, not a false Healthy: the unit is recoverable, not bricked.
2. **Drift cannot manufacture or erase a brick.** The 8.5.13 correction (acceptance doc §8) shows settled-spend drift moves `SHORT_obs` UP (+1 gas/op steady state) — AWAY from the brick side. A bricked unit cannot settle ops (validation reverts), so it cannot drift back toward Healthy. Drift can only raise the effective brick tolerance to `δ + accumulated drift`, which at +1 gas/op is negligible.
3. **A failed read fails loud, not Healthy.** `shortObserved()` reads the EntryPoint deposit with a gas stipend; if the read fails, the call reverts and the script produces no verdict — it never reports Healthy on unreadable state.
4. **Documented limit (in the script itself, not a gap I found):** the detector is a point-in-time read — a fresh direct deposit between polls can brick a unit that was healthy at the last poll. The acceptance record's tripwire (EntryPoint `Deposited` event with no accompanying `FundingLedgerUpdated`) covers this operationally.

### C4. Recovery cannot release the locked surplus

- `withdrawalAllowance()` (Paymaster:2024–2032) returns `(allowLedger, allowLive)`; the withdrawable amount is their `min`. A direct deposit raises ONLY `allowLive`, so it can never inflate what is withdrawable.
- `withdrawFromEntryPoint` (Paymaster:1814–1818) reverts `WithdrawalExceedsAttributableFloat` above the `min`, and pays only `custodyRecipient()` — the bound policy's sponsor, read live from the registry; there is no `to` parameter.
- My test (`test_8517_S2_withdrawalFloorIsH`): max withdrawal lands `D_live` **exactly on H**, `E_p` equals H, allowance is 0 afterwards, and `SHORT_obs` is unmoved (0) by the legitimate withdrawal. The surplus (`D_live − E_p > δ`) stays locked.

### C5. Runbook preserves the 1:1 binding

- `revokePolicy` (Registry:577–590) sets `REVOKED` only and **does NOT touch `paymasterPolicy`** (comment + no write) — the bricked paymaster can never host a replacement policy; the replacement is a fresh unit with a new `policyId`.
- The runbook orders verify-new-before-revoke-old (Steps 4–5 before Step 6), drains the attributed float first (Step 2), requires the detector to report the new unit `HEALTHY` with `SHORT_obs == 0`, and retires the bricked unit with the locked surplus written off and logged (Step 8). No step repairs the bricked unit in place; `rebaselineDeposit()` on a bricked unit is correctly called out as reverting by design.

### C6. Still a DEFAULT, not an explicit owner choice — and that is correctly recorded

The acceptance doc §4 provenance is unchanged: the user was asked twice and directed "Sob pass kor" without picking an option; (a) was taken as the fail-closed default. The F-S1-1 files are untouched since 8.5.11 except the 8.5.13 §8 drift correction (commit `6632520`). No owner (a)-over-(b) choice has been recorded since. The default is correctly bounded: no on-chain code, no new privileged function, no weakened check — only a record + view-only monitor + runbook — and the override path to (b) still requires a fresh security review, regression tests, a closer re-run, and an explicit owner decision.

### C7. Brick-detector tests re-run by me

`forge test --match-contract Phase8511BrickDetectorTest` → **6 passed, 0 failed, 0 skipped**: healthy unit not flagged; 0.002-ether direct deposit detected as `BrickedSurplus` (and `rebaselineDeposit()` proven to revert on the same gap); 0.0005-ether in-band gap not flagged; boundary exactly δ healthy; boundary δ + 1 wei bricked; shortfall-side boundaries classified distinctly.

**Judgment (c): the (a) acceptance is correctly bounded.** Brick condition, detector, recovery, and runbook all check out against the shipped code. The acceptance remains a DEFAULT under "Sob pass kor" — recorded as such, revisitable by the owner, and not to be re-litigated as if it were an explicit choice.

---

## (d) PostOp floor 650k vs 700k — THIRD RULING: 650k ADEQUATE, 700k NOT REQUIRED

### D1. Fresh measurements of my own

**CH-48 suite re-run by me** (`Phase8513Sergeant1CH48Test`, 8/8 PASS; forge-direct, worst-case fixture):

| Path | PostOp gas (mine) | Margin to 650k |
|---|---|---|
| Honest worst-case | 626,543 | 23,457 |
| Burning DEFENDER | **649,123** | **877** |
| Burning registry | 647,172 | 2,828 |
| Burning reservation | 544,607 | 105,393 |
| Burning all non-stream | 585,081 | 64,919 |
| Burning stream (reverts fail-closed) | 112,931 | — |
| Validation M2, honest worst-case | 278,846 | (300k floor) |

All match the claimed numbers exactly. The 649,123 burning-defender figure is reproduced, not carried.

**My warm-vs-cold pairs** (standard stream fixture, two postOps: first = reads-warm/first-write, second = fully warm/dirty-write):

| Path | Cold (first postOp) | Warm (second postOp) | Δ |
|---|---|---|---|
| Honest | 465,150 | 323,749 | 141,401 |
| Burning defender (300k burn) | 481,947 | 391,857 | 90,090 |

**S1's forge-direct window numbers, re-run by me** (`Phase8517Sergeant1Test`, 10/10 PASS): honest **671,024**; burning-defender **688,393** — both above 650k. But see D2: both measure FAILED settlements.

**Real-EP window postOp (production path):** from the `test_8515_realEP_windowFirstOp_postOpIsolated` trace, postOp consumed **447,473 gas** and SUCCEEDED (records land: `userTxCount == 1` asserted). Margin to 650k: **202,527**.

### D2. Why the forge-direct window numbers (671k/688k) do NOT overturn the floor

The trace of S1's forge-direct window postOp shows `recordSpend` consuming the FULL 196,000 stipend and failing with an empty reason (out of gas), `SpendRecordFailed` emitted, and `userTxCount`/`userSpent` staying 0 — the settlement did NOT land. The 671,024 / 688,393 gas is the cost of a failed settlement in a cold frame, not a production postOp cost.

My `recordSpend` stipend probe pins the mechanism (`test_8517_S2_recordSpendStipendProbe`, direct pranked `recordSpend` on a fresh window unit):

| Condition | recordSpend gas |
|---|---|
| Fully cold (no validation) | 239,275 |
| After STATICCALL validation (S1's M2 method) | 228,675 |
| After normal CALL validation | 228,675 |
| SECOND recordSpend, same unit (all warm, all buckets nonzero) | 119,575 |
| After direct `getPolicy` warm-up | 231,189 |
| W1-exact parameters | 222,187 |
| Stipend (`POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS`) | **196,000** |

Decomposition: steady-state body ≈ 119.6k + first-write premium ≈ 105k (7 zero→nonzero SSTOREs × ~15k saved on rewrite) + cold-load ≈ 4k ≈ 229k. A first-op window `recordSpend` therefore exceeds its 196k stipend by ~33k **in the forge-direct frame**, where top-level calls do not carry validation warming the way one `handleOps` call tree does (probe C proves it: a prior validation saves only ~10k). In real `handleOps`, validation runs in the same call tree immediately before postOp and warms the struct/slot reads, so the same call costs **160,077** and lands (W1 trace). The forge-direct window numbers are a cold-frame artifact — the 8.5.15 "measurement artifact" characterization is correct, and I have now measured both sides of it.

By contrast the CH-48 non-window forge-direct `recordSpend` costs 187,493 and SUCCEEDS (SpendRecorded emitted) — it fits its stipend by 8,507 even cold, because it writes 6 buckets instead of 7 (no window write). The window write is what tips the forge-direct frame over the stipend.

### D3. The stipend-sum bound

The 13 `POSTOP_*_CALL_GAS` stipends sum to **565,500** (< 650k); the remaining 84,500 covers the paymaster's own postOp frame (decode, settle logic, funding-ledger write, events) plus first-write premiums. The floor's job is to ensure a declared `pmPostOpGasLimit` covers the worst production postOp; the binding production measurement (W1 window, real EP: 447,473) fits with 202k of margin, and the warm burning-defender path runs ~90k below its cold number.

### D4. Verdict

**650k is adequate; 700k is truly not required (third ruling, same conclusion).** Raising the floor would raise the minimum declared gas per op (user cost) without buying security: no production path I measured comes within 200k of the floor, and the only numbers above the floor are forge-direct measurements of failed settlements. The 877-gas forge-direct margin on the burning-defender path is a property of the cold measurement, not of production.

**Honest residual (not a floor problem):** the 196k `recordSpend` stipend is tight for a first-op window settlement — it fits in production ONLY because `handleOps` warms the slots. If a future change adds cold slots to `recordSpend`'s path, first-op window settlements could fail closed (`SpendRecordFailed`, CH-14/CH-15 class: the funding ledger is still written, only the quota ledgers miss one op, bounded by one `maxSpendPerTx` per failed record). If that ever bites, the fix is the `recordSpend` stipend, not the 650k floor.

---

## Cross-checks (my runs)

| Check | Command | Result |
|---|---|---|
| R-23 measurement | `forge test --match-test test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney -vv` | 1 passed; victim 382,607 gas, tx 522,413 gas, net −139,806 gwei |
| Brick detector | `forge test --match-contract Phase8511BrickDetectorTest` | 6 passed, 0 failed |
| CH-48 suite | `forge test --match-contract Phase8513Sergeant1CH48Test -vv` | 8 passed, 0 failed; honest 626,543, burning-defender 649,123, burning-registry 647,172 |
| S1 8517 file (re-run) | `forge test --match-contract Phase8517Sergeant1Test -vv` | 10 passed, 0 failed; window forge-direct honest 671,024, burning-defender 688,393 |
| Real-EP W1 trace | `forge test --match-test test_8515_realEP_windowFirstOp_postOpIsolated -vvvv` | postOp consumed 447,473; recordSpend 160,077, records land |
| My harness, mock | `forge test --match-contract Phase8517Sergeant2Test -vv` | 9 passed (5 pause/cancel, 1 withdrawal floor, 2 warm postOp, 1 recordSpend probe) |
| My harness, real EP | `forge test --match-contract Phase8517Sergeant2RealEPTest -vv` | 2 passed (residue settle-drain, gas progression) |
| SDK vitest | `cd sdk && npx vitest run` | 142 passed, 0 failed, 11 files |
| Full suite (with S1's tests, before my cleanup) | `forge test` (background, after `forge clean`) | 830 passed, 0 failed, 2 skipped, 62 suites (= 816 base + S1's 14) |
| Full suite (final, my harness deleted) | `forge test` | **830 passed, 0 failed, 2 skipped, 62 suites** (= 816 base + S1's 14 tests; my harness deleted before the run) — exit 0 |
| Contract sizes | `forge build --sizes` | Paymaster **24,562 B (14 B margin)**, lib 20,846 B, registry 16,937 B — exact match with the Closer 14 claims |

## Final verification

- **Final full suite** (my harness deleted, S1's file present): `forge test` → **830 passed, 0 failed, 2 skipped (832 total), 62 suites, exit 0**. Decomposition: 816 base + 14 from the sibling's `Phase8517Sergeant1.t.sol` (10 + 3 + 1 across its three contracts). The 2 skips are the live-gate skips in `NetworkSafetyGateRpc.t.sol` (live tests prohibited in this phase). An earlier background run after `forge clean` gave the identical 830/0/2.
- **Contract sizes** (`forge build --sizes`, my run): GasPassPaymaster **24,562 B (14 B margin to EIP-170)**, GasPassPaymasterLib 20,846 B, GasPassRegistry 16,937 B, GasPassNFT 7,716 B, GasStreamController 5,694 B, SelfDefendingController 10,893 B, SponsorshipReservation 11,154 B, TrustRegistry 6,253 B — all matching the claimed values.
- **Working tree after cleanup:** `git status --short` shows only the three untracked Closer 15 sergeant reports (`PHASE_8_5_17_S1/S2/S3_REPORT.md`). My harness is deleted from `tests/regression/`; its durable copy is at `~/workspace/8517-backup/s2/Phase8517Sergeant2.t.sol`. Nothing else was modified.

## Remaining risks (in my scope)

1. **R-23 pause-drain is Critical and OPEN** (§(b)): the pause primitive is live in both orderings; the cancel half has no on-chain fix consistent with R-1. Per-episode bound is sound; cumulative loss across rebaselines is not bounded; fee asymmetry above ~36.5% flips the economics.
2. **Exact-zero is not proven impossible in general.** Factoring proves it was impossible from Closer 14's reached remainder via either configuration, and my independent attempt also failed — but a different path could reach a different remainder. This is the single open term for D-13.
3. **Paymaster size margin is 14 B** (24,562 / 24,576, per Closer 14 — re-measured in §Final verification). Any future paymaster change (including a pause-check fix for R-23) risks an EIP-170 breach.
4. **`recordSpend` stipend (196k) is tight for first-op window settlements** (§(d) D4): fits in production only via `handleOps` warming; a future cold-slot addition could make first-op window settlements fail closed (CH-14/CH-15 class).
5. **F-S1-1 direct deposits remain the masking fuel** (permissionless; sub-δ deposits pass check 2b). The masking interleave depends on them. Accepted residual under option (a) as a DEFAULT — unchanged by this audit.
6. **Cancel-via-helper-contract:** the in-`handleOps` cancel path is blocked by the target denylist, but an *allowlisted* helper contract calling `cancelStream` would open it — a sponsor-trust-boundary decision, not a code defect.

## Appendix — reproduction commands

```bash
export PATH="$HOME/.foundry/bin:$PATH"
cd ~/workspace/pharos-gaspass
git rev-parse HEAD  # 110c7b9ad1e5e45f88c64f124afb2682085aca17
# My harness (durable copy; copy to tests/regression/ to re-run, then delete):
#   ~/workspace/8517-backup/s2/Phase8517Sergeant2.t.sol
forge test --match-contract Phase8517Sergeant2Test -vv
forge test --match-contract Phase8517Sergeant2RealEPTest -vv
# Targeted re-runs:
forge test --match-contract Phase8511BrickDetectorTest
forge test --match-test test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney -vv
forge test --match-contract Phase8513Sergeant1CH48Test -vv
forge test --match-contract Phase8517Sergeant1Test -vv
# Full suite + sizes + SDK:
forge test
forge build --sizes
cd sdk && npx vitest run
# Residue factoring (Python):
#   r_mine = 1022250000000000; r_c4 = 1783651994628895
#   sympy.factorint + divisors in [100k, 1.17M]; progression check in §A3
```
