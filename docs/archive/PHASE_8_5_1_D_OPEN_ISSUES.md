# Phase 8.5.1-D — Escrow Design Consistency Audit: Open Issues (Sergeant 3)

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** DESIGN ONLY, read-only verification. No contract, SDK, script, or test was modified. No transaction was broadcast, no PHRS was spent, no private key was used, nothing was committed.
- **Scope of this audit (Sergeant 3 of 3):** P1 gas / postOp floor reconciliation, LOW-1 backstop + monitor liveness, cross-document consistency, open-issues list.
- **Design under audit:** Option A-P (paymaster-local collateral ledger), commit `2217b3a` ("Phase 8.5.1: escrow design analysis — MED-1 remediation design"). Baseline HEAD for line references: `3dc597a` (design docs claim `3dc597a`; `git log` confirms `2217b3a` sits on top of `3dc597a`).
- **Documents audited:** `PHASE_8_5_1_ESCROW_DESIGN.md`, `PHASE_8_5_1_OPTIONS_COMPARISON.md`, `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md`, `PHASE_8_5_1_IMPLEMENTATION_PLAN.md`, `PHASE_8_5_1_OPEN_BLOCKERS.md`, plus `PHASE_8_5_REAUDIT_FINDINGS.md` (NEW-LOW-1, NEW-INFO-1–4, INFO-1, NEW-2), `PHASE_8_5_REAUDIT.md`, `PHASE_8_5_REAUDIT_VERDICT.md`, `docs/GAS_REPORT.md` (§12, §12.5), `tests/gas/GasProfilesPhase84.t.sol`, `tests/gas/ReservationGas.t.sol`, and the live code they cite (`contracts/GasPassPaymaster.sol`, `contracts/GasPassRegistry.sol`, `contracts/SelfDefendingController.sol`, `contracts/SponsorshipReservation.sol`, `scripts/ConfigureGasPass.s.sol`, `scripts/FundPaymaster.s.sol`, `scripts/VerifyDeployment.s.sol`).
- **Canonical convention (used throughout):** floor-relative headroom `% = (floor − measured) / floor`. Verified by recomputation (Python) in this pass; every percentage below was recomputed, not copied.

## 1. Gas / postOp floor reconciliation

### 1.1 Measured baselines (verified against `docs/GAS_REPORT.md` §12 and the test suite)

| Path | Measured gas | Source |
|---|---|---|
| postOp binding worst case, `opReverted` mode (entitlement + stream split + reservation settle + defender reporting) | **590,104** | `docs/GAS_REPORT.md:314`; `tests/gas/GasProfilesPhase84.t.sol:255` (`test_p84_postOp_worstCase_opReverted`) |
| postOp worst valid path, `opSucceeded` (checkpointed) | 560,325 | `docs/GAS_REPORT.md:313` |
| postOp tripwire + `opReverted` | 565,984 | `docs/GAS_REPORT.md:315` |
| postOp settle-revert (`opSucceeded` mode only) | 477,488 | `docs/GAS_REPORT.md:316`; `tests/gas/GasProfilesPhase84.t.sol:326` (test 12) |
| Combined settle-revert + tripwire + `opReverted` (test-13 pattern) | **489,646** | Probe only — see §1.5 |
| Validation worst-case valid path | **263,370** | `docs/GAS_REPORT.md:312` (see §1.4 — the design docs cite 246,683, which is wrong for this row) |
| `reserve()` standalone, cold first reserve | 365,409 | `tests/gas/ReservationGas.t.sol:87–91` (see §1.6 — bound is 400k, not the 300k validation floor) |
| Current floors | validation 300,000; postOp 650,000 | `contracts/GasPassPaymaster.sol:428` (`VALIDATION_GAS_FLOOR`), `:471` (`POST_OP_GAS_FLOOR`) |

The gas suite currently has **13 test functions** (`tests/gas/GasProfilesPhase84.t.sol`, `grep -c "function test_"` = 13; tests at `:127, :134, :143, :151, :159, :170, :183, :195, :206, :226, :255, :288, :326`), so `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §2's expectation of **14/14 after adding test 13 is consistent** (13 + 1). No contradiction there.

### 1.2 Floor reconciliation, step by step (canonical formula)

Formula: `headroom % = (floor − measured) / floor`. Requirement: **≥ 10%** (project's own bar, Phase 8.4).

**Baseline (no escrow debit), binding path 590,104:**

| Floor | Computation | Headroom | ≥ 10%? |
|---|---|---|---|
| 650,000 | (650,000 − 590,104) / 650,000 = 59,896 / 650,000 | **9.21%** | **NO** |
| 700,000 | (700,000 − 590,104) / 700,000 = 109,896 / 700,000 | **15.70%** | YES |

Both figures agree with `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b and with `PHASE_8_5_REAUDIT_FINDINGS.md` §NEW-LOW-1 (root cause, `:60–64`). The 18.6% figure is measured-relative (109,896 / 590,104 = 18.62%) and must never be labelled floor-relative — see contradiction X8 (§3).

**With the design's own escrow-debit estimate (Option A-P, paymaster-local, +7–12k — `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4, `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8):**

| Debit added | Combined measured | 650k floor: headroom | ≥ 10%? | 700k floor: headroom | ≥ 10%? |
|---|---|---|---|---|---|
| +7,000 | 597,104 | 52,896 / 650,000 = **8.14%** | NO | 102,896 / 700,000 = **14.70%** | YES |
| +10,000 | 600,104 | 49,896 / 650,000 = **7.68%** | NO | 99,896 / 700,000 = **14.27%** | YES |
| +12,000 | 602,104 | 47,896 / 650,000 = **7.37%** | NO | 97,896 / 700,000 = **13.99%** | YES |

**With the corrected two-write estimate (see §1.3 — `_debitEscrow` writes two slots, not one):**

| Debit added | Combined measured | 650k floor | ≥ 10%? | 700k floor | ≥ 10%? |
|---|---|---|---|---|---|
| +14,200 (two cold SSTOREs, no event) | 604,304 | 45,696 / 650,000 = **7.03%** | NO | 95,696 / 700,000 = **13.67%** | YES |
| +16,000 (two writes + event, live) | 606,104 | 43,896 / 650,000 = **6.75%** | NO | 93,896 / 700,000 = **13.41%** | YES |
| +18,000 (two cold SSTOREs + event) | 608,104 | 41,896 / 650,000 = **6.45%** | NO | 91,896 / 700,000 = **13.13%** | YES |

