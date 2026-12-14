# Phase 8.5.1 — LOW-1 Deployment Backstop Design (DESIGN ONLY)

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** Design analysis only. No contract was modified, no script was modified, no transaction was broadcast, no PHRS was spent, no private key was used. All line references verified against HEAD `3dc597a`.
- **Finding being closed:** 8.5.1-LOW-1 / 8.5.1-NEW-3 — the defender backstop is deployment-time configuration only and defaults OFF; it can silently be absent (`PHASE_8_5_REAUDIT_FINDINGS.md` §B). Severity Low, CONFIRMED (defence-in-depth gap). File/line: `scripts/ConfigureGasPass.s.sol:337–339, 356–391` (`_defenderSettings`); `contracts/SelfDefendingController.sol` (caps default 0).
- **Related finding:** 8.5.1-MED-1 (per-policy escrow missing) — the backstop is the *only* bound on a compromised allowlisted sponsor's drain, and it defaults to OFF.
- **Companion documents:** `PHASE_8_5_1_ESCROW_DESIGN.md` (the escrow design — the actual MED-1 closure), `PHASE_8_5_1_OPTIONS_COMPARISON.md` (A/B/C analysis), `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` (phased work plan), `PHASE_8_5_1_OPEN_BLOCKERS.md` (all blockers).

## 0. Framing — read this before the rules

**The backstop bounds blast radius; it does NOT isolate collateral.** The defender's `globalSpendCap` is a *total* bound across all policies (`SelfDefendingController.checkGlobalCaps`, `:470` — reads the registry's authoritative `getTotalSpent()`); the spend-rate trip is a *burst* bound. Neither knows which policy spent what, neither can stop policy A spending policy B's share, and neither can prevent a slow drain that stays under the rate threshold but under the cap only by exhausting the whole deposit. With `cap == deposit` (the derived default, §2), the backstop permits losing the *entire* deposit — slowly and loudly, but entirely. **MED-1 is therefore closed only by escrow (`PHASE_8_5_1_ESCROW_DESIGN.md`), or by the accepted-residual decision, which is NOT mine to make.** The backstop's value is: (i) it converts a silent drain into a *cumulative, auditable* bound that cannot be exceeded even if every other check is bypassed; (ii) the rate trip *latches the breaker*, halting all policies until an admin resets it — a halt the cap alone cannot produce; (iii) it is the only bound that survives a *registry-accounting* failure (the cap reads the registry total, but the trip reads the defender's own spend buckets — two independent ledgers).

**Current state (verified by reading):** all three defender values default to 0 = disabled (`SelfDefendingController.sol:193–198`; header `:140–143`); `scripts/ConfigureGasPass.s.sol:_defenderSettings` (`:337–339`, `:356–391`) only prints `WARNING` lines when `GASPASS_GLOBAL_SPEND_CAP` / `GASPASS_SPEND_RATE_THRESHOLD` / `GASPASS_SPEND_RATE_WINDOW` are unset and **continues**; `evaluateAndTrip()` (`SelfDefendingController.sol:565`) is permissionless but **nothing in the system calls it** (grep-verified: the only callers are tests); `setSpendRateWindow` (`:553`) has **no bounds check** — any window is accepted, including > 1 day, where `getSpendRate` reverts `WindowTooLong` and `evaluateAndTrip` therefore reverts on every call.

## 1. Fail-closed rules for `scripts/ConfigureGasPass.s.sol`

Replace the warn-and-continue branches in `_defenderSettings` with reverts. New errors (proposed, in `ConfigureGasPass.s.sol`):

- `DefenderBackstopMissing(string which)` — a required value is unset for a funded deployment.
- `DefenderBackstopInvalid(string which, uint256 value, string reason)` — a value is set but outside its valid range or inconsistent with the others.

### 1.1 Definition — "funded deployment" (precise, checkable in the script)

A Configure run is a **funded deployment** iff **any** of the following holds at run time:

1. **Live deposit exists:** `entryPoint.balanceOf(paymaster) > 0` (read on-chain in `_preChecks` — the script already reads the deposit in `FundPaymaster`; add the same read here), **OR**
2. **Funding is planned:** env `GASPASS_FUND_AMOUNT_WEI` is set and `> 0` (the amount `FundPaymaster` will deposit after this run), **OR**
3. **Spend is being enabled:** env `GASPASS_ALLOWLIST_POLICY=1` (the allowlist step in `_policyStep` is what lets a policy spend the deposit; activation alone without allowlist cannot spend and does not by itself make the run funded — but see §1.5, which gates the allowlist step itself).

If none holds, the run is a **wiring-only run**: backstop values may be absent, but the script must log `BACKSTOP-DEFERRED` (not a warning — a recorded deferral, with the reason) and the spend-enabling steps remain gated by §1.5. **There is no env flag that skips the backstop on a funded deployment.** A funded run with a missing/invalid backstop reverts before any broadcast (all checks in `_preChecks` / at the top of `_defenderSettings`, before `vm.startBroadcast()`).

### 1.2 The rules (evaluated in this order; first failure reverts)

| # | Rule | Exact check | Error on violation |
|---|---|---|---|
| R1 | **Missing global cap must fail** | If funded and `!vm.envExists("GASPASS_GLOBAL_SPEND_CAP")` → revert. If set, `cap > 0` (0 = unlimited = disabled). | `DefenderBackstopMissing("GASPASS_GLOBAL_SPEND_CAP")` / `DefenderBackstopInvalid("GASPASS_GLOBAL_SPEND_CAP", 0, "0 = unlimited")` |
| R2 | **Missing spend-rate threshold must fail** | If funded and `!vm.envExists("GASPASS_SPEND_RATE_THRESHOLD")` → revert. If set, `threshold > 0`. | `DefenderBackstopMissing("GASPASS_SPEND_RATE_THRESHOLD")` / `...Invalid(..., 0, "0 = off")` |
| R3 | **Missing or invalid window must fail** | If funded and `!vm.envExists("GASPASS_SPEND_RATE_WINDOW")` → revert. If set, require `60 ≤ window ≤ 86400`. See §1.3 for the bound reasoning. | `DefenderBackstopMissing("GASPASS_SPEND_RATE_WINDOW")` / `...Invalid("GASPASS_SPEND_RATE_WINDOW", w, "outside [60, 86400]")` |
| R4 | **Threshold without a valid window must fail** | Enforced by evaluation order: the window (R3) is validated **before** the threshold (R2/R7) is accepted. A threshold with a missing/invalid window never reaches the threshold check — the run already reverted at R3. Additionally, if the *defender already stores* a threshold > 0 while the window on-chain is 0 (pre-existing misconfiguration from an earlier run), `_postChecks` must revert — see R8. | Same errors as R3 (window is the failing value). |
| R5 | **A funded deployment cannot proceed with the backstop disabled** | The conjunction of R1–R3 when funded (above). "Disabled" means any of the three values is 0/unset. There is no partial backstop: cap-only, threshold-only, or window-only configurations all revert. | As per the failing rule. |
| R6 | **Cap must be meaningful against the deposit** | Require `0 < cap ≤ depositKnown`, where `depositKnown = liveDeposit + plannedFund` (live on-chain balance + `GASPASS_FUND_AMOUNT_WEI` if set, else 0). If `depositKnown == 0` while the run is funded via rule (3) (allowlist with no deposit and no planned fund) → revert (`DefenderBackstopInvalid("GASPASS_GLOBAL_SPEND_CAP", cap, "no known deposit to derive cap from: fund first or set GASPASS_FUND_AMOUNT_WEI")`). A cap *above* the deposit never binds before the deposit empties, so it is not a bound at all. Recommended value: `cap == depositKnown` (see §2). | `DefenderBackstopInvalid("GASPASS_GLOBAL_SPEND_CAP", cap, "exceeds known deposit")` |
| R7 | **Threshold must not be looser than derived** | Require `0 < threshold ≤ cap / window` (integer division; see §2). An explicitly supplied threshold *stricter* (smaller) than `cap/window` is permitted — it trips earlier, the safe direction. A *looser* (larger) threshold is rejected. The default (no explicit threshold reasoning needed) is `threshold == cap / window`. | `DefenderBackstopInvalid("GASPASS_SPEND_RATE_THRESHOLD", t, "looser than cap/window")` |
| R8 | **Post-checks must verify the backstop landed** | After broadcast, `_postChecks` asserts: `defender.globalSpendCap() == cap`, `defender.spendRateThreshold() == threshold`, `defender.spendRateWindow() == window`; **and** `defender.getSpendRate(window)` succeeds (view call — proves the window does not make `getSpendRate` revert `WindowTooLong`, i.e. the rate trip is callable). Also assert the stored triple is not (0, 0, 0) even if the script's env values were already-correct-and-skipped (idempotency path: values already matching are skipped, never rewritten — the post-check must still verify them). | `require` with `"post-check: defender backstop"` (existing `_postChecks` style). |

**Sequencing hole the script rules alone cannot close (must be fixed in the same pass):** Configure often runs *before* FundPaymaster. A wiring-only Configure run (deposit 0, no allowlist) legitimately skips the backstop — and then `FundPaymaster` funds the deposit with no backstop check at all. Therefore the same gate must be added in **two more places**, or the deferral is a bypass:
- **`scripts/FundPaymaster.s.sol`:** before broadcast, read the defender (address from `GASPASS_DEFENDER_ADDRESS` — new required env for the fund script, or resolve via the paymaster's `defender()` view) and revert `DefenderBackstopMissing` unless `globalSpendCap > 0 && spendRateThreshold > 0 && 60 ≤ spendRateWindow ≤ 86400` (and `globalSpendCap ≤ depositAfter`, i.e. the cap covers the post-fund deposit — checked in post-checks against `depositBefore + fundAmount`).
- **`_policyStep` allowlist branch (`ConfigureGasPass.s.sol`):** before `paymaster.setPolicyAllowed(policyId, true)`, apply the same on-chain backstop check; revert if the backstop is not active. The allowlist is the spend gate — it must never be openable while the backstop is down. (Activation without allowlist stays permitted: an ACTIVE-but-not-allowlisted policy cannot spend.)
- **`scripts/VerifyDeployment.s.sol`:** add backstop assertions to the verification set (cap/threshold/window non-zero, window in range, `getSpendRate(window)` succeeds). Verification is the last line of defence for deployments configured by hand (cast) rather than by script.

### 1.3 The window bound — `60 ≤ window ≤ 86400`, with reasoning

- **Upper bound 86,400 s (1 day) — hard, not a choice.** `getSpendRate` / `getFailureRate` revert `WindowTooLong` for `windowSeconds > MAX_RATE_WINDOW` (`SelfDefendingController.sol:585`, `MAX_RATE_WINDOW = 1 days`). A window above this makes *every* `evaluateAndTrip()` call revert — the monitor's trip transaction fails, the breaker can never trip, and the liveness check (§3) reports permanent failure. The script must never write such a value. (Contract-side follow-up, recommended: `setSpendRateWindow` should revert for `window == 0` *when disabling is not intended* — today 0 means "disable", so the contract cannot distinguish "disable" from "misconfigure"; the script bound is the enforcement until the contract gains an explicit disable path. Record as implementation-phase follow-up, not assumed here.)
- **Lower bound 60 s — one full rate bucket.** Spend/failure rates use 1-minute buckets (`RATE_BUCKET = 60`). Below 60 s the rate is computed from at most 2 buckets (`buckets = window / 60 + 1`), so a single op's noise dominates: the trip becomes erratic (a single worst-case op, 0.00117 ether, over a 10 s window reads as 0.000117 ether/s — still far below any sane threshold, so the trip is effectively dead for realistic drains while remaining fiddly to reason about). A window must also be comfortably larger than the monitor cadence (§3: 300 s) — at least 2× cadence, so the monitor gets multiple chances to observe each window; 60 s is the absolute floor, 600 s is the practical floor, and the recommended value is 3,600 s.
- **Recommended value: 3,600 s (1 hour).** It matches the runbook's existing derivation, the reservation TTL (`MAX_RESERVATION_TTL = 3600`), and the paymaster `validityWindow` scale; it is long enough for a stable rate (60 buckets) and short enough that a burst drain trips within an hour. Re-tune only with load-test data (ARCHITECTURE.md §7 Q5) — the bound is a guardrail, not a tuning claim.

## 2. Deriving sane defaults from the funded deposit — and validating the derivation

**Derivation (the runbook's, now enforced):** `cap = depositKnown`; `window = 3600`; `threshold = cap / window` (integer division).

- **Worked example:** deposit 100 ether → cap = 100 ether; window = 3,600 s; threshold = 100 ether / 3600 = 27,777,777,777,777,777 wei/s (≈ 0.0278 PHRS/s). A single worst-case op (0.00117 ether) over 3,600 s reads as 3.25×10⁻⁷ ether/s — four orders of magnitude below the threshold, so normal use never trips. A drain spending the full 100 ether within one hour reads as 100/3600 = threshold — trips (strictly greater-than comparison in `evaluateAndTrip`: `getSpendRate(window) > spendRateThreshold`, so the trip fires once trailing-window spend *exceeds* cap).
- **Rounding:** integer division rounds the threshold *down* (safe direction — trips marginally earlier). `getSpendRate` also rounds *down* (`total / windowSeconds`, documented in the defender as tripping "marginally late, never early"). The two roundings oppose; at 3,600 s scale both are negligible (≤ 1 wei/s of slop on a ~10¹⁶ wei/s threshold), but the net direction should be re-checked by the implementation phase's test, not assumed.
- **Validation against the existing test evidence:**
  - `test_crit2_globalSpendCapBindsCumulatively` (`tests/regression/PolicyAllowlist.t.sol:411`): proves the cap binds **cumulatively** via the registry's authoritative total — cap below one op's worst case rejects (`GlobalCapExceeded`); cap above admits; lowering the cap to `totalSpent + WORST − 1` rejects the next op. With `cap == deposit`, the same mechanics bound *total lifetime spend* to the deposit. **Honest limit the test also proves:** the cap permits spending the *whole* deposit — it is a total bound, not a per-policy bound, and a drain that stays under it is fully permitted. The derivation is validated as a *ceiling*, not as a *safety* claim.
  - `test_crit2_spendRateThresholdTripsBreaker` (`tests/regression/PolicyAllowlist.t.sol:454`): proves the trip mechanism end-to-end — one real settled op feeds the defender's spend buckets via `postOp`'s `recordSpend`; with threshold 1 wei/s over a 60 s window the rate exceeds it, `evaluateAndTrip()` returns true, latches the breaker, and the next validation reverts `DefenderHalted`. **What it does NOT prove about the derived values:** with the derived threshold (`cap/3600`), a single op (or a handful) will *not* trip — the trip requires trailing-window spend to exceed `cap`, i.e. a near-total drain within one hour. The derived threshold's marginal value over the global cap is therefore **not** a tighter spend bound; it is (i) the *latching halt* (breaker stops ALL policies until an admin resets it, whereas the cap merely rejects ops while leaving the system nominally live), and (ii) *burst detection* (spend older than the window drops out of the rate, so a burst-then-quiet pattern trips the rate even though the cap has not yet been reached — and, conversely, a slow drain spread over many windows never trips the rate but is still caught by the cumulative cap). The two mechanisms are complementary, not redundant — which is exactly why R5 requires *both*, never one alone.
  - **New tests required for the derivation itself (proposed):** `test_backstop_derivedValuesTripOnFullDepositDrainInOneWindow` (cap = deposit, window = 3600, threshold = cap/window; drain the deposit within one window via repeated ops → `evaluateAndTrip()` trips before the deposit is fully exhausted — assert the trip fires while `totalSpent < cap`, i.e. the breaker halts the *last* op(s)); `test_backstop_slowDrainBoundedByCapNotRate` (same values; drain spread over > 1 window → rate never trips, cap rejects the op that would exceed it); `test_backstop_scriptRejectsCapAboveDeposit` (forge-script dry run with cap = deposit + 1 → revert `DefenderBackstopInvalid`); `test_backstop_scriptRejectsLooseThreshold` (threshold = cap/window + 1 → revert).

## 3. Monitor-liveness verification for `evaluateAndTrip()`

**Problem (verified):** `evaluateAndTrip()` writes state *only when it trips* (sets the breaker + emits `CircuitBreakerTripped`). A no-trip call is a successful transaction that leaves no event, no state change, and no trace distinguishable from "never called" — except the transaction itself, in the chain's history. Today there is no monitor at all: nothing calls it, and nothing would notice.

### 3.1 Cadence

- **Recommended cadence: every 300 s (5 min), maximum 600 s.** Justification: the trip's detection latency is at most one cadence interval plus block time; with window 3,600 s, a 300 s cadence gives 12 evaluation chances per window, so a burst drain is caught after at most ~1/12 of the window has elapsed beyond the trip point. A cadence longer than the window would be meaningless (a whole window could pass unobserved); a cadence below ~60 s wastes gas on testnet for no detection gain (the rate is bucketed at 60 s — evaluating faster than the bucket width adds no information).
- The monitor needs a funded wallet (PHRS for gas — `evaluateAndTrip` is a state-changing call, not an `eth_call`; an `eth_call` proves nothing on-chain and is not a liveness signal). Recommend a small dedicated monitor balance with a low-balance alert.

### 3.2 On-chain signal — two tiers

| Tier | Design | What it proves | Cost / change |
|---|---|---|---|
| **Tier 1 — interim, no contract change (ship this first)** | The monitor submits `evaluateAndTrip()` as a real transaction from a known monitor address every cadence interval. The liveness checker (separate process, §3.3) scans recent blocks for transactions from the monitor address to the defender with `evaluateAndTrip` calldata (function selector — resolve from the ABI at implementation time), and verifies the latest such transaction landed within the staleness bound. A trip is visible additionally via the `CircuitBreakerTripped` event. | Proves the monitor *ran* and the chain *accepted* the call. Does **not** prove the call's *outcome* (tripped vs not) — but the outcome is derivable off-chain from `getSpendRate(window)` + the threshold, which the checker also reads. | No contract change. Weakness: relies on chain-history scanning (needs an archive-capable RPC or an indexer); a reorg could orphan the latest heartbeat tx (mitigated by requiring 1–2 confirmations before counting it fresh). |
| **Tier 2 — recommended contract addition (implementation phase)** | Add to `SelfDefendingController`: `uint256 public lastEvaluateAndTripAt; uint256 public evaluateAndTripCount;` updated on **every** `evaluateAndTrip()` call (including no-trip returns), plus `event MonitorHeartbeat(address indexed monitor, uint256 spendRate, bool tripped)`. `evaluateAndTrip()` already returns `bool tripped`; the heartbeat emits the rate it computed. The liveness checker reads `lastEvaluateAndTripAt` with a single `eth_call` — no history scan, no reorg sensitivity (a value that advanced is final once the block is final). | Proves the monitor ran, *when* it last ran, *how often*, and the rate it observed — from one storage slot. This is the robust design and the one the runbook should standardise on. | Small contract change: 2 storage slots + 1 event + 2 writes per call (~5k gas per evaluation, warm). Must be re-measured against no gas floor (the defender is not on the paymaster's validation/postOp path, so no floor is affected). |

### 3.3 Off-chain alerting and the dead-man's switch

- **Staleness thresholds (with Tier 2 values; Tier 1 uses "latest heartbeat tx" in place of the slot):** `WARN` if `now − lastEvaluateAndTripAt > 2 × cadence` (600 s at 300 s cadence — one missed evaluation is noise, two is signal); `PAGE` if `> 1 × window` (3,600 s — a full rate window has passed unobserved, so the rate trip is *provably* blind for the current window).
- **Dead-man's switch (required, not optional):** the staleness check must run in a process *independent* of the monitor (separate host/cron, separate alert channel). A monitor that checks its own liveness and alerts on its own failure is silent exactly when it matters — if the monitor host dies, its self-check dies with it. The independent checker pings the *chain* (reads `lastEvaluateAndTripAt` / scans blocks), not the monitor.
- **Alert routing:** WARN → ops channel (log + dashboard banner); PAGE → page the on-call (the runbook must name the on-call rotation; a page to nobody is not alerting). Every PAGE must also create a dated entry in the deployment record (the runbook's incident log).
- **What happens if the monitor is down — fail-closed behaviour (stated precisely):** there is **no automatic on-chain halt** when the monitor stops — the contracts cannot detect the monitor's absence (that is why Tier 2's slot is read *off-chain*). The system degrades, it does not fail open beyond the cap:
  1. **The global cap still binds.** `checkGlobalCaps` runs in validation on every op, reads the registry total, and needs no monitor. Total lifetime spend can never exceed `globalSpendCap` (= deposit). The worst case with a dead monitor is a drain *up to the cap*, not beyond it.
  2. **The rate trip is the only lost layer.** A burst drain that would have latched the breaker will instead continue until the cap rejects it. The loss difference vs a live monitor is at most `cap − (spend at trip point)` — bounded, and the trip point for derived values is near-total drain within a window (§2), so the practical difference is small but real: the breaker would have halted *other* policies too, the cap halts only the spending.
  3. **Procedural fail-closed rule (runbook, mandatory):** on PAGE (staleness > 1 window), the on-call **must** within one hour either restore the monitor or manually halt sponsorship (`defender.pauseAll()` by guardian/admin, or `tripCircuitBreaker("monitor stale")`) until the monitor is restored. "Wait and see" is not an option — the runbook must say so in those words. The manual halt is the fail-closed action; the cap is the fail-closed bound. Both must be documented, because neither alone is sufficient.
  4. **Redundancy (recommended, not required):** a second monitor on a different host with the same duty (both call `evaluateAndTrip()`; duplicate calls are harmless — the second no-ops if the breaker already tripped). Two monitors halve the single-host failure probability; the independent checker still watches both (staleness = *neither* monitor has called).

### 3.4 What is on-chain vs off-chain in this design

| Component | On-chain | Off-chain |
|---|---|---|
| Spend buckets, `globalSpendCap`, threshold, window, breaker state | Yes — `SelfDefendingController` storage; the cap check is validation-enforced | — |
| `evaluateAndTrip()` trip decision | Yes — trips the latching breaker, emits `CircuitBreakerTripped` | — |
| Heartbeat slot + event (Tier 2) | Yes (proposed addition) | Read by the checker |
| Heartbeat transactions (Tier 1) | Yes — the transactions themselves, in block history | Scanning + freshness evaluation |
| Cadence scheduling (every 300 s) | No | Monitor cron / keeper |
| Staleness detection + WARN/PAGE | No | Independent checker process |
| Manual halt on monitor-down | Yes (the halt itself: `pauseAll` / `tripCircuitBreaker`) | The *decision* and the paging |
| Backstop configuration (cap/threshold/window values) | Yes — set by admin transactions, verified in `_postChecks` | The derivation (cap = deposit) computed by the operator/script |
| Escrow (MED-1 closure) | Yes — entirely (`PHASE_8_5_1_ESCROW_DESIGN.md`) | Monitoring/reconciliation of the conservation identity I-E2 |

## 4. Explicit statement (required by the task)

**The LOW-1 backstop bounds blast radius but does NOT isolate collateral. It is defence-in-depth only. MED-1 is closed only by escrow (`PHASE_8_5_1_ESCROW_DESIGN.md`), or by the accepted-residual decision — which is NOT mine to make.** A deployment with a perfectly configured backstop (cap = deposit, window 3,600, threshold = cap/window, monitor live and heartbeating) still permits one allowlisted sponsor to spend the *entire* deposit: the cap is a total, the rate trip fires only on a near-total burst within a window, and neither knows or cares which policy spent what. The backstop must never be recorded in the deployment verdict as closing MED-1, and the verdict must keep MED-1 open (or accepted-residual) until escrow ships and its invariant tests pass.

## 5. Exact source references

**Finding / verdict:**
- `PHASE_8_5_REAUDIT_FINDINGS.md` §B — 8.5.1-LOW-1 (script `:337–339, 356–391`; defender caps default 0); 8.5.1-NEW-3 (same, with the cap=deposit / window=3600 / threshold=cap/window derivation); NEW-LOW-1 (postOp headroom convention — 59,896/650,000 = 9.21% floor-relative).
- `PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md` §2(c) — defender backstop as deployment-time configuration; §5 tests 9–10.

**Contracts (all paths `contracts/`):**
- `SelfDefendingController.sol` — caps default 0 (`:193–198`); `checkGlobalCaps` (`:470`, cumulative via registry total); `checkQuota` (`:386`, base + stream, no reservation visibility); `evaluateAndTrip` (`:565`, permissionless, no-op when threshold/window 0); `getSpendRate` (`:583`, reverts `ZeroWindow` / `WindowTooLong`, `MAX_RATE_WINDOW = 1 days`, `RATE_BUCKET = 60`); `recordSpend`/`recordAttempt`/`recordFailure` (postOp-fed only); `setGlobalSpendCap` / `setSpendRateThreshold` / `setSpendRateWindow` (`:540–559`, admin-only, **no bounds check on the window**); breaker latching, manual reset only.
- `GasPassPaymaster.sol` — `depositToEntryPoint` (`:966`), `withdrawFromEntryPoint` (`:974`); `_checkSpending` (`:1604`); `postOp` (`:1824`); floors `:428` / `:471`.
- `GasPassRegistry.sol` — `getTotalSpent` (`:837`); `createPolicy` (`:342`); `updatePolicy` (`:417–447`).

**Scripts:**
- `scripts/ConfigureGasPass.s.sol` — `_defenderSettings` (`:337–339, 356–391`, warnings only); `_preChecks` (code + role checks, no deposit/backstop read); `_policyStep` (allowlist branch, no backstop gate); `_postChecks` (no backstop assertions).
- `scripts/FundPaymaster.s.sol` — `GASPASS_FUND_AMOUNT_WEI` required, `> 0` (`ZeroFundAmount`); funds via `depositToEntryPoint` (`:155`); verifies exact deposit increase (`DepositVerificationFailed`); **no defender-backstop check anywhere** (the sequencing hole, §1.2).

**Tests / measurements:**
- `tests/regression/PolicyAllowlist.t.sol:411` `test_crit2_globalSpendCapBindsCumulatively`; `:454` `test_crit2_spendRateThresholdTripsBreaker`; `:63` `WORST = 0.00117 ether`.
- `tests/unit/SelfDefendingController.t.sol:344` `test_evaluateAndTrip_spendRateThreshold`; `:361` `test_evaluateAndTrip_disabledWhenThresholdZero`.
- `docs/GAS_REPORT.md` §12.5 — postOp worst `opReverted` 590,104 gas vs 650,000 floor (59,896 headroom).

**Other:** `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` §3 step 2 (backstop as required-but-unenforced deployment step; monitor duty stated, no liveness check); `docs/ARCHITECTURE.md` §5 row 11 (threat-model entry for the self-created-policy attack, noting escrow not implemented).

## 6. What this document deliberately does not do

- No contract or script code was written or modified; no test was written or run; no deployment, broadcast, transaction, key, or PHRS was involved. All line references were verified by reading the working tree at HEAD `3dc597a`.
- No accepted-residual decision for MED-1 — that decision belongs to the user, not to this design phase.
- The exact error names in §1 are *proposed* — the implementation phase may rename them, but must not weaken the rules: missing cap/threshold/window must fail, threshold without valid window must fail, funded deployment cannot proceed with the backstop disabled.

---
*End of Phase 8.5.1 LOW-1 backstop design — DESIGN ONLY. No contract or script was modified, no transaction was broadcast, no PHRS was spent.*