**For comparison, standalone-escrow-contract debit (+25–40k, `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8) — not the design under audit, shown only to bound the fallback:**

| Debit added | Combined measured | 650k floor | ≥ 10%? | 700k floor | ≥ 10%? |
|---|---|---|---|---|---|
| +25,000 | 615,104 | 34,896 / 650,000 = **5.37%** | NO | 84,896 / 700,000 = **12.13%** | YES |
| +30,000 | 620,104 | 29,896 / 650,000 = **4.60%** | NO | 79,896 / 700,000 = **11.41%** | YES |
| +40,000 | 630,104 | 19,896 / 650,000 = **3.06%** | NO | 69,896 / 700,000 = **9.99%** | **NO (marginal)** |

### 1.3 The +7–12k estimate undercounts the specified writes (finding)

`PHASE_8_5_1_ESCROW_DESIGN.md` §0.2 specifies `_debitEscrow` as doing **two** storage writes:

> `escrowSpent[policyId] += settledCost; totalEscrowOutstanding -= settledCost`

But §0.4 prices it as "~1 cold SSTORE update (~7k: cold access 2,100 + SSTORE 5,000 for a nonzero→nonzero slot) + optional event (~2–4k)", and `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8 likewise prices A-P postOp as "+1 storage write (balance update) + optional event ≈ +7,000–12,000 gas". Both price **one** write; the specification requires **two**.

Correct accounting (EIP-2929/2200: cold slot access 2,100; SSTORE nonzero→nonzero 5,000; warm access 100):

- **As measured by the gas suite** (`tests/gas/GasProfilesPhase84.t.sol:92`, `_measurePostOp` is a standalone pranked call, so all slots are cold): 2 × (2,100 + 5,000) = **14,200**, plus event ~2–4k → **~16–18k**.
- **Live in `handleOps`**: validation reads `escrowFunded` / `escrowSpent` / `escrowWithdrawn` (for `escrowAvailable`, `PHASE_8_5_1_ESCROW_DESIGN.md` §0.2), so the `escrowSpent` slot is warm in `postOp` (5,000 + 100 = 5,100), but `totalEscrowOutstanding` is never read in validation, so it stays cold (2,100 + 5,000 = 7,100) → **~12,200**, plus event ~2–4k → **~14–16k**.

Either way the +7–12k range is understated by ~2–6k once the event the design recommends emitting (`EscrowDebited`, §0.2: "recommend emitting it, cost ~2k gas") is included. **The verdict is robust to this correction** (700k still clears ≥10% at +18k: 13.13%; 650k still fails at +7k: 8.14%), but the design's arithmetic must be corrected before implementation, and gate G-8 (`PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §1, I-4) must measure the real debit rather than trust either estimate.

### 1.4 Validation worst case is 263,370, not 246,683 (finding)

`PHASE_8_5_1_ESCROW_DESIGN.md` §0.4 and `PHASE_8_5_1_OPTIONS_COMPARISON.md` §0.5 both state:

> "combined worst valid validation path 246,683 gas (GAS_REPORT §12) → ~53,000 headroom"

The `docs/GAS_REPORT.md` §12 table (`:312`) states the validate worst-case valid path as **263,370** gas (floor 300,000, headroom 36,630, ratio 1.14×). The 246,683 figure appears only in the §12 F-GAS-1 narrative (`docs/GAS_REPORT.md:364`: "the same op validates at 246,683 gas (< 300k)") — it is the op from the old 500k-floor incident, **not** the worst-case valid validation path. `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b correctly uses 263,370 (12.21% floor-relative). The two design docs understate worst-case validation by **16,687 gas** and overstate its headroom by the same amount.

Corrected validation budget with the escrow check (+~5k, `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4): 263,370 + 5,000 = 268,370 → headroom 31,630 gas = **10.54% floor-relative**. It still fits the 300,000 floor, but the margin is ~31.6k, not ~53k. (Side note: the design's "~2 cold SLOADs" for the check is also imprecise — `escrowBalance` reads three mappings, `escrowFunded` / `escrowSpent` / `escrowWithdrawn`, plus the `reservedByPolicy` cross-contract read, `PHASE_8_5_1_ESCROW_DESIGN.md` §0.2; the +5k total is still plausible because validation already reads the reservation contract for quota, so the marginal cost is small. See open issue O-9.)

### 1.5 The 489,646 test-13 figure — provenance

The combined settle-revert + tripwire + `opReverted` figure **489,646** is recorded in the repo only as a disposable-copy probe: `PHASE_8_5_REAUDIT.md:111` ("Sergeant 2's probe (disposable `/tmp` copy)"), `PHASE_8_5_REAUDIT_FINDINGS.md:72` ("Sergeant 2's disposable-copy probe"), `PHASE_8_5_REAUDIT_TEST_RESULTS.md:59`. It appears nowhere in `docs/GAS_REPORT.md` or `tests/` (repo-wide grep confirms). `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5i item 1 flags this honestly ("The probe number comes from a disposable `/tmp` copy probe, not from the committed tree"). `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4 and §3(g) item 6 cite it as "489,646 gas measured for the pre-escrow code" **without the provenance qualifier**. Arithmetic on the probe number itself is correct: 650,000 − 489,646 = 160,354; 160,354 / 650,000 = **24.67% floor-relative**; 160,354 / 489,646 = 32.75% measured-relative (the "32.7%" in `PHASE_8_5_REAUDIT.md:111` and `PHASE_8_5_REAUDIT_TEST_RESULTS.md:59` is measured-relative, unlabeled — a further instance of the NEW-LOW-1 convention problem, see §3 X8).

More important than provenance: **the combined variant is not the binding path.** The binding worst case remains plain `opReverted` at 590,104 (`PHASE_8_5_REAUDIT.md:111` states this explicitly; the tripwire early-returns, skipping entitlement re-reads, which is why the combined variant is cheaper). `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4 and §3(g) item 6 direct the implementation phase to re-measure the escrow debit "in the combined worst variant (opReverted + tripwire + settle-revert, the 8.5.1-NEW-1 test-13 pattern)", while `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` gate G-8 correctly directs measurement "on the GasProfilesPhase84 worst path (entitlement + stream split + reservation settle + defender reporting + `opReverted`)" — i.e. the 590,104 path. Measuring only the combined variant would understate the binding case by 100,458 gas. Both paths should be measured; the floor decision must use 590,104. See §3 X3.

### 1.6 The 365,409 reservation-gas figure — category error

`PHASE_8_5_1_ESCROW_DESIGN.md` §0.4 states:

> "`reserve()` gas: the reservation gas test already measures 365,409 ≥ 300,000 (sibling-owned, pre-existing — see CRIT-2 report §7). Adding an escrow check to `reserve()` worsens it; the reserve gas budget must be revisited in the implementation phase."

This compares a standalone `reserve()` transaction's gas to the 300,000 **validation** floor. That comparison is meaningless: `reserve()` is a separate transaction paid by the reserver/user, not part of a UserOp's gas limits. `tests/gas/ReservationGas.t.sol:87–91` states the actual bound:

> "reserve() is the expensive one (cold first-writes …): measured 365,409 cold, hence the 400k bound. … `assertLt(reserveGas, 400_000, "reserve must stay cheap")`"

The real budget for the `reserve()` escrow conjunct is **400,000** (its own assertion), not 300,000. 365,409 is a documented measurement passing under that bound — it is **not** a live assertion failure, which answers the design's own "confirm whether the 365,409 measurement is a live assertion failure or a documented measurement" item: documented measurement, passing. Adding the escrow check to `reserve()` (`contracts/SponsorshipReservation.sol:490`, `reserve()`) consumes headroom against the **400k** bound (34,591 gas of headroom today), and the implementation phase must record the added cost there — not against the validation floor.

### 1.7 Verdict: 650k vs 700k

- **Does 650k clear ≥10% with the escrow debit included? NO.** Under every estimate — the design's own +7–12k (8.14% / 7.37%), the corrected two-write +14–18k (7.03% / 6.45%), and the standalone +25–40k (5.37% / 3.06%) — 650k fails the project's own ≥10% bar on the binding path. It also already fails without the debit (9.21%).
- **Does 700k clear ≥10% with the escrow debit included? YES for Option A-P.** At +7k: 14.70%; at +12k: 13.99%; at corrected +18k: 13.13%. All clear. (For the standalone variant, +40k gives 9.99% — a marginal fail — but the design under audit is A-P, so that bound does not govern this decision.)
- **The "15.70%" claim for 700k is correct only pre-debit.** (700,000 − 590,104) / 700,000 = 109,896 / 700,000 = **15.70%** ✓. With the A-P debit included it is **13.99%** (at +12k) to **14.70%** (at +7k); with the corrected two-write estimate, **13.13–13.67%**. The design docs quote 15.70% without stating it is pre-debit; the post-debit figure must be the one recorded in the implementation report.
- **The options comparison's "~13–14% after a +30k debit" is wrong** (`PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8): (700,000 − 620,104) / 700,000 = 79,896 / 700,000 = **11.41%** floor-relative. 12.88% is the measured-relative figure (79,896 / 620,104) — i.e. the doc slipped back into the measured-relative convention in that one parenthetical, despite the canonical floor-relative convention it adopts elsewhere. See §3 X5.
- **Recommendation (for the coordinator, gate G-2):** raise the floor to **700,000** as part of the MED-1 fix pass. 650k fails the project's own bar before the escrow debit is even added, and the debit only widens the gap. The alternative — keep 650k and formally retire/lower the ≥10% bar with a recorded decision — is the only honest way to keep 650k. Do not keep 650k while claiming the bar is cleared. This matches `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §0 gate G-2's recommendation and §5b-b3's weighing. Note the 700k coordinated change is the 19-point constant list in `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b-b3 (contract `contracts/GasPassPaymaster.sol:471`, SDK `sdk/src/config.ts:74`, harness, gas tests, dashboard, docs) — and the escrow tests' `WORST = 0.00117 ether` funding figures (`PHASE_8_5_1_ESCROW_DESIGN.md` §3(b) et al.) must be re-derived to 0.00122 ether if the floor rises (see §3 X16).

## 2. Backstop / monitor-liveness review

Verified against the live code: `contracts/SelfDefendingController.sol`, `scripts/ConfigureGasPass.s.sol`, `scripts/FundPaymaster.s.sol`, `scripts/VerifyDeployment.s.sol`.

### 2.1 Rules R1–R8 against the real code — mostly sound, with four enforceability gaps

**Confirmed true in the code (the gap the design closes is real):**

- All three defender values default to 0 = disabled: `contracts/SelfDefendingController.sol:193–198` (`globalSpendCap`, `spendRateThreshold`, `spendRateWindow`); header `:140–143`. ✓
- `evaluateAndTrip()` is permissionless but **nothing in the system calls it**: repo-wide grep finds callers only in tests (`tests/regression/PolicyAllowlist.t.sol`, `tests/unit/SelfDefendingController.t.sol`) plus generated ABIs and script comments. ✓
- `setSpendRateWindow` has **no bounds check**: `contracts/SelfDefendingController.sol:662–665` (admin-only, assigns any value). A window > 1 day makes every `evaluateAndTrip()` call revert, because `getSpendRate` reverts `WindowTooLong` (`contracts/SelfDefendingController.sol:591–593`, `MAX_RATE_WINDOW = 1 days` at `:184`). ✓
- `_defenderSettings` warns only and continues: `scripts/ConfigureGasPass.s.sol:352–391` (function starts at `:352`, not `:356` — see §3 X10). ✓
- `_preChecks` does no deposit/backstop read: `scripts/ConfigureGasPass.s.sol:266–330` (code + role checks only). ✓
- `_policyStep` allowlist branch has no backstop gate: `scripts/ConfigureGasPass.s.sol:415–460` (`paymaster.setPolicyAllowed(policyId, true)` at `:440`). ✓
- `FundPaymaster` has no defender-backstop check anywhere (grep for `defender`/`Defender` in `scripts/FundPaymaster.s.sol` returns nothing; it funds via `depositToEntryPoint` and verifies only the deposit increase). ✓ — the sequencing hole in `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.2 is confirmed.
- `VerifyDeployment` has no backstop assertions (grep: only wiring/role checks, `scripts/VerifyDeployment.s.sol:208, :224–246`). ✓
- `checkGlobalCaps` is cumulative via the registry total: `contracts/SelfDefendingController.sol:470–474` (`registry.getTotalSpent() + worstCaseCost <= globalSpendCap`; 0 = pass). ✓
- `pauseAll()` (`contracts/SelfDefendingController.sol:493`, guardian-or-admin) and `tripCircuitBreaker(string)` (`:517`, guardian-or-admin, reverts if already tripped at `:526` area) exist with the signatures the design cites. `pauseAll` reverts if already paused (OpenZeppelin Pausable). ✓

**Gap 1 — R1 rule (2) / R6 depend on an env var Configure never reads (P1).** The "funded deployment" definition (`PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.1) treats a run as funded if "env `GASPASS_FUND_AMOUNT_WEI` is set and > 0". `scripts/ConfigureGasPass.s.sol` never reads that env var (repo-wide grep: the only reader is `scripts/FundPaymaster.s.sol`, header comment `:42`). R6's `depositKnown = liveDeposit + plannedFund` likewise needs a new env read plus a live `entryPoint.balanceOf(paymaster)` read in `_preChecks`. The definition is enforceable only after adding both reads; as written it presents a not-yet-existing input as checkable. The fix is small (add the read), but it must be listed as implementation work, not assumed present.

**Gap 2 — "reverts before any broadcast" requires hoisting, not just editing `_defenderSettings` (P2).** The design (§1.1) says a funded run with a missing/invalid backstop "reverts before any broadcast (all checks in `_preChecks` / at the top of `_defenderSettings`, before `vm.startBroadcast()`)". But `run()` calls `_defenderSettings` **after** `vm.startBroadcast()` (`scripts/ConfigureGasPass.s.sol`: `vm.startBroadcast(); _wire(cfg); _defenderSettings(cfg); _policyStep(...);` ). If the checks stay inside `_defenderSettings`, the revert happens after broadcast started and after `_wire` transactions (e.g. `setEntitlementToken`, `setReservation`) were already sent — though still before the allowlist step, since `_defenderSettings` precedes `_policyStep`. "Before any broadcast" is achievable only by hoisting the validation into `_preChecks` (called before broadcast, `:221`) — which is implementable (`_preChecks` is `internal view` and can read env vars and on-chain state in a forge script) — but the design's phrasing ("at the top of `_defenderSettings`, before `vm.startBroadcast()`") is self-contradictory as written and must be corrected to "in `_preChecks`".

**Gap 3 — R6 blocks the normal Configure-before-Fund sequence unless the fund amount is pre-declared (P2).** R6 reverts when `depositKnown == 0` on a run funded via rule (3) (allowlist with no live deposit and no planned fund), with the message "fund first or set `GASPASS_FUND_AMOUNT_WEI`". The documented deployment sequence is Configure → Fund. An operator running Configure with `GASPASS_ALLOWLIST_POLICY=1` but without pre-declaring the fund amount will now revert at the allowlist step. That is fail-closed and arguably intended, but it is a **workflow change** the design does not call out: either fund before Configure, or always pass `GASPASS_FUND_AMOUNT_WEI` to Configure. The runbook must be updated to sequence this, or R6 will surprise operators. Note the two gates compose correctly if the amounts agree (FundPaymaster's gate checks `globalSpendCap ≤ depositAfter`, catching a smaller-than-declared actual fund).

**Gap 4 — R7 + R2 are jointly unsatisfiable for tiny caps (P2, edge case).** R7 requires `threshold ≤ cap / window` (integer division); R2 requires `threshold > 0`. If `cap < window` (e.g. cap = 1,000 wei, window = 3,600), then `cap / window = 0` and no valid threshold exists — a funded deployment can never configure. Practically irrelevant at ether-scale caps, but the rules as written have no floor on `cap`; add one (or state the degenerate case explicitly).

### 2.2 The derived threshold does not do what §2 claims — the rate trip is unreachable for base-only spend (P1)

This is the most significant backstop finding. `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §2 derives `cap = depositKnown`, `window = 3600`, `threshold = cap / window`, and claims:

- Worked example: "A drain spending the full 100 ether within one hour reads as 100/3600 = threshold — **trips** (strictly greater-than comparison in `evaluateAndTrip`: `getSpendRate(window) > spendRateThreshold`, so the trip fires once trailing-window spend *exceeds* cap)."
- Claim (ii): "a burst-then-quiet pattern **trips the rate even though the cap has not yet been reached**."

Both claims fail for base-only spend, because of an accounting split the design never mentions:

- `checkGlobalCaps` (`contracts/SelfDefendingController.sol:470–474`) reads the **registry** total: `registry.getTotalSpent() + worstCaseCost <= globalSpendCap`.
- The registry total counts **base portions only**: `recordSpend` (`contracts/GasPassRegistry.sol:755–761`) increments `_totalSpent` by `amount` = `basePortion`; `recordStreamDailySpend` (`:794–800`) adds the stream portion **only to the daily bucket** and explicitly does **not** touch `_totalSpent` / policy / user totals.
- The defender's spend buckets count **full settled cost**: `postOp` calls `defender.recordSpend(policyId, user, settledCost)` (`contracts/GasPassPaymaster.sol`, defender-reporting block, after the reservation settle), and `recordSpend` (`contracts/SelfDefendingController.sol:484–488`) adds `amount` to both `_totalSpent` and `_spendPerMinute`.

Consequences, verified by reading the code:

1. For a **base-only** drain (no streams), defender window-spend ≤ registry total < cap at all times (each admitted op requires `registryTotal + worstCaseCost ≤ cap`, and `settledCost ≤ worstCaseCost`). Therefore `getSpendRate(window) = windowSpend / window ≤ cap / window = threshold`, and the strict `>` in `evaluateAndTrip` (`contracts/SelfDefendingController.sol:565–572`) **never fires**. The worked example is wrong at the boundary: spending *exactly* the full 100 ether gives rate == threshold exactly, and `>` is false — no trip. The trip needs spend **strictly above** cap, which the cap itself forbids for base-only spend.
2. The trip is reachable only via (a) **stream-backed spend** — stream portions bypass the registry total, so defender window-spend can exceed cap while the registry total stays under it — or (b) the **validation-vs-inclusion concurrency race** (N ops validated against the same registry-total snapshot, each admitted, then all settling). The design never states this dependence.
3. The proposed test `test_backstop_derivedValuesTripOnFullDepositDrainInOneWindow` (§2, and `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` Phase III-5) asserts "the trip fires while `totalSpent < cap`, i.e. the breaker halts the *last* op(s)". **As specified, this test is unpassable for a base-only drain** — its pass condition requires stream-backed spend (or the race), which the test spec does not state. The test must be specified with a stream-backed drain, or the claim must be downgraded.
4. The same split falsifies §3.3 step 1's claim that "Total lifetime spend can never exceed `globalSpendCap` (= deposit)". The cap bounds total lifetime **base** spend only. A fully stream-backed drain has `basePortion ≈ 0`, so the registry total never grows and the cap never binds, while settled spend grows with stream accrual. The worst case with a dead monitor is therefore **not** "a drain up to the cap" — it is a drain up to total stream accrual, unbounded by the cap. (Stream accrual is itself bounded by time × rate, and the daily limit bounds stream spend per day via `_dailySpent`, which `recordStreamDailySpend` does update — but the global cap does not bound it.) The backstop design must be corrected to say the cap bounds base-portion spend, and the monitor-down worst case must be restated.

Note the rounding discussion in §2 (integer division rounds the threshold down; `getSpendRate` rounds down) is correct as far as it goes, but it is second-order: the dominant effect is the structural unreachability above, not rounding slop.

### 2.3 Tier 1 / Tier 2 monitor liveness — sound, with three gaps

**Tier 1 (interim, tx scanning) is sound as specified but weak in exactly the ways the design admits:** it proves the monitor ran (a tx from the monitor address with `evaluateAndTrip` calldata landed), not the outcome; it needs an archive-capable RPC or indexer; a reorg can orphan the latest heartbeat tx (mitigated by 1–2 confirmations). No contradiction found; the design states these limits honestly.

**Tier 2 (heartbeat slot + event) is the robust design, with two unspecified details:**

- **Heartbeat placement vs the early return (P2).** `evaluateAndTrip` returns `false` immediately if the breaker is already tripped (`contracts/SelfDefendingController.sol:566`: `if (_circuitBreakerTripped) return false;`). The design (§3.2) says the slot is "updated on **every** `evaluateAndTrip()` call (including no-trip returns)". If the implementation places the update after that early return, heartbeat updates **stop exactly when the breaker trips** — the monitor then looks stale precisely in the state where liveness matters most. The design must specify the write precedes the early return (or that the checker treats "breaker tripped" as a distinct live state, readable directly from the breaker flag).
- **Who holds the halt authority (P2).** §3.3 step 3 requires the on-call to "manually halt sponsorship (`defender.pauseAll()` by guardian/admin, or `tripCircuitBreaker("monitor stale")`) within one hour". Both functions are guardian-or-admin-gated (`contracts/SelfDefendingController.sol:493–503, :517–525`). The design never states who holds `GUARDIAN_ROLE` in deployment, or whether the on-call rotation holds it. If the on-call is not guardian/admin, the manual halt is not executable. Also, `pauseAll` reverts if already paused and `tripCircuitBreaker` reverts if already tripped (`CircuitBreakerAlreadyTripped`) — the runbook must treat "already halted" as success, not as a failed halt step.

**Dead-man's switch: it only pages; it does not halt (answer to the task's question).** The design states this honestly (§3.3: "there is **no automatic on-chain halt** when the monitor stops — the contracts cannot detect the monitor's absence"). The fail-closed behaviour is: (i) the global cap still binds (with the §2.2 correction: it binds base-portion spend only); (ii) the rate trip is the only lost layer; (iii) a **procedural** rule requires the on-call to restore the monitor or manually halt within one hour of PAGE. The gap is latency: a burst drain can empty the deposit in minutes, while the manual halt is allowed up to an hour and the PAGE itself fires only after a full window (3,600 s) of staleness. The design's own §2 notes a near-total drain within one window is the trip's trigger condition — so by the time the dead-man's switch pages, the drain it exists to catch may already be complete. This is a design limitation, not a contradiction, but it must be recorded as an open issue (O-5): the dead-man's switch is a **detection** mechanism with a manual response, not a **prevention** mechanism, and its response latency exceeds the drain timescale it guards against.

**Cadence vs window (P2).** §3.1 recommends cadence 300 s (max 600 s). §1.3 reasons a window must be "at least 2× cadence" and calls 600 s "the practical floor". But R3 permits any window in [60, 86400], including 60 s — **below the cadence** — where the monitor may never observe a full window and the trip could be missed entirely. R3's lower bound contradicts §1.3's own reasoning; either raise R3's lower bound to 600 or state that windows below 600 s require a proportionally faster cadence. See §3 X13.

### 2.4 Backstop verdict

The R1–R8 rules are implementable and correctly targeted at the confirmed gap (warn-and-continue script, defaults OFF, `evaluateAndTrip` never called). The design is honest that the backstop "bounds blast radius; it does NOT isolate collateral" (`PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §0, §4) — that framing is correct and consistent with `PHASE_8_5_1_OPTIONS_COMPARISON.md` §4.4. But the design overstates what the derived values achieve in §2 (trip reachability, cap as a total-spend bound) because it never accounts for the base/stream accounting split between the registry total and the defender buckets. That split must be corrected before the backstop is implemented, because it changes both the test that proves the derivation and the monitor-down worst case. The "funded deployment" definition is enforceable with two small additions (deposit read in `_preChecks`, new `GASPASS_FUND_AMOUNT_WEI` read in Configure); the dead-man's switch pages only and halts only by manual guardian/admin action within an hour.

## 3. Cross-document contradiction list

Every item cites both sides. Severities are assigned in §4; this section records the contradictions themselves.

### X1 — Worst-case validation gas: 246,683 vs 263,370 (P1)

- **Side A:** `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4 and `PHASE_8_5_1_OPTIONS_COMPARISON.md` §0.5: "combined worst valid validation path 246,683 gas (GAS_REPORT §12) → ~53,000 headroom".
- **Side B:** `docs/GAS_REPORT.md:312` (§12 table): validate worst-case valid path **263,370** gas, headroom 36,630; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b table: 263,370, 12.21% floor-relative.
- **Resolution:** Side B is correct. 246,683 is the F-GAS-1 incident op (`docs/GAS_REPORT.md:364`), not the worst-case valid path. The design docs understate worst validation by 16,687 gas. Corrected escrow-check budget: 268,370 gas, 31,630 headroom (10.54%). See §1.4.

### X2 — 489,646 figure cited without probe provenance (P2)

- **Side A:** `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4 and §3(g) item 6: "489,646 gas measured for the pre-escrow code" (no qualifier).
- **Side B:** `PHASE_8_5_REAUDIT.md:111`, `PHASE_8_5_REAUDIT_FINDINGS.md:72`, `PHASE_8_5_REAUDIT_TEST_RESULTS.md:59`: "Sergeant 2's disposable-copy probe"; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5i item 1: "The probe number comes from a disposable `/tmp` copy probe, not from the committed tree."
- **Resolution:** Side B is the accurate provenance. The number is recorded in the repo (three re-audit files), so it is not unrecorded — but the escrow design drops the qualifier, and the figure appears nowhere in `docs/GAS_REPORT.md` or `tests/`. The committed-tree run of test 13 is the confirmation step; until then 489,646 is an expected value, not a measurement of the committed tree.

### X3 — Which path the escrow debit must be measured on (P1)

- **Side A:** `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4 and §3(g) item 6: re-measure the escrow debit "in the combined worst variant (opReverted + tripwire + settle-revert, the 8.5.1-NEW-1 test-13 pattern)" (489,646 path).
- **Side B:** `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` gate G-8 (§1): measure "on the GasProfilesPhase84 worst path (entitlement + stream split + reservation settle + defender reporting + `opReverted`)" (590,104 path).
- **Resolution:** Side B governs the floor decision. The combined variant is 100,458 gas cheaper than the binding path (the tripwire early-returns, skipping entitlement re-reads — `PHASE_8_5_REAUDIT.md:111`). Measuring only the combined variant would understate the binding case. Both paths should be measured; the floor verdict must use 590,104.

### X4 — Escrow debit write count: 1 priced vs 2 specified (P1)

- **Side A (spec):** `PHASE_8_5_1_ESCROW_DESIGN.md` §0.2, `_debitEscrow`: "`escrowSpent[policyId] += settledCost; totalEscrowOutstanding -= settledCost`" — two storage writes.
- **Side B (costing):** `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4: "~1 cold SSTORE update (~7k) + optional event (~2–4k)"; `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8: "postOp +1 storage write (balance update) + optional event ≈ +7,000–12,000 gas".
- **Resolution:** The costing undercounts the spec by one write. Corrected: ~14,200 (both cold, as measured) or ~12,200 (live, one warm) + event ~2–4k → **~14–18k**. Verdict unchanged (700k still clears, 650k still fails), but G-8 must measure the real debit. See §1.3.

### X5 — "~13–14% after a +30k debit" is wrong; convention slip (P2)

- **Side A:** `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8: "the floor would then have to rise to 700,000 (the NEW-LOW-1 option, 15.70% floor-relative headroom over 590,104 before the escrow debit, ~13–14% after a +30k debit)".
- **Side B (recomputed):** (700,000 − 620,104) / 700,000 = 79,896 / 700,000 = **11.41%** floor-relative. 12.88% is measured-relative (79,896 / 620,104).
- **Resolution:** Side B is correct. The "~13–14%" figure is either measured-relative (~12.9%) or the +10k A-P figure (14.27%), not the +30k floor-relative figure. This is a NEW-LOW-1 convention slip inside the document that corrects the convention elsewhere. The §5 table in the same document ("a +30k debit leaves ~4.6%" at 650k) is correct: (650,000 − 620,104) / 650,000 = 4.60%.

### X6 — 365,409 reserve gas compared to the wrong floor (P2)

- **Side A:** `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4: "the reservation gas test already measures 365,409 ≥ 300,000".
- **Side B:** `tests/gas/ReservationGas.t.sol:87–91`: 365,409 is the cold first `reserve()` call, bounded by `assertLt(reserveGas, 400_000, "reserve must stay cheap")`; the comment states `reserve()` is "NOT part of the UserOp's gas limits and NOT charged to the sponsor".
- **Resolution:** Side B governs. The 300k comparison is a category error; the real budget is 400k (34,591 headroom). 365,409 is a documented passing measurement, not an assertion failure. See §1.6.

### X7 — Derived-threshold trip claims vs the base/stream accounting split (P0/P1)

- **Side A:** `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §2: a full-deposit drain within one hour "reads as 100/3600 = threshold — trips"; claim (ii) "a burst-then-quiet pattern trips the rate even though the cap has not yet been reached"; §3.3 step 1: "Total lifetime spend can never exceed `globalSpendCap` (= deposit)"; proposed test `test_backstop_derivedValuesTripOnFullDepositDrainInOneWindow` (§2, `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` Phase III-5): "the trip fires while `totalSpent < cap`".
- **Side B (code):** `checkGlobalCaps` (`contracts/SelfDefendingController.sol:470–474`) reads `registry.getTotalSpent()`; registry `_totalSpent` counts base portions only (`contracts/GasPassRegistry.sol:755–761`, `:794–800` — `recordStreamDailySpend` does not touch it); defender buckets count full `settledCost` (`contracts/SelfDefendingController.sol:484–488`, fed by `postOp`'s `defender.recordSpend(policyId, user, settledCost)`); trip requires strict `>` (`contracts/SelfDefendingController.sol:565–572`).
- **Resolution:** Side B governs. For base-only spend, window-spend ≤ registry total < cap ⟹ rate ≤ threshold ⟹ the trip never fires, and exactly-cap spend gives rate == threshold, which does not trip under strict `>`. The trip is reachable only via stream-backed spend or the concurrency race, and the cap bounds base-portion spend only, not total settled spend. The proposed test is unpassable for a base-only drain as specified. See §2.2. Severity P0 for the test specification (it will fail as written for the natural base-only construction) and P1 for the design's §2/§3.3 claims.

### X8 — "18.6% floor-relative" survives in the re-audit records, and the implementation plan's correction list misses it (P1)

- **Side A:** `PHASE_8_5_REAUDIT_FINDINGS.md:66` (NEW-LOW-1 remediation): "would restore ~18.6% floor-relative headroom"; `PHASE_8_5_REAUDIT_VERDICT.md:36`: "would restore ~18.6% floor-relative headroom". 18.62% is measured-relative (109,896 / 590,104); floor-relative is 15.70%.
- **Side B:** `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b: "`PHASE_8_5_REAUDIT_FINDINGS.md:63–64` and `PHASE_8_5_REAUDIT_VERDICT.md:22,36` — already correct (state 9.21% / floor-relative). No change."
- **Resolution:** Side B is wrong about those lines. FINDINGS `:63–64` (root cause, 9.21%) are correct, but `:66` (same finding's remediation line) is wrong; VERDICT `:22` (9.21%) is correct, but `:36` is wrong. The §5b correction list must be extended to FINDINGS `:66` and VERDICT `:36` (annotate, as historical records — same principle as §5b's treatment of `PHASE_8_5_REAUDIT.md:113`, whose "18.6%" is unlabeled measured-relative). Related: the "32.7%" headroom figures for the 489,646 probe (`PHASE_8_5_REAUDIT.md:111`, `PHASE_8_5_REAUDIT_TEST_RESULTS.md:59`) are measured-relative (160,354 / 489,646 = 32.75%) and unlabeled; §5b does not list them either.

### X9 — Defender setter line references ":540–559" are wrong (P2)

- **Side A:** `PHASE_8_5_1_ESCROW_DESIGN.md` §6 and `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §5: "`setGlobalSpendCap` / `setSpendRateThreshold` / `setSpendRateWindow` (`:540–559`, admin-only, no bounds check on the window)".
- **Side B (code):** `contracts/SelfDefendingController.sol:540–559` contains `isPaused()` (`:544`) and `isHalted()` (`:553`); the setters are at `:646` (`setGlobalSpendCap`), `:654` (`setSpendRateThreshold`), `:662` (`setSpendRateWindow`), `:671` (`setMaxAttemptsPerWindow`).
- **Resolution:** Correct reference is `:646–670`. The substantive claim (admin-only, no bounds check on the window) is verified true at `:662–665`.

### X10 — `_defenderSettings` line range ":337–339, 356–391" is stale (P2)

- **Side A:** `PHASE_8_5_REAUDIT_FINDINGS.md` §8.5.1-LOW-1 and §8.5.1-NEW-3, and `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` header: `scripts/ConfigureGasPass.s.sol:337–339, 356–391`.
- **Side B (code):** `scripts/ConfigureGasPass.s.sol:352` is `function _defenderSettings`; the NatSpec runs `:336–351`; the body runs `:352–~391`.
- **Resolution:** The cited range is approximately right (as `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5h already notes: "the function starts 4 lines earlier than :356"), but the function start is `:352`, not `:356`. Minor; correct the citation to `:336–391` (NatSpec + body) or `:352–391` (body).

### X11 — Invariant (e) "exact" closure vs the R6 stored-epoch staleness residual (P1)

- **Side A:** `PHASE_8_5_1_ESCROW_DESIGN.md` §3(e): "For policies with `requiresReservation == true`, N concurrent UserOps … can never settle for more in total than the policy's funded escrow" and "Mandatory reservation closes the race exactly (D-1)".
- **Side B:** Same document §6: "`reservedForExcluding` (own-reservation exclusion, stored-hour-epoch staleness ≤ 1 × maxSpendPerTx)"; `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.5: "Residual: the R6 stored-epoch staleness (≤ 1 × `maxSpendPerTx`)".
- **Resolution:** The "exact" claim is overstated. The reservation layer's own exclusion read carries a ≤ 1 × `maxSpendPerTx` staleness, so invariant (e)'s exact form holds only up to that residual — the same residual the options comparison states and the escrow design acknowledges in §6 but omits from the §3(e) proof sketch. Downgrade (e)'s exact form to "exact up to the R6 staleness residual (≤ 1 × maxSpendPerTx)" or close the staleness in the reservation layer first.

### X12 — I-E2 "holds at every block boundary" vs the accepted double-revert residual (P1)

- **Side A:** `PHASE_8_5_1_ESCROW_DESIGN.md` §4: "I-E2 (deposit covers escrow): `totalEscrowOutstanding ≤ entryPoint.balanceOf(paymaster)` … hold at every block boundary and should be asserted by a Foundry invariant test".
- **Side B:** Same document §3(g) item 3: a double-reverted `postOp` leaves "the deposit charged" while "escrow was *not* debited, so `totalEscrowOutstanding` overstates the remaining collateral relative to the deposit by that op's cost", with "no on-chain repair path".
- **Resolution:** The two statements cannot both hold. A double-reverted `postOp` breaks I-E2 at a block boundary with no on-chain repair (the design's own admission). The §4 invariant-test specification must carve out the double-revert residual (assert I-E2 modulo reconciled `PostOpReverted` costs) or the invariant test as specified will fail after any double-reverted settlement. The off-chain reconciliation rule in (g) is the correct mitigation, but it belongs in the invariant's statement, not only in the runbook.

### X13 — R3 window lower bound (60 s) vs §1.3's own "practical floor 600 s" (P2)

- **Side A:** `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.2 R3: require `60 ≤ window ≤ 86400`.
- **Side B:** Same document §1.3: "A window must also be comfortably larger than the monitor cadence (§3: 300 s) — at least 2× cadence … 60 s is the absolute floor, 600 s is the practical floor".
- **Resolution:** R3 permits what §1.3's reasoning rules out: a 60 s window with a 300 s cadence means the monitor may never observe a full window. Either raise R3's lower bound to 600 or state that windows below 600 s require a proportionally faster cadence.

### X14 — "Reverts before any broadcast" vs `_defenderSettings`' call position (P2)

- **Side A:** `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.1: "A funded run with a missing/invalid backstop reverts before any broadcast (all checks in `_preChecks` / at the top of `_defenderSettings`, before `vm.startBroadcast()`)".
- **Side B:** `scripts/ConfigureGasPass.s.sol` `run()`: `vm.startBroadcast(); _wire(cfg); _defenderSettings(cfg); _policyStep(...);` — `_defenderSettings` is invoked **after** broadcast starts, and `_wire` transactions are sent before it.
- **Resolution:** "Before any broadcast" requires hoisting the validation into `_preChecks` (called before broadcast). Checks left inside `_defenderSettings` would revert after `_wire` but before the allowlist step — still safe for the spend gate, but not "before any broadcast" as claimed. See §2.1 Gap 2.

### X15 — "Funded deployment" definition depends on an env var Configure never reads (P1)

- **Side A:** `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.1 rule (2) and §1.2 R6: funded iff "`GASPASS_FUND_AMOUNT_WEI` is set and > 0"; `depositKnown = liveDeposit + plannedFund`.
- **Side B:** `scripts/ConfigureGasPass.s.sol` never reads `GASPASS_FUND_AMOUNT_WEI` (grep: zero hits; the only reader is `scripts/FundPaymaster.s.sol:42`).
- **Resolution:** The definition is enforceable only after adding the env read (and the live-deposit read) to Configure. List it as implementation work. See §2.1 Gap 1.

### X16 — Escrow test funding figures assume the 650k floor (P2)

- **Side A:** `PHASE_8_5_1_ESCROW_DESIGN.md` §3(b) et al.: fund "exactly `2 × WORST`" with `WORST = 0.00117 ether` (same fixture as `tests/regression/PolicyAllowlist.t.sol:63`).
- **Side B:** `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b-b3: if the floor rises to 700k, worst-case cost rises 1,170,000 → 1,220,000 gwei (0.00117 → 0.00122 ether) across the 19-point constant list.
- **Resolution:** If gate G-2 raises the floor, every escrow test's funding arithmetic re-derives (2 × 0.00122 ether, etc.). The escrow test specs do not flag this dependence. The implementation plan's constant list covers the existing tests; the new escrow tests must be written against the decided floor, not 0.00117 ether unconditionally.

### X17 — Third D-1 enforcement point appears in only one doc (P2)

- **Side A:** `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.2: "optionally an on-chain `escrowFunded` gate in `activatePolicy`".
- **Side B:** `PHASE_8_5_1_ESCROW_DESIGN.md` D-1 and `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` I-7 specify exactly two enforcement points (`fundPolicy` reverts unless `requiresReservation == true`; `setPolicyAllowed` reverts allowlisting a funded non-reservation policy). No `activatePolicy` gate appears in either.
- **Resolution:** Minor divergence — the `activatePolicy` gate is optional and unowned. The coordinator should decide it explicitly (add it to I-7 or drop it from the comparison doc) so the three docs agree on D-1's enforcement surface.

### X18 — FundPaymaster defender-address resolution: new env vs existing view (P2)

- **Side A:** `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.2: FundPaymaster should read the defender from "`GASPASS_DEFENDER_ADDRESS` — new required env for the fund script, or resolve via the paymaster's `defender()` view".
- **Side B:** The paymaster already exposes `defender()` (`scripts/VerifyDeployment.s.sol:208` uses `paymaster.defender()`; `scripts/ConfigureGasPass.s.sol` `_preChecks` asserts `address(paymaster.defender()) == cfg.defender`).
- **Resolution:** The new env var is unnecessary; resolving via the paymaster's `defender()` view is cleaner and avoids a second source of truth. Recommend the view, drop the env option.

### X19 — Backstop §2 vs §3.3 on what the cap binds (covered by X7, recorded separately for the monitor-down claim)

- **Side A:** `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §3.3 step 1: "The global cap still binds. `checkGlobalCaps` runs in validation on every op, reads the registry total, and needs no monitor. Total lifetime spend can never exceed `globalSpendCap` (= deposit)."
- **Side B:** Same document §2 (honest limit): "the cap permits spending the *whole* deposit — it is a total bound, not a per-policy bound"; code: registry total counts base portions only (§2.2).
- **Resolution:** §3.3 step 1 overstates the cap: it bounds total lifetime **base** spend, not total lifetime settled spend. A stream-backed drain bypasses it. The monitor-down worst case must be restated (see §2.2 item 4).

### X20 — "Both funding paths enforce the same headroom check" (P2, wording)

- **Side A:** `PHASE_8_5_1_ESCROW_DESIGN.md` §0.3 rule 1: "Both funding paths enforce the same headroom check."
- **Side B:** Same section: `fundPolicy` is atomic (value arrives with the credit — no headroom check is meaningful there); only `creditEscrowFromFloat` enforces `deposit − totalEscrowOutstanding ≥ amount`.
- **Resolution:** Wording error. Only the float-credit path enforces the headroom check; `fundPolicy` enforces atomicity instead. Correct the sentence.

### X21 — Validation escrow-check cost omits the reservation read (P2, precision)

- **Side A:** `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8 (A-P): "validation +1 cold external view call to the escrow is *not* needed (local SLOADs) ≈ +2,600–5,000 gas"; `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4: "adds ~2 cold SLOADs + arithmetic (~5k gas)".
- **Side B:** `escrowAvailable` = `escrowBalance − reservedByPolicy(policyId)` (`PHASE_8_5_1_ESCROW_DESIGN.md` §0.2) — `reservedByPolicy` is a cross-contract view on `SponsorshipReservation` (`contracts/SponsorshipReservation.sol:712`), and `escrowBalance` reads three mappings, not two slots.
- **Resolution:** The +5k total remains plausible (validation already reads the reservation contract for quota, so the marginal cost is small), but the "local SLOADs only" / "~2 cold SLOADs" justification is imprecise. G-8 / the implementation-phase measurement governs; the justification should be corrected, not the estimate.

### Items checked and found consistent (no contradiction)

- PostOp insertion order: escrow design §0.4 ("`_debitStream` → `_debitEscrow` → registry record → reservation settle → defender reporting") matches the live `postOp` order (`contracts/GasPassPaymaster.sol:1824–2010`: `_debitStream` → `recordSpend` try/catch → `recordStreamDailySpend` → reservation settle → defender reporting → `_detectRevocation` → `SpendSettled` last). Options comparison §2.6 agrees.
- Floor/headroom figures in the implementation plan §5b table (9.21%, 13.80%, 12.93%, 26.54%, 12.21%, 9.87%, 15.70%) — all recomputed correct.
- The "+7–12k vs +25–40k" difference is **not** a contradiction: `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8 states explicitly that the two estimates assume different escrow locations (paymaster-local vs standalone contract). The design under audit is A-P, so +7–12k is the applicable estimate (subject to the X4 correction).
- Backstop framing: "bounds blast radius; does NOT isolate collateral" is stated consistently in the backstop design (§0, §4) and the options comparison (§4.4, §4.11).
- D-1 enforcement points agree between the escrow design (D-1) and the implementation plan (I-7).
- Gas suite count: 13 tests today, 14/14 after test 13 — consistent (`PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §2).
- Paymaster line references verified against live code: floors `:428`/`:471`, `allowedPolicies` `:575`, `setPolicyAllowed` `:873`, `depositToEntryPoint` `:966`, `withdrawFromEntryPoint` `:974`, `evaluateSponsorship` `:1109` (mirror `:1141`), `validatePaymasterUserOp` `:1261`, allowlist check `:1491`, `_checkGasBoundAndCost` `:1549`, `_checkSpending` `:1604`, `_debitStream` `:2017`, `postOp` `:1824` — all match the design docs. Reservation: `reserve()` `:490`, `settle()` `:659`, `reservedByPolicy` `:712`, `reservedForExcluding` `:743`, `MAX_LIVE_RESERVATIONS_PER_USER = 10` (`:284`), `MAX_RESERVATION_TTL = 3600` (`:273`) — all match. Defender: `checkGlobalCaps` `:470–474`, `checkQuota` `:386`, `evaluateAndTrip` `:565–572`, `getSpendRate` `:591` (NatSpec `:583`), `MAX_RATE_WINDOW` `:184`, `RATE_BUCKET` `:186`, caps default 0 (`:193–198`) — all match.
- `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5h H-11 already corrects the `updatePolicy` range to `:417–447` (re-audit FINDINGS cites `:420–447` in MED-1 and `:417–441` in NEW-3); the escrow design §6 and options comparison §0.3 already use `:417–447`. ✓

## 4. Open-issues list

Severity: **P0** = blocks implementation (wrong as specified; will fail or mislead if built as written). **P1** = must be resolved before implementation starts (decision or correction required). **P2** = should be fixed in the implementation pass / docs cleanup, does not block the design decision.

| # | Issue | Severity | Source references | Blocks implementation? |
|---|---|---|---|---|
| O-1 | **700k floor decision (gate G-2) is undecided, and 650k fails the ≥10% bar with the escrow debit under every estimate.** 650k: 8.14% (+7k) / 7.37% (+12k) / 6.45% (+18k). 700k: 14.70% / 13.99% / 13.13%. The 15.70% figure is pre-debit only; post-debit at 700k is 13.99–14.70% (A-P). | **P1** | `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4; `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8, §5; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §0 G-2, §5b-b3; `contracts/GasPassPaymaster.sol:471`; §1.2, §1.7 above | Yes — G-2 is a stop-rule gate ("implementation does not start until G-1 and G-2 are decided"). |
| O-2 | **Derived-threshold trip is unreachable for base-only spend; proposed test unpassable as specified.** Under `threshold = cap/window`, the rate trip requires trailing-window spend strictly above cap, which the cap forbids for base-only spend (registry total counts base only; defender buckets count settled). The test `test_backstop_derivedValuesTripOnFullDepositDrainInOneWindow` asserts "trip fires while `totalSpent < cap`" — unachievable for a base-only drain. Must be re-specified with a stream-backed drain (or the race), and backstop §2 claims (worked-example trip, claim (ii)) must be corrected. | **P0** (test spec) / **P1** (design claims) | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §2, §3.3 step 1; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` Phase III-5; `contracts/SelfDefendingController.sol:470–474, :484–488, :565–572`; `contracts/GasPassRegistry.sol:755–761, :794–800`; `contracts/GasPassPaymaster.sol` defender-reporting block (postOp, `:1824–2010`); §2.2, X7 above | Yes — the test as specified will fail; the §2 derivation must be corrected before implementation. |
| O-3 | **Global cap bounds base-portion spend only, not total settled spend.** Backstop §3.3 step 1 ("Total lifetime spend can never exceed `globalSpendCap`") is false for stream-backed spend: stream portions bypass the registry total. Monitor-down worst case is a drain up to total stream accrual, not up to the cap. | **P1** | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §3.3 step 1; `contracts/GasPassRegistry.sol:755–761, :794–800`; `contracts/SelfDefendingController.sol:470–474`; §2.2 item 4, X19 above | Yes — the monitor-down worst case in the design is wrong and drives the dead-man's-switch reasoning. |
| O-4 | **Escrow-debit gas estimate undercounts the specified writes (X4).** +7–12k prices one SSTORE; `_debitEscrow` writes two slots. Corrected +14–18k (cold, as measured) / +12–16k (live). Gate G-8 must measure the real debit on the 590,104 binding path, not the 489,646 combined variant (X3). | **P1** | `PHASE_8_5_1_ESCROW_DESIGN.md` §0.2, §0.4, §3(g) item 6; `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §1 G-8; §1.3, X3, X4 above | Yes — G-8 measurement scope must be corrected before implementation. |
| O-5 | **Dead-man's switch pages only; it does not halt.** No automatic on-chain halt exists when the monitor stops. Manual halt (guardian/admin `pauseAll()` / `tripCircuitBreaker("monitor stale")`) is allowed up to 1 hour after PAGE, while PAGE fires only after a full window (3,600 s) of staleness — longer than the burst-drain timescale the trip guards against. On-call guardian/admin role holding is unstated; `pauseAll` reverts if already paused, `tripCircuitBreaker` reverts if already tripped. | **P1** | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §3.3; `contracts/SelfDefendingController.sol:493–525, :565–572`; §2.3 above | No — design limitation to record explicitly in the runbook/verdict, not a build blocker. |
| O-6 | **Invariant (e) "exact" closure overstates the guarantee (X11).** The reservation layer's `reservedForExcluding` carries a stored-hour-epoch staleness ≤ 1 × `maxSpendPerTx`. Downgrade (e) to "exact up to the R6 staleness residual" or close the staleness first. | **P1** | `PHASE_8_5_1_ESCROW_DESIGN.md` §3(e), §6; `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.5; X11 above | No — verdict-wording correction; the bound itself is already stated elsewhere. |
| O-7 | **I-E2 cannot hold "at every block boundary" (X12).** A double-reverted `postOp` breaks `totalEscrowOutstanding ≤ balanceOf(paymaster)` with no on-chain repair. The §4 invariant-test specification must carve out the double-revert residual (assert I-E2 modulo reconciled `PostOpReverted` costs) or the test will fail after any double-reverted settlement. | **P1** | `PHASE_8_5_1_ESCROW_DESIGN.md` §4, §3(g) item 3; X12 above | Yes — the invariant test as specified in Phase II will fail on the accepted residual. |
| O-8 | **Worst validation gas understated (X1).** Design docs cite 246,683 / ~53k headroom; actual worst is 263,370 / 36,630. Corrected escrow-check budget: 268,370 gas, 31,630 headroom (10.54%). Still fits, but the design's margin claim is wrong. | **P1** | `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4; `PHASE_8_5_1_OPTIONS_COMPARISON.md` §0.5; `docs/GAS_REPORT.md:312, :364`; §1.4, X1 above | No — does not change the fit verdict, but the design docs must be corrected before implementation cites them. |
| O-9 | **"Funded deployment" definition not yet enforceable as written (X15, Gap 1).** Rule (2) / R6 need a `GASPASS_FUND_AMOUNT_WEI` read that `scripts/ConfigureGasPass.s.sol` does not have today, plus a live-deposit read in `_preChecks`. | **P1** | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.1, §1.2 R6; `scripts/ConfigureGasPass.s.sol:266–330, :352–391`; `scripts/FundPaymaster.s.sol:42`; §2.1 Gap 1, X15 above | No — small implementation work; list it explicitly in Phase III-1. |
| O-10 | **"18.6% floor-relative" errors missed by the §5b correction list (X8).** `PHASE_8_5_REAUDIT_FINDINGS.md:66` and `PHASE_8_5_REAUDIT_VERDICT.md:36` label 18.62% (measured-relative) as floor-relative; the implementation plan §5b claims those lines are "already correct. No change." Extend §5b to annotate `:66` and VERDICT `:36`, plus the unlabeled "32.7%" probe figures (`PHASE_8_5_REAUDIT.md:111`, `PHASE_8_5_REAUDIT_TEST_RESULTS.md:59`). | **P2** | `PHASE_8_5_REAUDIT_FINDINGS.md:66`; `PHASE_8_5_REAUDIT_VERDICT.md:36`; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b; X8 above | No — doc cleanup (annotate, do not rewrite historical records). |
| O-11 | **R3 window lower bound contradicts §1.3's own reasoning (X13).** R3 permits 60 s; §1.3 says the practical floor is 600 s (≥ 2× the 300 s cadence). A 60 s window may never be observed by the monitor. Raise R3's lower bound to 600 or tie it to cadence. | **P2** | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.2 R3, §1.3, §3.1; X13 above | No — rule correction in Phase III-1. |
| O-12 | **"Reverts before any broadcast" placement is self-contradictory (X14, Gap 2).** `_defenderSettings` is called after `vm.startBroadcast()`; checks must be hoisted into `_preChecks` to revert before any broadcast. | **P2** | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.1; `scripts/ConfigureGasPass.s.sol` `run()` (`vm.startBroadcast(); _wire(cfg); _defenderSettings(cfg); _policyStep(...);`); §2.1 Gap 2, X14 above | No — placement correction in Phase III-1. |
| O-13 | **R6 blocks the normal Configure-before-Fund sequence unless the fund amount is pre-declared (Gap 3).** An allowlist run with no live deposit and no `GASPASS_FUND_AMOUNT_WEI` reverts. Workflow change must be recorded in the runbook (fund before Configure, or always pass the planned amount to Configure). | **P2** | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.2 R6; `scripts/ConfigureGasPass.s.sol` `run()`; §2.1 Gap 3 above | No — runbook sequencing note. |
| O-14 | **R7 + R2 jointly unsatisfiable for tiny caps (Gap 4).** If `cap < window`, `cap / window = 0` and no valid threshold exists. Add a floor on `cap` or state the degenerate case. | **P2** | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.2 R2, R7; §2.1 Gap 4 above | No — edge case at ether-scale caps. |
| O-15 | **Tier 2 heartbeat placement vs the early return (P2).** `evaluateAndTrip` returns immediately if the breaker is already tripped (`contracts/SelfDefendingController.sol:566`). If the heartbeat write is placed after that return, updates stop exactly when the breaker trips. Specify the write precedes the early return, or that the checker treats "breaker tripped" as a distinct live state. | **P2** | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §3.2; `contracts/SelfDefendingController.sol:565–572`; §2.3 above | No — implementation detail for Phase I-9. |
| O-16 | **365,409 reserve-gas framing (X6).** The escrow design compares standalone `reserve()` gas to the 300k validation floor; the real bound is 400k (`tests/gas/ReservationGas.t.sol:87–91`). The escrow conjunct in `reserve()` consumes headroom against 400k (34,591 today), not 300k. | **P2** | `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4; `tests/gas/ReservationGas.t.sol:87–91`; `contracts/SponsorshipReservation.sol:490`; §1.6, X6 above | No — measurement-budget correction; record the added cost against 400k in Phase I-6 verification. |
| O-17 | **Options comparison "~13–14% after a +30k debit" (X5).** Correct floor-relative figure is 11.41% (12.88% measured-relative). Convention slip in the document that adopts the canonical convention. | **P2** | `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8; §1.7, X5 above | No — doc correction. |
| O-18 | **Stale line references (X9, X10).** Defender setters cited as `:540–559` (actual `:646–670`); `_defenderSettings` cited as `:337–339, 356–391` (actual function start `:352`). Correct both in the escrow design §6 and backstop design §5. | **P2** | `PHASE_8_5_1_ESCROW_DESIGN.md` §6; `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §5; `contracts/SelfDefendingController.sol:646–670`; `scripts/ConfigureGasPass.s.sol:352`; X9, X10 above | No — doc correction (same class as implementation plan §5h). |
| O-19 | **Escrow test funding figures assume the 650k floor (X16).** `WORST = 0.00117 ether` in the escrow test specs must re-derive to 0.00122 ether if G-2 raises the floor. | **P2** | `PHASE_8_5_1_ESCROW_DESIGN.md` §3(b) et al.; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b-b3; X16 above | No — write the new escrow tests against the decided floor. |
| O-20 | **Unowned `activatePolicy` escrow gate (X17).** The options comparison mentions an optional on-chain `escrowFunded` gate in `activatePolicy` that appears in neither the escrow design nor the implementation plan. Coordinator to decide: add to I-7 or drop. | **P2** | `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.2; `PHASE_8_5_1_ESCROW_DESIGN.md` D-1; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` I-7; X17 above | No — decision item for gate G-4/G-5 review. |
| O-21 | **FundPaymaster defender resolution (X18).** The backstop design offers a new `GASPASS_DEFENDER_ADDRESS` env; the paymaster's `defender()` view already exists. Prefer the view; drop the env option. | **P2** | `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1.2; `scripts/VerifyDeployment.s.sol:208`; X18 above | No — implementation choice for Phase III-2. |
| O-22 | **Wording: "Both funding paths enforce the same headroom check" (X20).** Only `creditEscrowFromFloat` enforces the headroom check; `fundPolicy` enforces atomicity. Correct the sentence in escrow design §0.3 rule 1. | **P2** | `PHASE_8_5_1_ESCROW_DESIGN.md` §0.3 rule 1; X20 above | No — doc correction. |
| O-23 | **Validation escrow-check cost justification (X21).** "~2 cold SLOADs" / "local SLOADs only" omits the `reservedByPolicy` cross-contract read and the third mapping read. The +5k total remains plausible; correct the justification. | **P2** | `PHASE_8_5_1_ESCROW_DESIGN.md` §0.2, §0.4; `PHASE_8_5_1_OPTIONS_COMPARISON.md` §2.8; `contracts/SponsorshipReservation.sol:712`; X21 above | No — measurement (G-8) governs. |
| O-24 | **489,646 provenance qualifier (X2).** The escrow design cites the probe figure without noting it comes from a disposable-copy probe, not the committed tree. Add the qualifier (or wait for the test-13 committed-tree run). | **P2** | `PHASE_8_5_1_ESCROW_DESIGN.md` §0.4, §3(g) item 6; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5i item 1; §1.5, X2 above | No — provenance note. |

## 5. Summary verdict (Sergeant 3)

- **Gas/floor: 700k is the only floor that clears the ≥10% bar with the escrow debit.** 650k fails under every estimate (8.14% at the design's own +7k; 6.45% at the corrected +18k; it already fails at 9.21% without the debit). 700k clears for Option A-P under every estimate (14.70% / 13.99% / 13.13%). The 15.70% claim is pre-debit only. Recommend raising to 700k with the MED-1 fix pass (gate G-2), or formally retiring the ≥10% bar with a recorded decision — never keep 650k while claiming the bar is cleared.
- **Backstop: R1–R8 are implementable and correctly targeted, but §2 overstates what the derived values achieve.** The rate trip is unreachable for base-only spend and the global cap bounds base-portion spend only — both follow from the registry-total vs defender-bucket accounting split the design never mentions. The proposed derivation test is unpassable as specified for a base-only drain. The "funded deployment" definition needs two small additions to be enforceable. The dead-man's switch pages only; the halt is manual, guardian/admin-gated, allowed up to an hour after a full window of staleness.
- **Consistency: 21 contradictions found (X1–X21), of which 2 are P0/P1-grade design errors (X7 test spec, X3 measurement path), 6 are P1 (X1, X4, X8, X11, X12, X15), and the rest are P2 doc/rule corrections.** The design docs are largely careful — the postOp order, the paymaster/registry/reservation line references, the gas-suite counts, and the backstop's "bounds, does not isolate" framing all verify clean against the live code — but the gas numbers that drive the floor decision and the backstop derivation both contain errors that would propagate into implementation if not corrected here.
- **Open issues: 24 items (O-1–O-24), 1 P0, 9 P1, 14 P2.** The P0 (O-2 test specification) and the P1 items O-1 (G-2 decision), O-3 (cap scope), O-4 (G-8 measurement scope), O-7 (I-E2 carve-out), O-8 (validation gas), and O-9 (funded-deployment enforceability) must be resolved before implementation starts. Nothing in this audit required modifying any contract, SDK, script, or test.

---
*End of Phase 8.5.1-D open issues — DESIGN ONLY, read-only verification. No contract was modified, no transaction was broadcast, no PHRS was spent.*
